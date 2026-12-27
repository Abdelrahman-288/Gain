import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { copyTo, isCloudFolder, listIn, prune, restoreFile, runBackup, stamp, SUBFOLDER } from '../src/main/backup'
import { checkDb, isDamage, MIGRATIONS, openDb } from '../src/main/db'
import { backUpMedia, readMedia, removeMedia, writeMedia } from '../src/main/media'
import { processScan } from '../src/main/processScan'
import { findScans } from '../src/main/scanFolder'
import { buildBody, merge, sheet, writeObj } from '../src/scan/body'
import { unpackMesh } from '../src/scan/mesh'
import { outdated, RULES } from '../src/scan/measure'
import { scanSchema, tapeSchema, type Measured, type Scan } from '../src/shared/scan'
import { fillWithSample } from '../src/main/sample'
import { addTarget, changePantry, deleteMeal, getFood, logMeal, removeMealLog, saveDay, saveFood, saveFoodPrefs, saveMeal } from '../src/main/store'
import { deleteTape, getPlaces, getTape, saveTape } from '../src/main/store'
import { deleteScan, getScans, getSeenScans, markSeen, saveScan } from '../src/main/store'
import { addPhoto, alignPhoto, deletePhoto, getCheckins, getDeletedMedia, getPhotos, importSessions, markDeleted, saveCheckin } from '../src/main/store'
import { addExercise, deleteSession, getDraft, getProfile, getSettings, getTraining, saveBlock, saveProfile, saveSession, setSetting } from '../src/main/store'
import { LIBRARY } from '../src/core/exercises'
import { buildBlock } from '../src/core/plan'
import { sampleData } from '../src/core/sample'
import { DEFAULT_PREFS } from '../src/shared/food'
import { DEFAULT_REMINDERS, NO_ALIGN, photoIdSchema, type Checkin, type Photo } from '../src/shared/progress'
import { emptyDraft, type Profile } from '../src/shared/profile'
import { saveSessionSchema, type LogDraft, type SaveSession } from '../src/shared/training'

const profile: Profile = {
  about: { birthDate: '1998-03-02', sex: 'male', heightCm: 180, weightKg: 78 },
  goal: { pace: 'middle', success: '' },
  history: { years: 2, lifts: [{ name: 'Bench', weightKg: 60, reps: 8 }], routine: '', priorities: ['Chest'] },
  gym: { equipment: ['Barbell'], smallestPlateKg: 1.25, dumbbellStepKg: 2, days: ['Monday', 'Thursday'], minutes: 60 },
  injuries: { list: [], avoid: '' },
  food: { likes: 'eggs', avoids: '', currency: 'EUR', weeklyBudget: 60, mealsPerDay: 4, cooks: 'yes' }
}

let dir: string
let path: string
const open: DatabaseSync[] = []
const track = (db: DatabaseSync) => (open.push(db), db)
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gain-test-'))
  path = join(dir, 'gain.db')
})
afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close()
  rmSync(dir, { recursive: true, force: true })
})

test('data survives closing and reopening; saving the profile clears the draft', () => {
  let db = track(openDb(path))
  expect(getProfile(db)).toBeNull()
  expect(getSettings(db)).toEqual({ unit: 'kg', backupFolder: null, backupPhotos: true, scanFolder: null, reminders: DEFAULT_REMINDERS })
  setSetting(db, 'draft', { ...emptyDraft(), step: 3 })
  setSetting(db, 'unit', 'lb')
  db.close()
  db = track(openDb(path))
  expect(getDraft(db)?.step).toBe(3)
  saveProfile(db, profile)
  expect(getProfile(db)).toEqual(profile)
  expect(getDraft(db)).toBeNull()
  expect(getSettings(db).unit).toBe('lb')
})

test('updates back up existing data first, and a failed update changes nothing', () => {
  const hook = vi.fn()
  const db = track(openDb(path, { beforeMigrate: hook }))
  expect(hook).not.toHaveBeenCalled()
  saveProfile(db, profile)
  db.close()
  const broken = [...MIGRATIONS, 'CREATE TABLE extra (id INTEGER); INSERT INTO nowhere VALUES (1);']
  expect(() => openDb(path, { migrations: broken, beforeMigrate: hook })).toThrow()
  expect(hook).toHaveBeenCalledOnce()
  const again = track(openDb(path))
  expect(getProfile(again)).toEqual(profile)
  expect(again.prepare("SELECT 1 FROM sqlite_master WHERE name = 'extra'").get()).toBeUndefined()
})

test('backup and restore round trip', () => {
  let db = track(openDb(path))
  saveProfile(db, profile)
  expect(runBackup(db, null, join(dir, 'local'), new Date(2026, 0, 5, 9, 30))).toBeNull()
  const [backup] = listIn(join(dir, 'local'), 'local')
  expect(backup!.when).toBe('2026-01-05T09:30:00')
  saveProfile(db, { ...profile, about: { ...profile.about, weightKg: 90 } })
  db.close()
  restoreFile(backup!.id, path)
  db = track(openDb(path))
  expect(getProfile(db)).toEqual(profile)
  expect(readdirSync(dir).filter((f) => f.includes('incoming'))).toEqual([])
})

test('a missing chosen folder falls back to the laptop and says so', () => {
  const db = track(openDb(path))
  const usb = join(dir, 'usb')
  expect(runBackup(db, usb, join(dir, 'local'))).toContain('saved on this laptop')
  expect(existsSync(usb)).toBe(false)
  expect(listIn(join(dir, 'local'), 'local')).toHaveLength(1)
  mkdirSync(usb)
  expect(runBackup(db, usb, join(dir, 'local'))).toBeNull()
  expect(listIn(join(usb, SUBFOLDER), 'chosen')).toHaveLength(1)
})

test('bad files are refused and current data is untouched', () => {
  const db = track(openDb(path))
  saveProfile(db, profile)
  db.close()
  const before = readFileSync(path)

  const junk = join(dir, 'junk.db')
  writeFileSync(junk, 'this is not a database at all')
  const foreign = join(dir, 'foreign.db')
  const other = new DatabaseSync(foreign)
  other.exec('CREATE TABLE t (x)')
  other.close()
  const newer = join(dir, 'newer.db')
  openDb(newer, { migrations: [...MIGRATIONS, 'CREATE TABLE later (x)'] }).close()

  expect(() => restoreFile(junk, path)).toThrow(/not a Gain/)
  expect(() => restoreFile(foreign, path)).toThrow(/not a Gain/)
  expect(() => restoreFile(newer, path)).toThrow(/newer version/)
  expect(() => restoreFile(join(dir, 'gone.db'), path)).toThrow()
  expect(readFileSync(path).equals(before)).toBe(true)
  checkDb(path)
})

test('an empty file left by a crash on first start is set up normally', () => {
  writeFileSync(path, '')
  expect(getProfile(track(openDb(path)))).toBeNull()
})

test('a damaged database is refused, not overwritten', () => {
  writeFileSync(path, Buffer.alloc(8192, 7))
  try {
    openDb(path)
    expect.unreachable()
  } catch (e) {
    expect(isDamage(e)).toBe(true)
  }
  expect(readFileSync(path).equals(Buffer.alloc(8192, 7))).toBe(true)
})

test('keeps 14 days and 12 months of backups, and never touches other files', () => {
  const names = Array.from({ length: 400 }, (_, i) => `gain-${stamp(new Date(2026, 0, 1 + i, 20))}.db`)
  const morning = `gain-${stamp(new Date(2026, 0, 400, 8))}.db`
  const gone = prune([...names, morning, 'holiday.jpg', 'before-restore-2026-01-01-080000.db'])
  const kept = names.filter((n) => !gone.includes(n))
  expect(gone).toContain(morning)
  expect(gone.every((n) => n.startsWith('gain-'))).toBe(true)
  expect(kept.slice(-14)).toEqual(names.slice(-14))
  expect(new Set(kept.map((n) => n.slice(5, 12))).size).toBe(12)
  // 14 days cover the newest month, plus the last backup of 11 earlier ones, at most.
  expect(kept.length).toBeLessThanOrEqual(25)
})

test('a backup that fails leaves no half-written file', () => {
  const db = track(openDb(path))
  db.close()
  expect(() => copyTo(db, join(dir, 'local'), 'gain-x.db')).toThrow()
  expect(readdirSync(join(dir, 'local'))).toEqual([])
})

test('cloud folders are recognised', () => {
  expect(isCloudFolder('C:\\Users\\me\\OneDrive\\Backup')).toBe(true)
  expect(isCloudFolder('E:\\Backup')).toBe(false)
})

const DAY = '2026-01-05'
const block = buildBlock({ profile, split: 'full', today: DAY, number: 1, startSets: 10, exercises: LIBRARY, id: 'b1' })
const saved: SaveSession = {
  session: { date: DAY, status: 'trained', blockId: 'b1', day: 0, light: false, entries: [
    { exerciseId: 'back-squat', effort: 'hard', sets: [{ weightKg: 100, reps: 8 }, { weightKg: 100, reps: 7 }] },
    { exerciseId: 'bench-press', effort: null, sets: [{ weightKg: 61.23497, reps: 8 }] }
  ] },
  pains: [{ date: DAY, area: 'Knee', side: 'Left', severity: 4, exerciseId: 'back-squat' }],
  aliases: { flat: 'bench-press' }
}

test('training survives reopening; saving a day again replaces it; deleting removes all of it', () => {
  let db = track(openDb(path))
  saveBlock(db, block, { date: DAY, what: 'Started block 1', why: 'New plan' })
  addExercise(db, { id: 'c1', name: 'Sled push', muscle: 'Quads', kind: 'machine' })
  const draft: LogDraft = { date: DAY, unit: 'kg', status: 'trained', day: 0, rows: [{ exerciseId: 'back-squat', text: '100x', effort: null }], pains: [], aliases: {} }
  setSetting(db, 'logDraft', draft)
  expect(getTraining(db).draft).toEqual(draft)
  saveSession(db, saved)
  db.close()
  db = track(openDb(path))
  expect(getTraining(db)).toEqual({
    blocks: [block], sessions: [saved.session], pains: saved.pains, aliases: saved.aliases, draft: null,
    custom: [{ id: 'c1', name: 'Sled push', muscle: 'Quads', kind: 'machine' }], changes: [{ date: DAY, what: 'Started block 1', why: 'New plan' }]
  })
  const rest: SaveSession = { session: { ...saved.session, status: 'rest', day: null, entries: [] }, pains: [], aliases: {} }
  saveSession(db, rest)
  expect(getTraining(db)).toMatchObject({ sessions: [rest.session], pains: [] })
  saveBlock(db, { ...block, split: 'ppl' }, null)
  expect(getTraining(db).blocks).toEqual([{ ...block, split: 'ppl' }])
  saveSession(db, saved)
  deleteSession(db, DAY)
  expect(getTraining(db)).toMatchObject({ sessions: [], pains: [] })
  expect(db.prepare('SELECT count(*) AS n FROM set_log').get()).toEqual({ n: 0 })
})

test('a session that fails half-way leaves the old one in place', () => {
  const db = track(openDb(path))
  saveBlock(db, block, null)
  saveSession(db, saved)
  const twice = { ...saved, session: { ...saved.session, entries: saved.session.entries.slice(0, 1) }, pains: [...saved.pains, ...saved.pains] }
  expect(() => saveSession(db, twice)).toThrow()
  expect(getTraining(db).sessions).toEqual([saved.session])
})

test('impossible sessions are refused', () => {
  const bad = (session: object) => saveSessionSchema.safeParse({ ...saved, session: { ...saved.session, ...session } }).success
  expect([bad({}), bad({ entries: [] }), bad({ status: 'rest' }), bad({ date: '2026-02-30' })]).toEqual([true, false, false, false])
})

test('data from version 0.1 is updated and kept', () => {
  const old = track(openDb(path, { migrations: MIGRATIONS.slice(0, 1) }))
  saveProfile(old, profile)
  old.close()
  const hook = vi.fn()
  const db = track(openDb(path, { beforeMigrate: hook }))
  expect(hook).toHaveBeenCalledOnce()
  expect(getProfile(db)).toEqual(profile)
  expect(getTraining(db)).toEqual({ blocks: [], sessions: [], pains: [], custom: [], aliases: {}, changes: [], draft: null })
})

test('data from version 0.2 is updated and kept', () => {
  const old = track(openDb(path, { migrations: MIGRATIONS.slice(0, 2) }))
  saveProfile(old, profile)
  saveBlock(old, block, null)
  saveSession(old, saved)
  const before = getTraining(old)
  old.close()
  const db = track(openDb(path))
  expect(getTraining(db)).toEqual(before)
  expect(getFood(db)).toEqual({ days: [], logs: [], foods: {}, meals: [], targets: [], prefs: DEFAULT_PREFS })
})

test('food data survives reopening, and the pantry follows meals exactly', () => {
  let db = track(openDb(path))
  saveDay(db, { date: DAY, weightKg: 80.2, sleepH: null, ateAll: false })
  saveDay(db, { date: DAY, weightKg: 80.2, sleepH: 7.5, ateAll: true })
  saveFood(db, 'rice', { price: 2 })
  changePantry(db, [{ foodId: 'rice', grams: 100 }], 1)
  const log = { id: 'l1', date: DAY, name: 'Chicken, rice and broccoli', mealId: 'chicken-rice', kcal: 700, protein: 50, cost: null }
  logMeal(db, log, [{ foodId: 'rice', grams: 90 }, { foodId: 'broccoli', grams: 150 }])
  logMeal(db, { ...log, id: 'l2' }, [{ foodId: 'rice', grams: 90 }])
  expect(getFood(db).foods).toEqual({ rice: { price: 2, pantryG: 0 } })
  // The second meal only took the 10 g that were left.
  removeMealLog(db, 'l2')
  removeMealLog(db, 'l2')
  expect(getFood(db).foods.rice!.pantryG).toBe(10)
  const own = { id: 'm1', name: 'My bowl', slot: 'main' as const, minutes: 5, steps: '', items: [{ foodId: 'rice', grams: 100 }] }
  saveMeal(db, own)
  saveMeal(db, { ...own, id: 'm2' })
  deleteMeal(db, 'm2')
  addTarget(db, { date: DAY, kcal: 3000, reason: 'Flat' })
  saveFoodPrefs(db, { ...DEFAULT_PREFS, usual: ['m1'] })
  db.close()
  db = track(openDb(path))
  expect(getFood(db)).toEqual({
    days: [{ date: DAY, weightKg: 80.2, sleepH: 7.5, ateAll: true }], logs: [log], foods: { rice: { price: 2, pantryG: 10 } }, meals: [own],
    targets: [{ date: DAY, kcal: 3000, reason: 'Flat' }], prefs: { ...DEFAULT_PREFS, usual: ['m1'] }
  })
})

test('sample data is stored completely', () => {
  const db = track(openDb(path))
  fillWithSample(db, DAY)
  const want = sampleData(DAY)
  expect(getProfile(db)).toEqual(want.profile)
  expect(getTraining(db).sessions).toEqual(want.training.sessions)
  expect(getFood(db).days).toEqual(want.food.days)
  expect(getCheckins(db)).toEqual(want.checkins)
})

const checkin: Checkin = { week: '2026-03-02', savedOn: '2026-03-08', weightKg: 80.1, headline: 'Eat more', fix: 'Add 150 kcal', sure: 'Sure', links: [{ id: 'sleep', name: 'Sleep', severity: 0, value: '7.5 h', detail: '' }] }
const photo = (n: number, date = DAY): Photo => ({ id: `00000000-0000-4000-8000-00000000000${n}`, date, pose: 'front', align: NO_ALIGN })
const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3])

test('data from version 0.3 is updated and kept', () => {
  const old = track(openDb(path, { migrations: MIGRATIONS.slice(0, 3) }))
  saveProfile(old, profile)
  saveBlock(old, block, null)
  saveSession(old, saved)
  saveDay(old, { date: DAY, weightKg: 80, sleepH: 8, ateAll: true })
  const before = [getTraining(old), getFood(old)]
  old.close()
  const db = track(openDb(path))
  expect([getTraining(db), getFood(db)]).toEqual(before)
  expect([getCheckins(db), getPhotos(db)]).toEqual([[], []])
})

test('check-ins and photos survive reopening; a week has one check-in', () => {
  let db = track(openDb(path))
  saveCheckin(db, { ...checkin, headline: 'First try' })
  saveCheckin(db, checkin)
  addPhoto(db, photo(1))
  addPhoto(db, photo(2, '2026-01-01'))
  addPhoto(db, photo(3))
  alignPhoto(db, photo(1).id, { x: 0.1, y: -0.2, scale: 1.3 })
  expect(() => alignPhoto(db, photo(1).id, { x: 9, y: 0, scale: 1 })).toThrow()
  deletePhoto(db, photo(3).id)
  db.close()
  db = track(openDb(path))
  expect(getCheckins(db)).toEqual([checkin])
  expect(getPhotos(db)).toEqual([photo(2, '2026-01-01'), { ...photo(1), align: { x: 0.1, y: -0.2, scale: 1.3 } }])
  expect(getDeletedMedia(db)).toEqual([photo(3).id])
  // An older backup still lists photo 1. Deleted photos must not come back.
  markDeleted(db, [photo(1).id, photo(3).id])
  expect(getPhotos(db).map((p) => p.id)).toEqual([photo(2).id])
})

const names = (folder: string) => readdirSync(folder).sort()
const id = (n: number) => photo(n).id

test('photo and scan files are copied once, and only the wanted ones', () => {
  const [from, to] = [join(dir, 'media'), join(dir, 'usb', 'media')]
  expect(() => writeMedia(from, id(1), 'jpg', new Uint8Array([1, 2]), null)).toThrow("couldn't be read")
  backUpMedia(from, to, [id(1)], true)
  writeMedia(from, id(1), 'jpg', jpeg, null)
  writeMedia(from, id(2), 'jpg', jpeg, null)
  writeMedia(from, id(3), 'view', jpeg, null)
  backUpMedia(from, to, [id(1), id(9)], false)
  expect(existsSync(to)).toBe(false)
  backUpMedia(from, to, [id(1), id(3), id(9)], true)
  expect(names(to)).toEqual([`${id(1)}.jpg`, `${id(3)}.view`])
  expect([...readMedia(to, id(1), 'jpg', null)!]).toEqual([...jpeg])
  writeFileSync(join(to, `${id(1)}.jpg`), 'kept')
  backUpMedia(from, to, [id(1)], true)
  expect(readFileSync(join(to, `${id(1)}.jpg`), 'utf8')).toBe('kept')
  removeMedia(to, [id(1), id(9)])
  expect(readMedia(to, id(1), 'jpg', null)).toBeNull()
  expect(photoIdSchema.safeParse('../../gain').success).toBe(false)
})

test('scans: saved, changed, deleted for good, and files are offered once', () => {
  let db = track(openDb(path))
  const report = { unit: 'm', up: 'y', heightCm: 180.2, expectedCm: 180, triangles: 1000, holePercent: 0.1, quality: 'warnings', issues: ['arms'] } as const
  const scan = (n: number, date: string): Scan => ({ id: id(n), date, name: 'a.glb', turned: false, report: { ...report, issues: ['arms'] }, measured: null })
  saveScan(db, scan(1, '2026-02-01'))
  saveScan(db, scan(2, '2026-01-01'))
  saveScan(db, { ...scan(1, '2026-02-02'), turned: true })
  expect(() => saveScan(db, scan(3, 'soon'))).toThrow()
  markSeen(db, 'a.glb|1|2')
  markSeen(db, 'a.glb|1|2')
  db.close()
  db = track(openDb(path))
  expect(getScans(db)).toEqual([scan(2, '2026-01-01'), { ...scan(1, '2026-02-02'), turned: true }])
  expect([...getSeenScans(db)]).toEqual(['a.glb|1|2'])
  deleteScan(db, id(2))
  expect(getDeletedMedia(db)).toEqual([id(2)])
  markDeleted(db, [id(1)])
  expect(getScans(db)).toEqual([])
})

test('scan folder: waits until a file stops changing, skips known and unrelated files', async () => {
  const folder = join(dir, 'scans')
  mkdirSync(folder)
  const look = async (now: number, seen = new Set<string>()) => {
    const { ready, waiting } = await findScans(folder, seen, now)
    return [ready.map((f) => f.name), waiting]
  }
  expect(await look(0)).toEqual([[], 0])
  writeFileSync(join(folder, 'body.glb'), 'half')
  writeFileSync(join(folder, 'notes.txt'), 'x')
  copyFileSync(join(__dirname, 'fixtures/log.xlsx'), join(folder, 'other.zip'))
  expect(await look(1000)).toEqual([[], 2])
  expect(await look(3000)).toEqual([[], 1])
  writeFileSync(join(folder, 'body.glb'), 'complete')
  expect(await look(7000)).toEqual([[], 1])
  expect(await look(9000)).toEqual([[], 1])
  expect(await look(12100)).toEqual([['body.glb'], 0])
  // Stays offered while another one arrives.
  writeFileSync(join(folder, 'second.ply'), 'x')
  expect(await look(12200)).toEqual([['body.glb'], 1])
  const { ready } = await findScans(folder, new Set(), 20000)
  expect(ready.map((f) => f.name)).toEqual(['body.glb', 'second.ply'])
  expect(await look(20100, new Set([ready[0]!.key]))).toEqual([['second.ply'], 0])
  await expect(findScans(join(dir, 'gone'), new Set())).rejects.toThrow()
})

test('from a scan file to what is stored', async () => {
  const room = merge(buildBody({}, 1.2), sheet([-100, 0, -100], [200, 0, 0], [0, 0, 200]))
  const steps: string[] = []
  const { report, files, measured, turned } = (await processScan('a.obj', writeObj(room), 180, undefined, (s) => steps.push(s)))!
  expect([report.quality, steps.length]).toEqual(['good', 7])
  expect(Object.values(measured.girths).every((cm) => cm! > 10)).toBe(true)
  // The same file with front and back swapped is noticed only if they really differ, so this one stays.
  expect(turned).toBe(false)
  expect(gunzipSync(files.scan)).toEqual(Buffer.from(writeObj(room)))
  expect(unpackMesh(files.mesh).indices.length / 3).toBe(report.triangles)
  expect(unpackMesh(files.view).indices.length).toBeGreaterThan(20000)
  expect(await processScan('a.obj', writeObj(room), 110)).toBeNull()
}, 20_000)

test('an import adds new days only, and all or nothing', () => {
  const db = track(openDb(path))
  saveBlock(db, block, null)
  saveSession(db, saved)
  const before = getTraining(db).sessions
  const old = { ...before[0]!, date: '2025-01-06', blockId: null, day: null }
  expect(importSessions(db, [old, { ...old, date: before[0]!.date, entries: [] }], { 'old bench': 'bench-press' })).toBe(1)
  expect(getTraining(db).sessions).toEqual([old, ...before])
  expect(getTraining(db).aliases).toMatchObject({ 'old bench': 'bench-press' })
  const broken = { ...old, date: '2025-01-08', entries: [{ exerciseId: 'squat', effort: null, sets: [{ weightKg: null as never, reps: 5 }] }] }
  expect(() => importSessions(db, [{ ...old, date: '2025-01-07' }, broken], {})).toThrow()
  expect(getTraining(db).sessions).toHaveLength(2)
})

test('tape values: one set per day, sensible numbers only, and places survive reopening', () => {
  let db = track(openDb(path))
  expect(getPlaces(db)).toBeNull()
  const places = { neck: 0.85, shoulders: 0.8, chest: 0.71, waist: 0.61, hips: 0.51, upperArm: 0.095, forearm: 0.22, thigh: 0.375, calf: 0.2 }
  setSetting(db, 'scanPlaces', places)
  saveTape(db, { date: '2026-02-01', values: { waist: 80 } })
  saveTape(db, { date: '2026-01-01', values: { upperArmL: 35 } })
  saveTape(db, { date: '2026-02-01', values: { waist: 81.5, neck: 38 } })
  db.close()
  db = track(openDb(path))
  expect(getPlaces(db)).toEqual(places)
  expect(getTape(db)).toEqual([{ date: '2026-01-01', values: { upperArmL: 35 } }, { date: '2026-02-01', values: { waist: 81.5, neck: 38 } }])
  deleteTape(db, '2026-01-01')
  expect(getTape(db)).toHaveLength(1)
  for (const bad of [{ waist: 0.8 }, { waist: 800 }, { ears: 20 }]) expect(tapeSchema.safeParse({ date: '2026-02-01', values: bad }).success).toBe(false)
})

test('scans from version 0.5 open, and count as not measured', () => {
  const db = track(openDb(path))
  const { measured: _, ...old } = scanSchema.parse({ id: id(1), date: '2026-01-01', name: 'a', turned: false, report: { unit: 'm', up: 'y', heightCm: 181, expectedCm: 180, triangles: 1, holePercent: 0, quality: 'good', issues: [] } })
  db.prepare('INSERT INTO scan VALUES (?, ?, ?)').run(old.id, old.date, JSON.stringify(old))
  const [scan] = getScans(db)
  expect(scan!.measured).toBeNull()
  expect(outdated(scan!, 180)).toBe(true)
  const done = { ...scan!, measured: { rules: RULES, height: 180 } as Measured }
  expect([outdated(done, 180), outdated(done, 178.5), outdated({ ...done, measured: { ...done.measured, rules: RULES - 1 } }, 180)]).toEqual([false, true, true])
})
