import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Photos and scans are files named by their random id, and by the id of the key if they are encrypted.
 * What is inside a name never changes, so having the name means having the copy.
 */
export const MEDIA = 'media'
/** scan = the original file, mesh = cleaned with every detail, view = simplified for the screen. */
export type Kind = 'jpg' | 'scan' | 'mesh' | 'view'
export type Key = { id: string; secret: Buffer }
type File = { file: string; id: string; kind: Kind; key: string | undefined }

const FILE = /^([0-9a-f-]{36})\.(jpg|scan|mesh|view)(?:\.([0-9a-f]{8}))?$/
export const listMedia = (dir: string): File[] =>
  (existsSync(dir) ? readdirSync(dir) : []).flatMap((file) => {
    const m = FILE.exec(file)
    return m ? [{ file, id: m[1]!, kind: m[2] as Kind, key: m[3] }] : []
  })

/** The final name only appears once the file is complete. */
export function writeSafely(target: string, bytes: Uint8Array | string): void {
  writeFileSync(`${target}.partial`, bytes, { flush: true })
  renameSync(`${target}.partial`, target)
}

export function encrypt(bytes: Uint8Array, secret: Buffer, label: string): Buffer {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret, iv).setAAD(Buffer.from(label))
  const body = [cipher.update(bytes), cipher.final()]
  return Buffer.concat([iv, cipher.getAuthTag(), ...body])
}
/** null = wrong key, or the data was damaged. */
export function decrypt(data: Uint8Array, secret: Buffer, label: string): Buffer | null {
  try {
    const cipher = createDecipheriv('aes-256-gcm', secret, data.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(label)).setAuthTag(data.subarray(12, 28))
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()])
  } catch {
    return null
  }
}

export function writeMedia(dir: string, id: string, kind: Kind, bytes: Uint8Array, key: Key | null): void {
  if (kind === 'jpg' && (bytes[0] !== 0xff || bytes[1] !== 0xd8)) throw new Error("This photo couldn't be read.")
  mkdirSync(dir, { recursive: true })
  const name = `${id}.${kind}`
  if (key) writeSafely(join(dir, `${name}.${key.id}`), encrypt(bytes, key.secret, name))
  else writeSafely(join(dir, name), bytes)
}

/** null = the file is gone, damaged, or encrypted with another key. */
export function readMedia(dir: string, id: string, kind: Kind, key: Key | null): Uint8Array | null {
  const path = join(dir, `${id}.${kind}`)
  if (key && existsSync(`${path}.${key.id}`)) return decrypt(readFileSync(`${path}.${key.id}`), key.secret, `${id}.${kind}`)
  return existsSync(path) ? readFileSync(path) : null
}

export function removeMedia(dir: string, ids: string[]): void {
  const gone = new Set(ids)
  for (const f of listMedia(dir)) if (gone.has(f.id)) rmSync(join(dir, f.file), { force: true })
}

/** Encrypts every file with `to`, or decrypts them if it is null. Each file is replaced only once its new form is complete. */
export async function convertMedia(dir: string, from: Key | null, to: Key | null): Promise<void> {
  // A crash can leave half-written files, which must not stay readable next to encrypted ones.
  for (const f of existsSync(dir) ? readdirSync(dir) : []) if (f.endsWith('.partial')) rmSync(join(dir, f), { force: true })
  for (const f of listMedia(dir)) {
    if (f.key === to?.id) continue
    const bytes = f.key && f.key !== from?.id ? null : readMedia(dir, f.id, f.kind, f.key ? from : null)
    if (!bytes) throw new Error('One of your photo or scan files is damaged. Delete the one that no longer shows, then try again.')
    writeMedia(dir, f.id, f.kind, bytes, to)
    rmSync(join(dir, f.file))
    // Lets the window stay responsive between files.
    await new Promise(setImmediate)
  }
}

function copy(from: string, to: string, name: string): void {
  mkdirSync(to, { recursive: true })
  copyFileSync(join(from, name), join(to, `${name}.partial`))
  renameSync(join(to, `${name}.partial`), join(to, name))
}

const LOCK = /^lock-([0-9a-f]{8})\.json$/
/** Ids of the locks in a folder, newest first. */
export const locksIn = (dir: string): string[] =>
  (existsSync(dir) ? readdirSync(dir) : [])
    .flatMap((f) => LOCK.exec(f)?.[1] ?? [])
    .map((id) => ({ id, made: (JSON.parse(readFileSync(join(dir, lockName(id)), 'utf8')) as { made: string }).made }))
    .sort((a, b) => b.made.localeCompare(a.made))
    .map((l) => l.id)
export const lockName = (id: string) => `lock-${id}.json`

/**
 * Brings the backup folder up to date. Copies in another form (not encrypted, or with an old key) are replaced.
 * With `all` false, nothing new is added, only copies that are already there.
 */
export function backUpMedia(from: string, to: string, ids: string[], all: boolean): void {
  const wanted = new Set(ids)
  const there = Map.groupBy(listMedia(to), (f) => `${f.id}.${f.kind}`)
  const files = listMedia(from).filter((f) => wanted.has(f.id) && (all || there.has(`${f.id}.${f.kind}`)))
  // The lock goes first: encrypted files without it could never be opened.
  if (files.some((f) => f.key)) for (const id of locksIn(from)) copy(from, to, lockName(id))
  for (const f of files) {
    const old = there.get(`${f.id}.${f.kind}`) ?? []
    if (!old.some((o) => o.file === f.file)) copy(from, to, f.file)
    for (const o of old) if (o.file !== f.file) rmSync(join(to, o.file), { force: true })
  }
  const used = new Set(listMedia(to).map((f) => f.key))
  for (const id of locksIn(to)) if (!used.has(id)) rmSync(join(to, lockName(id)))
}

/** Brings back files this laptop doesn't have. Returns how many can't be opened with this laptop's password. */
export function restoreMedia(from: string, to: string, ids: string[]): number {
  const have = new Set(listMedia(to).map((f) => `${f.id}.${f.kind}`))
  const wanted = new Set(ids)
  const files = listMedia(from).filter((f) => wanted.has(f.id) && !have.has(`${f.id}.${f.kind}`))
  let lock = locksIn(to)[0]
  if (!lock) {
    lock = locksIn(from).find((id) => files.some((f) => f.key === id))
    if (lock) copy(from, to, lockName(lock))
  }
  const [open, other] = [files.filter((f) => !f.key || f.key === lock), files.filter((f) => f.key && f.key !== lock)]
  for (const f of open) copy(from, to, f.file)
  return new Set(other.map((f) => f.id)).size
}
