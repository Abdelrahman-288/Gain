import { DatabaseSync } from 'node:sqlite'

/** Marks a file as a Gain database ("GAIN" in ASCII). */
const APP_ID = 0x4741494e

/** Append only. Never edit a migration that has shipped. */
export const MIGRATIONS = [
  `CREATE TABLE profile (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     data TEXT NOT NULL,
     updated_at TEXT NOT NULL
   ) STRICT;
   CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;`,
  `CREATE TABLE block (id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, data TEXT NOT NULL) STRICT;
   CREATE TABLE session (
     date TEXT PRIMARY KEY,
     status TEXT NOT NULL CHECK (status IN ('trained', 'rest', 'skipped')),
     block_id TEXT REFERENCES block (id),
     day INTEGER,
     light INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE exercise_log (
     date TEXT NOT NULL REFERENCES session (date) ON DELETE CASCADE,
     position INTEGER NOT NULL,
     exercise_id TEXT NOT NULL,
     effort TEXT,
     PRIMARY KEY (date, position)
   ) STRICT;
   CREATE TABLE set_log (
     date TEXT NOT NULL,
     position INTEGER NOT NULL,
     set_no INTEGER NOT NULL,
     weight_kg REAL NOT NULL,
     reps INTEGER NOT NULL,
     PRIMARY KEY (date, position, set_no),
     FOREIGN KEY (date, position) REFERENCES exercise_log (date, position) ON DELETE CASCADE
   ) STRICT;
   CREATE TABLE pain_report (
     date TEXT NOT NULL REFERENCES session (date) ON DELETE CASCADE,
     area TEXT NOT NULL,
     side TEXT NOT NULL,
     severity INTEGER NOT NULL,
     exercise_id TEXT,
     PRIMARY KEY (date, area, side)
   ) STRICT;
   CREATE TABLE custom_exercise (id TEXT PRIMARY KEY, name TEXT NOT NULL, muscle TEXT NOT NULL, kind TEXT NOT NULL) STRICT;
   CREATE TABLE exercise_alias (name TEXT PRIMARY KEY, exercise_id TEXT NOT NULL) STRICT;
   CREATE TABLE plan_change (id INTEGER PRIMARY KEY, date TEXT NOT NULL, what TEXT NOT NULL, why TEXT NOT NULL) STRICT;`,
  `CREATE TABLE daily_log (date TEXT PRIMARY KEY, weight_kg REAL, sleep_h REAL, ate_all INTEGER NOT NULL) STRICT;
   CREATE TABLE meal_log (
     id TEXT PRIMARY KEY,
     date TEXT NOT NULL,
     name TEXT NOT NULL,
     meal_id TEXT,
     kcal REAL NOT NULL,
     protein REAL NOT NULL,
     cost REAL,
     from_pantry TEXT NOT NULL
   ) STRICT;
   CREATE INDEX meal_log_date ON meal_log (date);
   CREATE TABLE food (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;
   CREATE TABLE meal (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;
   CREATE TABLE nutrition_target (id INTEGER PRIMARY KEY, date TEXT NOT NULL, kcal INTEGER NOT NULL, reason TEXT NOT NULL) STRICT;`,
  `CREATE TABLE checkin (week TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;
   CREATE TABLE photo (id TEXT PRIMARY KEY, date TEXT NOT NULL, pose TEXT NOT NULL, align TEXT NOT NULL) STRICT;
   -- Kept so copies on an unplugged backup drive can be deleted later.
   CREATE TABLE deleted_media (id TEXT PRIMARY KEY) STRICT;`,
  `CREATE TABLE scan (id TEXT PRIMARY KEY, date TEXT NOT NULL, data TEXT NOT NULL) STRICT;
   -- Files in the scan folder that were imported or skipped, so they aren't offered again.
   CREATE TABLE seen_scan (key TEXT PRIMARY KEY) STRICT;`,
  `CREATE TABLE tape (date TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;`
]

export class NewerDbError extends Error {}
export class DamagedDbError extends Error {}

const pragma = (db: DatabaseSync, name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get() ?? {})[0]
const versionOf = (db: DatabaseSync) => Number(pragma(db, 'user_version'))

function assertSound(db: DatabaseSync, supported: number) {
  if (pragma(db, 'application_id') !== APP_ID) throw new DamagedDbError('This is not a Gain data file.')
  if (versionOf(db) > supported) {
    throw new NewerDbError('This data was made by a newer version of Gain. Install the latest version, then try again.')
  }
  if (pragma(db, 'integrity_check') !== 'ok') throw new DamagedDbError('This data file is damaged.')
}

/** SQLite codes 11 (corrupt) and 26 (not a database). Others, such as "locked", do not mean damage. */
export const isDamage = (e: unknown) =>
  e instanceof DamagedDbError || (e instanceof Error && 'errcode' in e && [11, 26].includes(Number(e.errcode) & 0xff))

/** Throws a readable error unless the file is a healthy Gain database this version can use. */
export function checkDb(path: string, supported = MIGRATIONS.length): void {
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { readOnly: true })
    assertSound(db, supported)
  } catch (e) {
    if (isDamage(e) && !(e instanceof DamagedDbError)) throw new DamagedDbError('This file is damaged or is not a Gain data file.', { cause: e })
    throw e
  } finally {
    db?.close()
  }
}

export function openDb(path: string, opts: { migrations?: string[]; beforeMigrate?: (db: DatabaseSync) => void } = {}): DatabaseSync {
  const migrations = opts.migrations ?? MIGRATIONS
  const db = new DatabaseSync(path)
  try {
    // An empty file counts as new: a crash during the very first start can leave one behind.
    const isNew = versionOf(db) === 0 && !db.prepare('SELECT 1 FROM sqlite_master').get()
    if (!isNew) assertSound(db, migrations.length)
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;')
    const from = versionOf(db)
    if (from < migrations.length) {
      if (!isNew) opts.beforeMigrate?.(db)
      transaction(db, () => {
        for (const sql of migrations.slice(from)) db.exec(sql)
        db.exec(`PRAGMA application_id = ${APP_ID}; PRAGMA user_version = ${migrations.length};`)
      })
    }
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

export function transaction(db: DatabaseSync, work: () => void): void {
  db.exec('BEGIN IMMEDIATE')
  try {
    work()
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
