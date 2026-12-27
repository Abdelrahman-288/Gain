import type { CalorieTarget, Day, FoodChange, FoodData, FoodPrefs, Meal, MealItem, MealLog } from './food'
import type { Draft, Profile } from './profile'
import type { Align, Checkin, Photo, Reminders } from './progress'
import type { Comparison, FoundScan, ImportResult, Places, ReadAs, Scan, Tape } from './scan'
import type { Block, CustomExercise, LogDraft, PlanChange, SaveSession, Session, Training } from './training'
import type { Unit } from './units'

export type Settings = { unit: Unit; backupFolder: string | null; /** Copy photos and scans to the backup folder too. */ backupPhotos: boolean; /** Checked for new scan files. */ scanFolder: string | null; reminders: Reminders }
export type BackupInfo = { id: string; when: string; place: 'chosen' | 'local' }
export type BackupStatus = {
  localFolder: string
  last: BackupInfo | null
  /** Plain-language problem with the last attempt, or null. */
  problem: string | null
  cloud: boolean
}
/** Whether photos and scans are encrypted with a password, and whether it was entered. */
export type LockState = 'off' | 'locked' | 'open'
export type AppState = {
  version: string
  profile: Profile | null
  draft: Draft | null
  settings: Settings
  training: Training
  food: FoodData
  checkins: Checkin[]
  photos: Photo[]
  /** Oldest first. */
  scans: Scan[]
  /** Where scans are measured. null before the first usable scan. */
  places: Places | null
  tape: Tape[]
  lock: LockState
  /** Started with made-up data, in its own folder. */
  sample: boolean
  backup: BackupStatus
}
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export type Api = {
  getState(): Promise<AppState>
  saveDraft(draft: Draft | null): Promise<void>
  saveProfile(profile: Profile): Promise<void>
  setUnit(unit: Unit): Promise<void>
  /** false = the user cancelled the folder window. */
  chooseBackupFolder(): Promise<boolean>
  backupNow(): Promise<void>
  listBackups(): Promise<BackupInfo[]>
  /** Pass null to pick a file. false = the user cancelled. */
  restore(id: string | null): Promise<boolean>
  /** Adds the block, or replaces the one with the same id. */
  saveBlock(block: Block, change: PlanChange | null): Promise<void>
  /** Replaces whatever was logged for that date. */
  saveSession(data: SaveSession): Promise<void>
  deleteSession(date: string): Promise<void>
  addExercise(exercise: CustomExercise): Promise<void>
  saveLogDraft(draft: LogDraft | null): Promise<void>
  copyText(text: string): Promise<void>
  saveDay(day: Day): Promise<void>
  /** Also takes these ingredients out of the pantry. */
  logMeal(log: MealLog, items: MealItem[]): Promise<void>
  /** Also puts back what the meal took from the pantry. */
  removeMealLog(id: string): Promise<void>
  saveFood(id: string, change: FoodChange): Promise<void>
  deleteFood(id: string): Promise<void>
  addToPantry(items: MealItem[]): Promise<void>
  saveMeal(meal: Meal): Promise<void>
  deleteMeal(id: string): Promise<void>
  addTarget(target: CalorieTarget): Promise<void>
  saveFoodPrefs(prefs: FoodPrefs): Promise<void>
  saveCheckin(checkin: Checkin): Promise<void>
  /** The picture must be a JPEG. */
  addPhoto(photo: Photo, jpeg: Uint8Array): Promise<void>
  alignPhoto(id: string, align: Align): Promise<void>
  deletePhoto(id: string): Promise<void>
  /** null = the file is gone. */
  readPhoto(id: string): Promise<Uint8Array<ArrayBuffer> | null>
  heicToJpeg(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>>
  /** false = the user cancelled the folder window. */
  chooseScanFolder(): Promise<boolean>
  stopScanFolder(): Promise<void>
  /** New files in the scan folder. `waiting` = files that may still be copying. */
  newScans(): Promise<{ files: FoundScan[]; waiting: number; missing: boolean }>
  skipScan(path: string): Promise<void>
  /** null = the user cancelled. */
  pickScan(): Promise<string | null>
  importScan(path: string, as: ReadAs | null): Promise<ImportResult>
  cancelScan(): Promise<void>
  /** The simplified shape, see unpackMesh. null = the file is gone. */
  readScan(id: string): Promise<Uint8Array<ArrayBuffer> | null>
  changeScan(id: string, change: { date: string; turned: boolean }): Promise<void>
  deleteScan(id: string): Promise<void>
  /** Measures scans: all of them at these places, or at places found anew ('auto'), or only the outdated ones (null). false = cancelled. */
  measureScans(places: Places | 'auto' | null): Promise<boolean>
  /** How the surface moved between two scans. null = stopped. */
  compareScans(id: string, before: string): Promise<Comparison | null>
  /** Saves what is marked .print as a PDF. `cloud` = the folder syncs online. null = cancelled. */
  saveReport(month: string): Promise<{ path: string; cloud: boolean } | null>
  /** Replaces the tape values of that date. */
  saveTape(tape: Tape): Promise<void>
  deleteTape(date: string): Promise<void>
  /** Returns the recovery code, which can't be shown again. */
  turnOnLock(password: string): Promise<string>
  unlock(password: string): Promise<void>
  lockNow(): Promise<void>
  /** Needs the old password or the recovery code. */
  newPassword(secret: string, password: string): Promise<void>
  turnOffLock(password: string): Promise<void>
  setBackupPhotos(on: boolean): Promise<void>
  saveReminders(reminders: Reminders): Promise<void>
  testReminder(): Promise<void>
  /** Never replaces logged days. Returns how many sessions were added. */
  importSessions(sessions: Session[], aliases: Record<string, string>): Promise<number>
}

export const CHANNELS = ['getState', 'saveDraft', 'saveProfile', 'setUnit', 'chooseBackupFolder', 'backupNow', 'listBackups', 'restore', 'saveBlock', 'saveSession', 'deleteSession', 'addExercise', 'saveLogDraft', 'copyText',
  'saveDay', 'logMeal', 'removeMealLog', 'saveFood', 'deleteFood', 'addToPantry', 'saveMeal', 'deleteMeal', 'addTarget', 'saveFoodPrefs',
  'saveCheckin', 'addPhoto', 'alignPhoto', 'deletePhoto', 'readPhoto', 'heicToJpeg', 'setBackupPhotos', 'saveReminders', 'testReminder', 'importSessions',
  'chooseScanFolder', 'stopScanFolder', 'newScans', 'skipScan', 'pickScan', 'importScan', 'cancelScan', 'readScan', 'changeScan', 'deleteScan', 'measureScans', 'compareScans', 'saveReport', 'saveTape', 'deleteTape', 'turnOnLock', 'unlock', 'lockNow', 'newPassword', 'turnOffLock'] as const satisfies readonly (keyof Api)[]
