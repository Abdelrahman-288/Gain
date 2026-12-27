import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Settings } from '../shared/api'
import { daySchema, DEFAULT_PREFS, foodChangeSchema, foodPrefsSchema, mealLogSchema, mealSchema, targetSchema, type CalorieTarget, type Day, type FoodChange, type FoodData, type FoodPrefs, type Meal, type MealItem, type MealLog } from '../shared/food'
import { alignSchema, checkinSchema, DEFAULT_REMINDERS, photoSchema, remindersSchema, type Align, type Checkin, type Photo } from '../shared/progress'
import { placesSchema, scanSchema, tapeSchema, type Places, type Scan, type Tape } from '../shared/scan'
import { draftSchema, profileSchema, type Draft, type Profile } from '../shared/profile'
import { blockSchema, customExerciseSchema, logDraftSchema, painSchema, sessionSchema, type Block, type CustomExercise, type PlanChange, type SaveSession, type Session, type SetLog, type Training } from '../shared/training'
import { transaction } from './db'

function getSetting(db: DatabaseSync, key: string): unknown {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key)
  return row ? JSON.parse(String(row.value)) : null
}

export function setSetting(db: DatabaseSync, key: keyof Settings | 'draft' | 'logDraft' | 'food' | 'reminded' | 'scanPlaces', value: unknown): void {
  if (value === null) db.prepare('DELETE FROM setting WHERE key = ?').run(key)
  else db.prepare('INSERT INTO setting VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
}

export const getSettings = (db: DatabaseSync): Settings => ({
  unit: getSetting(db, 'unit') === 'lb' ? 'lb' : 'kg',
  backupFolder: getSetting(db, 'backupFolder') as string | null,
  backupPhotos: getSetting(db, 'backupPhotos') !== false,
  scanFolder: getSetting(db, 'scanFolder') as string | null,
  reminders: remindersSchema.catch(DEFAULT_REMINDERS).parse(getSetting(db, 'reminders'))
})

export function getDraft(db: DatabaseSync): Draft | null {
  const draft = getSetting(db, 'draft')
  return draft === null ? null : draftSchema.parse(draft)
}

export function getProfile(db: DatabaseSync): Profile | null {
  const row = db.prepare('SELECT data FROM profile').get()
  return row ? profileSchema.parse(JSON.parse(String(row.data))) : null
}

/** Saves the finished profile and clears the draft it came from. */
export function saveProfile(db: DatabaseSync, profile: Profile, now = new Date()): void {
  transaction(db, () => {
    db.prepare('INSERT INTO profile VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
      .run(JSON.stringify(profile), now.toISOString())
    setSetting(db, 'draft', null)
  })
}

export function getTraining(db: DatabaseSync): Training {
  const all = (sql: string) => db.prepare(sql).all() as Record<string, unknown>[]
  const sets = new Map<string, SetLog[]>()
  for (const r of all('SELECT * FROM set_log ORDER BY date, position, set_no')) {
    const key = `${r.date}|${r.position}`
    if (!sets.has(key)) sets.set(key, [])
    sets.get(key)!.push({ weightKg: Number(r.weight_kg), reps: Number(r.reps) })
  }
  const entries = Map.groupBy(all('SELECT * FROM exercise_log ORDER BY date, position'), (r) => r.date)
  // Unlike the other settings a broken log draft is only convenience data, so it is dropped rather than blocking the app.
  const draft = logDraftSchema.safeParse(getSetting(db, 'logDraft'))
  return {
    blocks: all('SELECT data FROM block ORDER BY number').map((r) => blockSchema.parse(JSON.parse(String(r.data)))),
    sessions: all('SELECT * FROM session ORDER BY date').map((r) =>
      sessionSchema.parse({
        date: r.date, status: r.status, blockId: r.block_id, day: r.day, light: r.light === 1,
        entries: (entries.get(r.date) ?? []).map((e) => ({ exerciseId: e.exercise_id, effort: e.effort, sets: sets.get(`${e.date}|${e.position}`) ?? [] }))
      })
    ),
    pains: all('SELECT date, area, side, severity, exercise_id AS exerciseId FROM pain_report ORDER BY date').map((r) => painSchema.parse(r)),
    custom: all('SELECT * FROM custom_exercise ORDER BY name').map((r) => customExerciseSchema.parse(r)),
    aliases: Object.fromEntries(all('SELECT * FROM exercise_alias').map((r) => [String(r.name), String(r.exercise_id)])),
    changes: all('SELECT date, what, why FROM plan_change ORDER BY id DESC LIMIT 20') as PlanChange[],
    draft: draft.success ? draft.data : null
  }
}

/** Adds a block or replaces the one with the same id. */
export function saveBlock(db: DatabaseSync, block: Block, change: PlanChange | null): void {
  transaction(db, () => {
    db.prepare('INSERT INTO block VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET number = excluded.number, data = excluded.data').run(block.id, block.number, JSON.stringify(block))
    if (change) db.prepare('INSERT INTO plan_change (date, what, why) VALUES (?, ?, ?)').run(change.date, change.what, change.why)
  })
}

/** Saves a day, replacing what was logged for it before, and clears the unfinished entry. */
export function saveSession(db: DatabaseSync, data: SaveSession): void {
  transaction(db, () => {
    writeSession(db, data)
    setSetting(db, 'logDraft', null)
  })
}

/** Adds past sessions, all or none. Days that are already logged stay as they are. Returns how many were added. */
export function importSessions(db: DatabaseSync, sessions: Session[], aliases: Record<string, string>): number {
  let added = 0
  transaction(db, () => {
    const logged = db.prepare('SELECT 1 FROM session WHERE date = ?')
    for (const session of sessions) {
      if (logged.get(session.date)) continue
      writeSession(db, { session, pains: [], aliases: {} })
      added++
    }
    learnNames(db, aliases)
  })
  return added
}

function learnNames(db: DatabaseSync, aliases: Record<string, string>): void {
  const learn = db.prepare('INSERT INTO exercise_alias VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET exercise_id = excluded.exercise_id')
  for (const [name, id] of Object.entries(aliases)) learn.run(name, id)
}

function writeSession(db: DatabaseSync, { session, pains, aliases }: SaveSession): void {
  db.prepare('DELETE FROM session WHERE date = ?').run(session.date)
  db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?)').run(session.date, session.status, session.blockId, session.day, Number(session.light))
  const addExercise = db.prepare('INSERT INTO exercise_log VALUES (?, ?, ?, ?)')
  const addSet = db.prepare('INSERT INTO set_log VALUES (?, ?, ?, ?, ?)')
  session.entries.forEach((e, i) => {
    addExercise.run(session.date, i, e.exerciseId, e.effort)
    e.sets.forEach((s, n) => addSet.run(session.date, i, n, s.weightKg, s.reps))
  })
  const addPain = db.prepare('INSERT INTO pain_report VALUES (?, ?, ?, ?, ?)')
  for (const p of pains) addPain.run(session.date, p.area, p.side, p.severity, p.exerciseId)
  learnNames(db, aliases)
}

export const deleteSession = (db: DatabaseSync, date: string) => void db.prepare('DELETE FROM session WHERE date = ?').run(date)

export const addExercise = (db: DatabaseSync, e: CustomExercise) =>
  void db.prepare('INSERT INTO custom_exercise VALUES (?, ?, ?, ?)').run(e.id, e.name, e.muscle, e.kind)

export function getFood(db: DatabaseSync): FoodData {
  const all = (sql: string) => db.prepare(sql).all() as Record<string, unknown>[]
  const prefs = getSetting(db, 'food')
  return {
    days: all('SELECT * FROM daily_log ORDER BY date').map((r) => daySchema.parse({ date: r.date, weightKg: r.weight_kg, sleepH: r.sleep_h, ateAll: r.ate_all === 1 })),
    // The rules look back 4 weeks at most, the monthly report 12 months.
    logs: all("SELECT id, date, name, meal_id AS mealId, kcal, protein, cost FROM meal_log WHERE date >= (SELECT date(max(date), '-400 days') FROM meal_log) ORDER BY date, rowid").map((r) => mealLogSchema.parse(r)),
    foods: Object.fromEntries(all('SELECT * FROM food').map((r) => [String(r.id), foodChangeSchema.parse(JSON.parse(String(r.data)))])),
    meals: all('SELECT * FROM meal ORDER BY rowid').map((r) => mealSchema.parse(JSON.parse(String(r.data)))),
    targets: all('SELECT date, kcal, reason FROM nutrition_target ORDER BY date, id').map((r) => targetSchema.parse(r)),
    prefs: prefs === null ? DEFAULT_PREFS : foodPrefsSchema.parse(prefs)
  }
}

export const saveDay = (db: DatabaseSync, d: Day) =>
  void db.prepare('INSERT INTO daily_log VALUES (?, ?, ?, ?) ON CONFLICT (date) DO UPDATE SET weight_kg = excluded.weight_kg, sleep_h = excluded.sleep_h, ate_all = excluded.ate_all')
    .run(d.date, d.weightKg, d.sleepH, Number(d.ateAll))

const changeOf = (db: DatabaseSync, id: string): FoodChange => {
  const row = db.prepare('SELECT data FROM food WHERE id = ?').get(id)
  return row ? foodChangeSchema.parse(JSON.parse(String(row.data))) : {}
}
/** Adds to what is already stored for this food. */
export const saveFood = (db: DatabaseSync, id: string, change: FoodChange) =>
  void db.prepare('INSERT INTO food VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(id, JSON.stringify({ ...changeOf(db, id), ...change }))

export const deleteFood = (db: DatabaseSync, id: string) => void db.prepare('DELETE FROM food WHERE id = ?').run(id)

/** Adds bought or cooked amounts to the pantry (negative to use them up). Returns what really changed, since it can't go below zero. */
export function changePantry(db: DatabaseSync, items: MealItem[], sign: 1 | -1): MealItem[] {
  return items.flatMap(({ foodId, grams }) => {
    const have = changeOf(db, foodId).pantryG ?? 0
    const now = Math.max(0, have + sign * grams)
    if (now === have) return []
    saveFood(db, foodId, { pantryG: now })
    return [{ foodId, grams: Math.abs(now - have) }]
  })
}

/** Logs a meal and takes its ingredients out of the pantry. */
export function logMeal(db: DatabaseSync, log: MealLog, items: MealItem[]): void {
  transaction(db, () => {
    const used = changePantry(db, items, -1)
    db.prepare('INSERT INTO meal_log VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(log.id, log.date, log.name, log.mealId, log.kcal, log.protein, log.cost, JSON.stringify(used))
  })
}

/** Removes a logged meal and puts back what it took from the pantry. */
export function removeMealLog(db: DatabaseSync, id: string): void {
  transaction(db, () => {
    const row = db.prepare('SELECT from_pantry FROM meal_log WHERE id = ?').get(id)
    if (!row) return
    changePantry(db, JSON.parse(String(row.from_pantry)) as MealItem[], 1)
    db.prepare('DELETE FROM meal_log WHERE id = ?').run(id)
  })
}

export const saveMeal = (db: DatabaseSync, meal: Meal) =>
  void db.prepare('INSERT INTO meal VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(meal.id, JSON.stringify(meal))
export const deleteMeal = (db: DatabaseSync, id: string) => void db.prepare('DELETE FROM meal WHERE id = ?').run(id)
export const addTarget = (db: DatabaseSync, t: CalorieTarget) => void db.prepare('INSERT INTO nutrition_target (date, kcal, reason) VALUES (?, ?, ?)').run(t.date, t.kcal, t.reason)
export const saveFoodPrefs = (db: DatabaseSync, prefs: FoodPrefs) => setSetting(db, 'food', prefs)

const rows = (db: DatabaseSync, sql: string) => db.prepare(sql).all() as Record<string, unknown>[]

export const getCheckins = (db: DatabaseSync): Checkin[] => rows(db, 'SELECT data FROM checkin ORDER BY week').map((r) => checkinSchema.parse(JSON.parse(String(r.data))))
export const saveCheckin = (db: DatabaseSync, c: Checkin) =>
  void db.prepare('INSERT INTO checkin VALUES (?, ?) ON CONFLICT (week) DO UPDATE SET data = excluded.data').run(c.week, JSON.stringify(c))

export const getPhotos = (db: DatabaseSync): Photo[] => rows(db, 'SELECT * FROM photo ORDER BY date, rowid').map((r) => photoSchema.parse({ ...r, align: JSON.parse(String(r.align)) }))
export const addPhoto = (db: DatabaseSync, p: Photo) => void db.prepare('INSERT INTO photo VALUES (?, ?, ?, ?)').run(p.id, p.date, p.pose, JSON.stringify(p.align))
export const alignPhoto = (db: DatabaseSync, id: string, align: Align) => void db.prepare('UPDATE photo SET align = ? WHERE id = ?').run(JSON.stringify(alignSchema.parse(align)), id)
export function deletePhoto(db: DatabaseSync, id: string): void {
  transaction(db, () => markDeleted(db, [id]))
}

export const getScans = (db: DatabaseSync): Scan[] => rows(db, 'SELECT data FROM scan ORDER BY date, rowid').map((r) => scanSchema.parse(JSON.parse(String(r.data))))
export const saveScan = (db: DatabaseSync, s: Scan) =>
  void db.prepare('INSERT INTO scan VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET date = excluded.date, data = excluded.data').run(s.id, s.date, JSON.stringify(scanSchema.parse(s)))
export const deleteScan = (db: DatabaseSync, id: string) => transaction(db, () => markDeleted(db, [id]))
/** Where scans are measured. null = not found yet. */
export const getPlaces = (db: DatabaseSync): Places | null => placesSchema.nullable().parse(getSetting(db, 'scanPlaces'))
export const getTape = (db: DatabaseSync): Tape[] => rows(db, 'SELECT data FROM tape ORDER BY date').map((r) => tapeSchema.parse(JSON.parse(String(r.data))))
export const saveTape = (db: DatabaseSync, t: Tape) =>
  void db.prepare('INSERT INTO tape VALUES (?, ?) ON CONFLICT (date) DO UPDATE SET data = excluded.data').run(t.date, JSON.stringify(t))
export const deleteTape = (db: DatabaseSync, date: string) => void db.prepare('DELETE FROM tape WHERE date = ?').run(date)
export const getSeenScans = (db: DatabaseSync) => new Set(rows(db, 'SELECT key FROM seen_scan').map((r) => String(r.key)))
export const markSeen = (db: DatabaseSync, key: string) => void db.prepare('INSERT OR IGNORE INTO seen_scan VALUES (?)').run(key)

export const getDeletedMedia = (db: DatabaseSync): string[] => rows(db, 'SELECT id FROM deleted_media').map((r) => String(r.id))
/** Also drops photos and scans with these ids: an old backup can still list ones that were deleted since. */
export function markDeleted(db: DatabaseSync, ids: string[]): void {
  for (const id of ids) {
    db.prepare('INSERT OR IGNORE INTO deleted_media VALUES (?)').run(id)
    db.prepare('DELETE FROM photo WHERE id = ?').run(id)
    db.prepare('DELETE FROM scan WHERE id = ?').run(id)
  }
}

const remindedSchema = z.object({ session: z.string(), checkin: z.string(), scan: z.string() }).partial().catch({})
export const getReminded = (db: DatabaseSync) => remindedSchema.parse(getSetting(db, 'reminded') ?? {})
