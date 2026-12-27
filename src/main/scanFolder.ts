import { constants } from 'node:fs'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { toDate } from '../core/dates'
import { openZip } from '../core/unzip'
import { SCAN_FILE, scanInZip } from '../scan/read'
import type { FoundScan } from '../shared/scan'

export const scanKey = (name: string, s: { size: number; mtimeMs: number }) => `${name}|${s.size}|${Math.round(s.mtimeMs)}`
export type Watched = FoundScan & { /** Tells this version of the file apart from later ones with the same name. */ key: string }
let last = { folder: '', at: 0, keys: new Set<string>() }
/** ZIPs without a scan inside. */
const boring = new Set<string>()
/** Files that were complete before. */
const settled = new Set<string>()

/**
 * New scan files in the folder. A file counts as complete when it hasn't changed since a check at least 5 seconds ago and nothing else is writing to it.
 * shortcut: folders inside the chosen folder are not searched, add when a scanning app turns out to need it.
 */
export async function findScans(folder: string, seen: Set<string>, now = Date.now(), wait = 5000): Promise<{ ready: Watched[]; waiting: number }> {
  const files: Watched[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !SCAN_FILE.test(entry.name)) continue
    const path = join(folder, entry.name)
    try {
      const s = await stat(path)
      const key = scanKey(entry.name, s)
      if (!s.size || seen.has(key) || boring.has(key)) continue
      // Nothing on disk yet: OneDrive and iCloud download it when it is opened, so don't open it just to look inside.
      const inCloud = s.size > 4096 && s.blocks === 0
      if (/\.zip$/i.test(entry.name) && !inCloud && last.keys.has(key) && !(await zipHasScan(path))) {
        boring.add(key)
        continue
      }
      files.push({ path, name: entry.name, date: toDate(s.mtime), sizeMb: Math.round(s.size / 1e5) / 10, key })
    } catch {
      // Being moved or written right now. The next check looks again.
    }
  }
  const same = last.folder === folder
  const ready: Watched[] = []
  for (const f of files) if (same && last.keys.has(f.key) && (now - last.at >= wait || settled.has(f.key)) && (await canOpen(f.path))) ready.push(f)
  ready.forEach((f) => settled.add(f.key))
  const keys = new Set(files.map((f) => f.key))
  // Checking more often must not restart the 5 seconds.
  if (!same || now - last.at >= wait || [...keys].some((k) => !last.keys.has(k))) last = { folder, at: now, keys }
  return { ready, waiting: files.length - ready.length }
}

async function zipHasScan(path: string): Promise<boolean> {
  try {
    return scanInZip(openZip(new Uint8Array(await readFile(path))).names) !== null
  } catch {
    return false
  }
}
async function canOpen(path: string): Promise<boolean> {
  try {
    await (await open(path, constants.O_RDWR)).close()
    return true
  } catch (e) {
    // Read-only files are fine, busy ones aren't.
    return (e as NodeJS.ErrnoException).code === 'EPERM' || (e as NodeJS.ErrnoException).code === 'EACCES'
  }
}
