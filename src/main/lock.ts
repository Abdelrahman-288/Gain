import { randomBytes, randomInt, scrypt } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { LockState } from '../shared/api'
import { convertMedia, decrypt, encrypt, listMedia, lockName, locksIn, writeSafely, type Key } from './media'

/**
 * One random key encrypts the files. The lock file holds that key twice: encrypted with the password, and with the recovery code.
 * So a new password doesn't mean encrypting every file again. The open key only lives in memory.
 */
const lockSchema = z.object({ made: z.string(), password: z.string(), code: z.string() })
type Way = 'password' | 'code'
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const derive = (secret: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) => scrypt(secret, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }, (e, key) => (e ? fail(e) : done(key))))
/** Codes are typed from paper, so spaces, dashes and look-alike letters don't matter. */
const tidy = (secret: string, way: Way) => (way === 'code' ? secret.toUpperCase().replace(/[^0-9A-Z]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1') : secret.normalize('NFC'))

async function wrap(key: Key, secret: string, way: Way): Promise<string> {
  const salt = randomBytes(16)
  return Buffer.concat([salt, encrypt(key.secret, await derive(tidy(secret, way), salt), key.id)]).toString('base64')
}

export class Lock {
  key: Key | null = null
  constructor(private dir: string) {}

  private id = () => locksIn(this.dir)[0]
  state = (): LockState => (this.key ? 'open' : this.id() ? 'locked' : 'off')

  /** The key for new files: null without a password. Fails while locked, so nothing is ever saved unencrypted by accident. */
  forWriting(): Key | null {
    if (this.state() === 'locked') throw new Error('Your photos and scans are locked. Unlock them first.')
    return this.key
  }

  private async open(secret: string, ways: Way[]): Promise<Key> {
    const id = this.id()
    if (!id) throw new Error('There is no password set.')
    const lock = lockSchema.parse(JSON.parse(readFileSync(join(this.dir, lockName(id)), 'utf8')))
    for (const way of ways) {
      const data = Buffer.from(lock[way], 'base64')
      const found = decrypt(data.subarray(16), await derive(tidy(secret, way), data.subarray(0, 16)), id)
      if (found) return { id, secret: found }
    }
    throw new Error(ways.length > 1 ? "That password or recovery code isn't right." : "That password isn't right.")
  }

  /** Returns the recovery code. It can't be shown again. */
  async turnOn(password: string): Promise<string> {
    if (this.state() !== 'off') throw new Error('There is already a password.')
    const key = { id: randomBytes(4).toString('hex'), secret: randomBytes(32) }
    const code = Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-')
    const [byPassword, byCode] = await Promise.all([wrap(key, password, 'password'), wrap(key, code, 'code')])
    const lock = { made: new Date().toISOString(), password: byPassword, code: byCode }
    mkdirSync(this.dir, { recursive: true })
    writeSafely(join(this.dir, lockName(key.id)), JSON.stringify(lock))
    this.key = key
    try {
      await convertMedia(this.dir, null, key)
    } catch (e) {
      // Nobody has seen the recovery code yet, so go back to how it was.
      await this.decryptAll(key)
      throw e
    }
    return code
  }

  async unlock(password: string): Promise<void> {
    const key = await this.open(password, ['password'])
    this.key = key
    // Files that were restored from an older backup, or left over from a crash.
    await convertMedia(this.dir, key, key)
  }

  /** After a restore: encrypts what came from a backup without a password. */
  async finish(): Promise<void> {
    if (this.key) await convertMedia(this.dir, this.key, this.key)
  }

  async newPassword(secret: string, password: string): Promise<void> {
    const key = await this.open(secret, ['password', 'code'])
    const path = join(this.dir, lockName(key.id))
    const lock = lockSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    writeSafely(path, JSON.stringify({ ...lock, password: await wrap(key, password, 'password') }))
    this.key = key
  }

  async turnOff(password: string): Promise<void> {
    await this.decryptAll(await this.open(password, ['password']))
  }

  /** The lock file goes last: until then every encrypted file can still be opened. */
  private async decryptAll(key: Key): Promise<void> {
    // Again if a photo was added in the meantime.
    while (listMedia(this.dir).some((f) => f.key === key.id)) await convertMedia(this.dir, key, null)
    if (existsSync(join(this.dir, lockName(key.id)))) rmSync(join(this.dir, lockName(key.id)))
    this.key = null
  }
}
