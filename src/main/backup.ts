import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { BackupInfo } from '../shared/api'
import { checkDb } from './db'

const NAME = /^gain-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})\.db$/
const KEEP_DAYS = 14
const KEEP_MONTHS = 12
export const SUBFOLDER = 'Gain backups'

const pad = (n: number) => String(n).padStart(2, '0')
export const stamp = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

/** Writes a checked copy of the open database. The final name only appears once the copy is good. */
export function copyTo(db: DatabaseSync, dir: string, fileName: string): string {
  mkdirSync(dir, { recursive: true })
  const target = join(dir, fileName)
  const partial = `${target}.partial`
  rmSync(partial, { force: true })
  try {
    db.prepare('VACUUM INTO ?').run(partial)
    checkDb(partial)
    renameSync(partial, target)
  } catch (e) {
    rmSync(partial, { force: true })
    throw e
  }
  return target
}

/** Which backups to delete: keeps the newest of each of the last 14 days and 12 months that have one. */
export function prune(names: string[]): string[] {
  const ours = names.filter((n) => NAME.test(n)).sort().reverse()
  const newestPer = (length: number, max: number) => {
    const seen = new Map<string, string>()
    for (const n of ours) {
      const key = n.slice(5, 5 + length)
      if (!seen.has(key) && seen.size < max) seen.set(key, n)
    }
    return seen.values()
  }
  const keep = new Set([...newestPer(10, KEEP_DAYS), ...newestPer(7, KEEP_MONTHS)])
  return ours.filter((n) => !keep.has(n))
}

export function listIn(dir: string, place: BackupInfo['place']): BackupInfo[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((file) => {
    const m = NAME.exec(file)
    return m ? [{ id: join(dir, file), when: `${m[1]}T${m[2]}:${m[3]}:${m[4]}`, place }] : []
  })
}

function backupInto(db: DatabaseSync, dir: string, now: Date) {
  copyTo(db, dir, `gain-${stamp(now)}.db`)
  for (const old of prune(readdirSync(dir))) rmSync(join(dir, old))
}

/** Backs up to the chosen folder, or to the laptop's own folder if that isn't possible. Returns the problem, if any. */
export function runBackup(db: DatabaseSync, chosen: string | null, local: string, now = new Date()): string | null {
  if (chosen) {
    try {
      // The chosen folder itself must exist: creating it could write to the wrong drive.
      if (!existsSync(chosen)) throw new Error('missing')
      backupInto(db, join(chosen, SUBFOLDER), now)
      return null
    } catch (e) {
      backupInto(db, local, now)
      const why = e instanceof Error && e.message === 'missing' ? "can't be found (is the USB drive plugged in?)" : "couldn't be written to"
      return `Your backup folder ${why}, so this backup was saved on this laptop instead.`
    }
  }
  backupInto(db, local, now)
  return null
}

/** Replaces the closed database at dbPath with a backup. The backup is checked first. */
export function restoreFile(source: string, dbPath: string): void {
  const incoming = `${dbPath}.incoming`
  try {
    copyFileSync(source, incoming)
    checkDb(incoming)
    // Leftover journal files belong to the old database and would corrupt the restored one.
    for (const suffix of ['-wal', '-shm']) rmSync(dbPath + suffix, { force: true })
    renameSync(incoming, dbPath)
  } finally {
    rmSync(incoming, { force: true })
  }
}

export const isCloudFolder = (path: string) => /onedrive|icloud|dropbox|google ?drive|my drive/i.test(path)
