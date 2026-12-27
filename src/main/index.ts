import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Api, AppState, BackupInfo, BackupStatus, Result } from '../shared/api'
import { daySchema, foodChangeSchema, foodPrefsSchema, itemSchema, mealLogSchema, mealSchema, targetSchema } from '../shared/food'
import { alignSchema, checkinSchema, photoIdSchema, photoSchema, remindersSchema } from '../shared/progress'
import { placesSchema, readAsSchema, scanSchema, tapeSchema, type Measured, type Places, type Scan } from '../shared/scan'
import { draftSchema, profileSchema } from '../shared/profile'
import { blockSchema, customExerciseSchema, logDraftSchema, planChangeSchema, saveSessionSchema, sessionSchema } from '../shared/training'
import { addDays, toDate } from '../core/dates'
import { usable } from '../core/noise'
import { dueReminders } from '../core/reminders'
import { measuringHeight, outdated, swapSides } from '../scan/measure'
import { notify, updateLogin, updateTray, wantsBackground } from './background'
import { copyTo, isCloudFolder, listIn, restoreFile, runBackup, stamp, SUBFOLDER } from './backup'
import { checkDb, isDamage, openDb, transaction } from './db'
import { heicToJpeg } from './heic'
import { Lock } from './lock'
import { backUpMedia, MEDIA, readMedia, removeMedia, restoreMedia, writeMedia, type Kind } from './media'
import { fillWithSample } from './sample'
import { samplePhotos } from './samplePhotos'
import { sampleScans } from './sampleScans'
import { findScans, scanKey, type Watched } from './scanFolder'
import { cancelScan, runJob } from './scans'
import * as store from './store'
import { getDraft, getProfile, getSettings, getTraining, saveBlock, saveProfile, saveSession, setSetting } from './store'

// Development runs must never touch real data.
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), 'Gain-dev'))
}
// Sample data gets its own folder, so it can never mix with real data.
const sample = app.commandLine.hasSwitch('sample')
if (sample) app.setPath('userData', `${app.getPath('userData')}-sample`)
const dataDir = app.getPath('userData')
const dbPath = join(dataDir, 'gain.db')
const localBackups = join(dataDir, 'backups')
const mediaDir = join(dataDir, MEDIA)
const lock = new Lock(mediaDir)

let db: DatabaseSync
let win: BrowserWindow | null = null
let backupProblem: string | null = null
/** Files the window may import: offered from the scan folder, or picked by the user. */
const offered = new Map<string, Pick<Watched, 'key' | 'date'>>()

const passwordSchema = z.string().min(8, 'Use at least 8 characters.').max(200)
const message = (e: unknown) => (e instanceof z.ZodError ? e.issues[0]!.message : e instanceof Error ? e.message : String(e))

const open = () =>
  openDb(dbPath, { beforeMigrate: (old) => copyTo(old, localBackups, `before-update-${stamp(new Date())}.db`) })

function allBackups(): BackupInfo[] {
  const { backupFolder } = getSettings(db)
  return [...(backupFolder ? listIn(join(backupFolder, SUBFOLDER), 'chosen') : []), ...listIn(localBackups, 'local')].sort((a, b) =>
    b.when.localeCompare(a.when)
  )
}

const mediaIds = () => [...store.getPhotos(db), ...store.getScans(db)].map((x) => x.id)

function removeEverywhere(id: string) {
  removeMedia(mediaDir, [id])
  const { backupFolder } = getSettings(db)
  if (backupFolder && existsSync(backupFolder)) removeMedia(join(backupFolder, SUBFOLDER, MEDIA), [id])
}

function saveFiles(id: string, files: Partial<Record<Kind, Uint8Array>>) {
  const key = lock.forWriting()
  try {
    for (const [kind, bytes] of Object.entries(files)) writeMedia(mediaDir, id, kind as Kind, bytes, key)
  } catch (e) {
    removeMedia(mediaDir, [id])
    throw e
  }
}

type Shape = { scan: Scan; mesh: Uint8Array; turned: boolean }
const scanStep = (step: string) => win?.webContents.send('scan-step', step)

/** See Api.measureScans. Saves everything at the end, so stopping half-way changes nothing. */
async function measureScans(want: Places | 'auto' | null): Promise<boolean> {
  lock.forWriting()
  const profileCm = getProfile(db)!.about.heightCm
  const list = store.getScans(db).filter((s) => want !== null || outdated(s, profileCm))
    // The first usable scan decides the places, so poor ones wait.
    .sort((a, b) => Number(a.report.quality === 'poor') - Number(b.report.quality === 'poor'))
  let places = want === 'auto' ? null : (want ?? store.getPlaces(db))
  const results = new Map<string, { measured: Measured; turned: boolean }>()
  for (const [i, s] of list.entries()) {
    const mesh = readMedia(mediaDir, s.id, 'mesh', lock.key)
    if (!mesh) continue
    scanStep(list.length > 1 ? `Measuring scan ${i + 1} of ${list.length}` : 'Measuring')
    const measured = await runJob({ kind: 'measure', mesh, height: measuringHeight(s.report.heightCm, profileCm), turned: s.turned, places }, scanStep)
    if (measured === 'cancelled') return false
    if (s.report.quality !== 'poor') places ??= measured.places
    results.set(s.id, { measured, turned: s.turned })
  }
  transaction(db, () => {
    // Read again: a scan may have been changed or deleted in the meantime.
    for (const s of store.getScans(db)) {
      const r = results.get(s.id)
      if (r) store.saveScan(db, { ...s, measured: r.turned === s.turned ? r.measured : swapSides(r.measured) })
    }
    if (places) setSetting(db, 'scanPlaces', places)
  })
  return true
}

function backUp() {
  try {
    const { backupFolder, backupPhotos } = getSettings(db)
    backupProblem = runBackup(db, backupFolder, localBackups)
    // Photos and scans are already on the laptop, so they only go to the chosen folder.
    if (backupFolder && existsSync(backupFolder)) {
      const target = join(backupFolder, SUBFOLDER, MEDIA)
      removeMedia(target, store.getDeletedMedia(db))
      backUpMedia(mediaDir, target, mediaIds(), backupPhotos)
    }
  } catch (e) {
    backupProblem = `The backup failed: ${message(e)}`
  }
}

function backUpIfDue() {
  if (!getProfile(db) && !getDraft(db)) return
  const { backupFolder } = getSettings(db)
  const place = backupFolder && existsSync(backupFolder) ? 'chosen' : 'local'
  const today = stamp(new Date()).slice(0, 10)
  if (!allBackups().some((b) => b.place === place && b.when.startsWith(today))) backUp()
}

function backupStatus(): BackupStatus {
  const { backupFolder } = getSettings(db)
  const missing = backupFolder !== null && !existsSync(backupFolder)
  return {
    localFolder: localBackups,
    last: allBackups()[0] ?? null,
    problem: backupProblem ?? (missing ? "Your backup folder can't be found, so backups are being saved on this laptop for now." : null),
    cloud: backupFolder !== null && isCloudFolder(backupFolder)
  }
}

/** After a restore: photos and scans the laptop doesn't have come from next to the backup. */
async function bringPhotosBack(source: string) {
  try {
    const closed = restoreMedia(join(dirname(source), MEDIA), mediaDir, mediaIds())
    await lock.finish()
    if (closed) backupProblem = `${closed} photos or scans in this backup have an older password, so they weren't restored. They are still in the backup folder.`
  } catch (e) {
    backupProblem = `Some photos or scans couldn't be restored: ${message(e)}`
  }
}

function remind() {
  const now = new Date()
  const today = toDate(now)
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const shown = store.getReminded(db)
  for (const r of dueReminders({ settings: getSettings(db).reminders, training: getTraining(db), checkins: store.getCheckins(db), scans: store.getScans(db), today, time, shown })) {
    shown[r.kind] = today
    setSetting(db, 'reminded', shown)
    notify(r, () => openWindow({ session: 'log', checkin: 'checkin', scan: 'scan' }[r.kind]))
  }
}

async function pickBackupFile(): Promise<string | null> {
  const picked = await dialog.showOpenDialog({ title: 'Choose a Gain backup', properties: ['openFile'], filters: [{ name: 'Gain backup', extensions: ['db'] }] })
  return picked.canceled ? null : (picked.filePaths[0] ?? null)
}

const api: { [K in keyof Api]: (...args: unknown[]) => ReturnType<Api[K]> | Awaited<ReturnType<Api[K]>> } = {
  getState: (): AppState => ({
    version: app.getVersion(),
    profile: getProfile(db),
    draft: getDraft(db),
    settings: getSettings(db),
    training: getTraining(db),
    food: store.getFood(db),
    checkins: store.getCheckins(db),
    photos: store.getPhotos(db),
    scans: store.getScans(db),
    places: store.getPlaces(db),
    tape: store.getTape(db),
    lock: lock.state(),
    sample,
    backup: backupStatus()
  }),
  saveDraft: (draft) => setSetting(db, 'draft', draftSchema.nullable().parse(draft)),
  saveProfile: (profile) => {
    saveProfile(db, profileSchema.parse(profile))
    backUpIfDue()
  },
  setUnit: (unit) => setSetting(db, 'unit', z.enum(['kg', 'lb']).parse(unit)),
  chooseBackupFolder: async () => {
    const picked = await dialog.showOpenDialog({ title: 'Choose a backup folder', properties: ['openDirectory', 'createDirectory'] })
    if (picked.canceled || !picked.filePaths[0]) return false
    setSetting(db, 'backupFolder', picked.filePaths[0])
    backUp()
    return true
  },
  backupNow: () => backUp(),
  listBackups: () => allBackups(),
  restore: async (id) => {
    const source = id === null ? await pickBackupFile() : z.string().parse(id)
    if (source === null) return false
    if (id !== null && !allBackups().some((b) => b.id === source)) throw new Error('That backup is no longer there.')
    checkDb(source)
    const { backupFolder, backupPhotos, scanFolder } = getSettings(db)
    const deleted = store.getDeletedMedia(db)
    copyTo(db, localBackups, `before-restore-${stamp(new Date())}.db`)
    db.close()
    try {
      restoreFile(source, dbPath)
    } finally {
      db = open()
    }
    // Keep backing up to today's folder, not the one stored in an old backup.
    setSetting(db, 'backupFolder', backupFolder)
    setSetting(db, 'backupPhotos', backupPhotos)
    setSetting(db, 'scanFolder', scanFolder)
    store.markDeleted(db, deleted)
    await bringPhotosBack(source)
    const { reminders } = getSettings(db)
    updateTray(reminders, () => openWindow())
    updateLogin(reminders)
    return true
  },
  saveBlock: (block, change) => saveBlock(db, blockSchema.parse(block), planChangeSchema.nullable().parse(change)),
  saveSession: (data) => {
    saveSession(db, saveSessionSchema.parse(data))
    // The daily backup runs before training is logged, so today's session needs its own.
    backUp()
  },
  deleteSession: (date) => store.deleteSession(db, z.iso.date().parse(date)),
  addExercise: (exercise) => store.addExercise(db, customExerciseSchema.parse(exercise)),
  saveLogDraft: (draft) => setSetting(db, 'logDraft', logDraftSchema.nullable().parse(draft)),
  copyText: (text) => clipboard.writeText(z.string().max(20_000).parse(text)),
  saveDay: (day) => store.saveDay(db, daySchema.parse(day)),
  logMeal: (log, items) => store.logMeal(db, mealLogSchema.parse(log), z.array(itemSchema).max(30).parse(items)),
  removeMealLog: (id) => store.removeMealLog(db, z.string().parse(id)),
  saveFood: (id, change) => store.saveFood(db, z.string().min(1).max(100).parse(id), foodChangeSchema.parse(change)),
  deleteFood: (id) => store.deleteFood(db, z.string().parse(id)),
  addToPantry: (items) => {
    const bought = z.array(itemSchema).max(200).parse(items)
    transaction(db, () => void store.changePantry(db, bought, 1))
  },
  saveMeal: (meal) => store.saveMeal(db, mealSchema.parse(meal)),
  deleteMeal: (id) => store.deleteMeal(db, z.string().parse(id)),
  addTarget: (target) => store.addTarget(db, targetSchema.parse(target)),
  saveFoodPrefs: (prefs) => store.saveFoodPrefs(db, foodPrefsSchema.parse(prefs)),
  saveCheckin: (checkin) => {
    store.saveCheckin(db, checkinSchema.parse(checkin))
    backUp()
  },
  addPhoto: (photo, jpeg) => {
    const p = photoSchema.parse(photo)
    saveFiles(p.id, { jpg: z.instanceof(Uint8Array).parse(jpeg) })
    try {
      store.addPhoto(db, p)
    } catch (e) {
      removeMedia(mediaDir, [p.id])
      throw e
    }
  },
  alignPhoto: (id, align) => store.alignPhoto(db, photoIdSchema.parse(id), alignSchema.parse(align)),
  deletePhoto: (photoId) => {
    const id = photoIdSchema.parse(photoId)
    store.deletePhoto(db, id)
    removeEverywhere(id)
  },
  readPhoto: (id) => readMedia(mediaDir, photoIdSchema.parse(id), 'jpg', lock.key) as Uint8Array<ArrayBuffer> | null,
  heicToJpeg: (bytes) => heicToJpeg(z.instanceof(Uint8Array).parse(bytes)) as Promise<Uint8Array<ArrayBuffer>>,
  chooseScanFolder: async () => {
    const picked = await dialog.showOpenDialog({ title: 'Choose the folder your scans arrive in', properties: ['openDirectory', 'createDirectory'] })
    if (picked.canceled || !picked.filePaths[0]) return false
    setSetting(db, 'scanFolder', picked.filePaths[0])
    return true
  },
  stopScanFolder: () => setSetting(db, 'scanFolder', null),
  newScans: async () => {
    const { scanFolder } = getSettings(db)
    if (scanFolder === null) return { files: [], waiting: 0, missing: false }
    try {
      const { ready, waiting } = await findScans(scanFolder, store.getSeenScans(db))
      for (const f of ready) offered.set(f.path, f)
      return { files: ready.map(({ key: _, ...f }) => f), waiting, missing: false }
    } catch {
      return { files: [], waiting: 0, missing: true }
    }
  },
  skipScan: (path) => {
    const file = offered.get(z.string().parse(path))
    if (file) store.markSeen(db, file.key)
  },
  pickScan: async () => {
    const picked = await dialog.showOpenDialog({ title: 'Choose a scan', properties: ['openFile'], filters: [{ name: '3D scan', extensions: ['obj', 'glb', 'gltf', 'ply', 'zip', 'usdz'] }] })
    const path = picked.canceled ? undefined : picked.filePaths[0]
    if (!path) return null
    const s = statSync(path)
    offered.set(path, { key: scanKey(basename(path), s), date: toDate(s.mtime) })
    return path
  },
  importScan: async (file, readAs) => {
    const path = z.string().parse(file)
    const from = offered.get(path)
    if (!from) throw new Error('Choose the scan file again.')
    // Fails now rather than after a minute of work.
    lock.forWriting()
    const places = store.getPlaces(db)
    const first = usable(store.getScans(db))[0]
    const shape = first && readMedia(mediaDir, first.id, 'view', lock.key)
    const result = await runJob({
      kind: 'import', path, heightCm: getProfile(db)!.about.heightCm, as: readAsSchema.nullable().parse(readAs) ?? undefined, places,
      first: shape ? { mesh: shape, turned: first.turned } : null
    }, scanStep)
    if (result === 'cancelled') return { kind: 'cancelled' }
    if (!result) return { kind: 'unclear' }
    const today = toDate(new Date())
    const scan = scanSchema.parse({ id: randomUUID(), date: from.date > today ? today : from.date, name: basename(path), turned: result.turned, report: result.report, measured: result.measured })
    saveFiles(scan.id, result.files)
    try {
      store.saveScan(db, scan)
      if (!places && scan.report.quality !== 'poor') setSetting(db, 'scanPlaces', result.measured.places)
    } catch (e) {
      removeMedia(mediaDir, [scan.id])
      throw e
    }
    store.markSeen(db, from.key)
    backUp()
    return { kind: 'saved', id: scan.id, swapped: result.turned }
  },
  cancelScan: () => cancelScan(),
  readScan: (id) => readMedia(mediaDir, photoIdSchema.parse(id), 'view', lock.key) as Uint8Array<ArrayBuffer> | null,
  changeScan: (id, change) => {
    const scan = store.getScans(db).find((s) => s.id === id)
    if (!scan) return
    const next = scanSchema.pick({ date: true, turned: true }).parse(change)
    store.saveScan(db, { ...scan, ...next, measured: scan.measured && next.turned !== scan.turned ? swapSides(scan.measured) : scan.measured })
  },
  deleteScan: (scanId) => {
    const id = photoIdSchema.parse(scanId)
    store.deleteScan(db, id)
    removeEverywhere(id)
  },
  measureScans: (places) => measureScans(z.union([placesSchema, z.literal('auto')]).nullable().parse(places)),
  compareScans: async (id, before) => {
    const [now, old] = [id, before].map((x) => {
      const scan = store.getScans(db).find((s) => s.id === photoIdSchema.parse(x))
      const mesh = scan && readMedia(mediaDir, scan.id, 'view', lock.key)
      if (!scan || !mesh) throw new Error("One of these scans can't be opened, so they can't be compared.")
      return { scan, mesh, turned: scan.turned }
    }) as [Shape, Shape]
    const height = measuringHeight(now.scan.report.heightCm, getProfile(db)!.about.heightCm)
    const result = await runJob({ kind: 'compare', now: { mesh: now.mesh, turned: now.turned }, before: { mesh: old.mesh, turned: old.turned }, height }, scanStep)
    if (result === 'cancelled') return null
    if (!result) throw new Error("These two scans don't fit on each other, so there is no change map. The measurements above still count.")
    return result
  },
  saveReport: async (month) => {
    const name = `Gain report ${z.string().regex(/^\d{4}-\d{2}$/).parse(month)}.pdf`
    const { filePath: path } = await dialog.showSaveDialog({ title: 'Save the report', defaultPath: join(app.getPath('documents'), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (!path) return null
    const pdf = await win!.webContents.printToPDF({
      pageSize: 'A4', printBackground: true, generateTaggedPDF: true, margins: { top: 0.55, bottom: 0.7, left: 0.6, right: 0.6 }, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font:9px Segoe UI;color:#444"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
    })
    try {
      writeFileSync(path, pdf)
    } catch (e) {
      const busy = ['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')
      throw busy ? new Error("The report couldn't be saved there. If that file is open in another program, close it first, or choose another name or folder.") : e
    }
    return { path, cloud: isCloudFolder(path) }
  },
  saveTape: (tape) => {
    store.saveTape(db, tapeSchema.parse(tape))
    backUp()
  },
  deleteTape: (date) => store.deleteTape(db, z.iso.date().parse(date)),
  turnOnLock: async (password) => {
    const code = await lock.turnOn(passwordSchema.parse(password))
    backUp()
    return code
  },
  unlock: (password) => lock.unlock(z.string().parse(password)),
  lockNow: () => void (lock.key = null),
  newPassword: async (secret, password) => {
    await lock.newPassword(z.string().parse(secret), passwordSchema.parse(password))
    backUp()
  },
  turnOffLock: async (password) => {
    await lock.turnOff(z.string().parse(password))
    backUp()
  },
  setBackupPhotos: (on) => {
    setSetting(db, 'backupPhotos', z.boolean().parse(on))
    if (on) backUp()
  },
  saveReminders: (reminders) => {
    const r = remindersSchema.parse(reminders)
    setSetting(db, 'reminders', r)
    updateTray(r, () => openWindow())
    updateLogin(r)
  },
  testReminder: () => notify({ title: 'This is how a reminder looks', body: 'Click it to open Gain.' }, () => openWindow()),
  importSessions: (sessions, aliases) => {
    const list = z.array(sessionSchema).max(10_000).parse(sessions)
    const names = z.record(z.string(), z.string()).parse(aliases)
    // Something to go back to if the import turns out wrong.
    backUp()
    return store.importSessions(db, list, names)
  }
}

function registerApi() {
  for (const [name, fn] of Object.entries(api)) {
    ipcMain.handle(name, async (_event, ...args): Promise<Result<unknown>> => {
      try {
        return { ok: true, value: await fn(...args) }
      } catch (e) {
        console.error(name, e)
        return { ok: false, error: message(e) }
      }
    })
  }
}

/** Opens the database. If it is damaged, offers a backup and keeps the damaged file. False = quit. */
async function openOrRecover(): Promise<boolean> {
  try {
    db = open()
    return true
  } catch (e) {
    if (!isDamage(e)) {
      dialog.showErrorBox("Gain can't open your data", `${message(e)}\n\nNothing was changed. Your data is in:\n${dbPath}`)
      return false
    }
  }
  const latest = listIn(localBackups, 'local')
    .sort((a, b) => b.when.localeCompare(a.when))
    .find((b) => {
      try {
        checkDb(b.id)
        return true
      } catch {
        return false
      }
    })
  const buttons = [...(latest ? ['Restore latest backup'] : []), 'Choose a backup file', 'Quit']
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Gain',
    message: 'Your data file is damaged.',
    detail: latest
      ? `The latest good backup on this laptop is from ${latest.when.replace('T', ' at ')}. The damaged file will be kept.`
      : 'No backup was found on this laptop. If you have one on a USB drive or OneDrive, choose it now. The damaged file will be kept.',
    buttons,
    cancelId: buttons.length - 1,
    noLink: true
  })
  const choice = buttons[response]
  const source = choice === 'Restore latest backup' ? latest!.id : choice === 'Choose a backup file' ? await pickBackupFile() : null
  if (!source) return false
  try {
    checkDb(source)
    const aside = join(dataDir, `gain-damaged-${stamp(new Date())}.db`)
    for (const suffix of ['', '-wal', '-shm']) if (existsSync(dbPath + suffix)) renameSync(dbPath + suffix, aside + suffix)
    restoreFile(source, dbPath)
    db = open()
    await bringPhotosBack(source)
    return true
  } catch (e) {
    dialog.showErrorBox("Gain couldn't restore the backup", message(e))
    return false
  }
}

/** Shows the window, making it first if it was closed. */
function openWindow(screen?: string) {
  if (!win) return createWindow(screen)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (screen) win.webContents.send('open', screen)
}

function createWindow(screen = '') {
  win = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 820,
    minHeight: 600,
    show: false,
    backgroundColor: '#121410',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => {
    win = null
    cancelScan()
    // The password is needed again next time, also while Gain stays next to the clock.
    lock.key = null
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void win.loadURL(`${devUrl}#${screen}`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: screen })
}

function blockNetwork() {
  const devHost = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL && new URL(process.env.ELECTRON_RENDERER_URL).host
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    const url = new URL(details.url)
    done({ cancel: !['file:', 'data:', 'blob:', 'devtools:'].includes(url.protocol) && url.host !== devHost })
  })
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done, details) =>
    // The camera for progress photos. Never the microphone.
    done(permission === 'media' && 'mediaTypes' in details && details.mediaTypes?.join() === 'video')
  )
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => db?.isOpen && openWindow())
  app.on('window-all-closed', () => {
    if (!db?.isOpen || !wantsBackground(getSettings(db).reminders)) app.quit()
  })
  app.on('quit', () => db?.isOpen && db.close())
  void app.whenReady().then(async () => {
    app.setAppUserModelId('app.gain.desktop')
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'editMenu' },
        { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }] }
      ])
    )
    blockNetwork()
    mkdirSync(dataDir, { recursive: true })
    if (!(await openOrRecover())) return app.quit()
    if (sample && !getProfile(db)) {
      for (const p of samplePhotos(toDate(new Date()))) {
        writeMedia(mediaDir, p.photo.id, 'jpg', p.jpeg, null)
        store.addPhoto(db, p.photo)
      }
      for (const s of await sampleScans(toDate(new Date()))) {
        for (const [kind, bytes] of Object.entries(s.files)) writeMedia(mediaDir, s.scan.id, kind as Kind, bytes, null)
        store.saveScan(db, s.scan)
        if (!store.getPlaces(db)) setSetting(db, 'scanPlaces', s.scan.measured!.places)
      }
      store.saveTape(db, { date: addDays(toDate(new Date()), -84), values: { waist: 82, upperArmL: 34, upperArmR: 34.5, thighL: 55 } })
      store.saveTape(db, { date: addDays(toDate(new Date()), -21), values: { waist: 82.5, upperArmL: 35.5, upperArmR: 36, thighL: 56 } })
      fillWithSample(db)
    }
    registerApi()
    backUpIfDue()
    setInterval(backUpIfDue, 60 * 60 * 1000)
    const { reminders } = getSettings(db)
    updateTray(reminders, () => openWindow())
    // Started by Windows: wait in the tray.
    if (!(app.commandLine.hasSwitch('hidden') && wantsBackground(reminders))) createWindow()
    const check = () => {
      try {
        remind()
      } catch (e) {
        console.error('remind', e)
      }
    }
    check()
    setInterval(check, 60_000)
  })
}
