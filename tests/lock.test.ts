import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Lock } from '../src/main/lock'
import { backUpMedia, listMedia, readMedia, removeMedia, restoreMedia, writeMedia } from '../src/main/media'

let dir: string
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'gain-lock-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5, 6, 7, 8, 9])
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const names = (folder: string) => readdirSync(folder).sort()

describe('password', { timeout: 30_000 }, () => {
  const secretFolder = () => join(dir, 'media')
  const usb = () => join(dir, 'usb')
  const readable = (folder: string) => readdirSync(folder).some((f) => readFileSync(join(folder, f)).includes(Buffer.from(jpeg)))

  test('encrypts the files, opens with the password or the code, and turns off again', async () => {
    const folder = secretFolder()
    writeMedia(folder, id(1), 'jpg', jpeg, null)
    writeMedia(folder, id(2), 'scan', jpeg, null)
    writeFileSync(join(folder, `${id(3)}.jpg.partial`), jpeg)
    let lock = new Lock(folder)
    expect(lock.state()).toBe('off')
    const code = await lock.turnOn('correct horse')
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(readable(folder)).toBe(false)
    expect(names(folder)).toHaveLength(3)
    writeMedia(folder, id(4), 'jpg', jpeg, lock.forWriting())
    expect(readable(folder)).toBe(false)

    // As after a restart.
    lock = new Lock(folder)
    expect(lock.state()).toBe('locked')
    expect(readMedia(folder, id(1), 'jpg', lock.key)).toBeNull()
    expect(() => lock.forWriting()).toThrow('locked')
    await expect(lock.unlock('wrong horse')).rejects.toThrow("isn't right")
    expect(lock.state()).toBe('locked')
    await expect(lock.newPassword('AAAA-AAAA-AAAA-AAAA-AAAA', 'new password')).rejects.toThrow("isn't right")
    await lock.newPassword(` ${code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o')}`, 'new password')
    expect([...readMedia(folder, id(1), 'jpg', lock.key)!]).toEqual([...jpeg])

    lock = new Lock(folder)
    await expect(lock.unlock('correct horse')).rejects.toThrow("isn't right")
    await lock.unlock('new password')
    // Swapping two encrypted files around doesn't work.
    const [a] = listMedia(folder)
    writeFileSync(join(folder, a!.file.replace(a!.id, id(8))), readFileSync(join(folder, a!.file)))
    expect(readMedia(folder, id(8), a!.kind, lock.key)).toBeNull()
    removeMedia(folder, [id(8)])

    await expect(lock.turnOff('correct horse')).rejects.toThrow("isn't right")
    await lock.turnOff('new password')
    expect(names(folder)).toEqual([`${id(1)}.jpg`, `${id(2)}.scan`, `${id(4)}.jpg`])
    expect([lock.state(), [...readMedia(folder, id(4), 'jpg', null)!]]).toEqual(['off', [...jpeg]])
  })

  test('a stop half-way is finished at the next unlock', async () => {
    const folder = secretFolder()
    const lock = new Lock(folder)
    await lock.turnOn('correct horse')
    // The state after a crash while turning on, or off: the lock is there and some files are not encrypted.
    writeMedia(folder, id(1), 'jpg', jpeg, null)
    writeMedia(folder, id(2), 'jpg', jpeg, lock.key)
    const again = new Lock(folder)
    expect(again.state()).toBe('locked')
    await again.unlock('correct horse')
    expect(readable(folder)).toBe(false)
    expect([1, 2].map((n) => readMedia(folder, id(n), 'jpg', again.key)?.length)).toEqual([jpeg.length, jpeg.length])
  })

  test('backups: readable copies are replaced, and an old key stays until its files are gone', async () => {
    const [folder, ids] = [secretFolder(), [id(1), id(2)]]
    writeMedia(folder, id(1), 'jpg', jpeg, null)
    backUpMedia(folder, usb(), ids, true)
    expect(readable(usb())).toBe(true)
    const lock = new Lock(folder)
    await lock.turnOn('correct horse')
    writeMedia(folder, id(2), 'jpg', jpeg, lock.key)
    // Also when new photos are not backed up.
    backUpMedia(folder, usb(), ids, false)
    expect(readable(usb())).toBe(false)
    expect(names(usb())).toEqual([`${id(1)}.jpg.${lock.key!.id}`, `lock-${lock.key!.id}.json`].sort())

    // A new laptop gets the files and needs the password.
    const fresh = join(dir, 'new')
    expect(restoreMedia(usb(), fresh, ids)).toBe(0)
    const other = new Lock(fresh)
    expect(other.state()).toBe('locked')
    await other.unlock('correct horse')
    expect([...readMedia(fresh, id(1), 'jpg', other.key)!]).toEqual([...jpeg])

    // Off and on again gives a new key. A laptop with that key can't open the old copies, and says so.
    const oldKey = lock.key!.id
    await lock.turnOff('correct horse')
    await lock.turnOn('another one')
    removeMedia(folder, [id(1)])
    expect(restoreMedia(usb(), folder, ids)).toBe(1)
    backUpMedia(folder, usb(), ids, true)
    expect(names(usb())).toContain(`lock-${oldKey}.json`)
    writeMedia(folder, id(1), 'jpg', jpeg, lock.key)
    backUpMedia(folder, usb(), ids, true)
    expect(names(usb())).toEqual([...ids.map((i) => `${i}.jpg.${lock.key!.id}`), `lock-${lock.key!.id}.json`].sort())

    await lock.turnOff('another one')
    backUpMedia(folder, usb(), ids, true)
    expect(names(usb())).toEqual(ids.map((i) => `${i}.jpg`))
  })

  test('restoring readable copies onto a locked laptop encrypts them', async () => {
    const folder = secretFolder()
    writeMedia(usb(), id(1), 'jpg', jpeg, null)
    const lock = new Lock(folder)
    await lock.turnOn('correct horse')
    expect(restoreMedia(usb(), folder, [id(1)])).toBe(0)
    await lock.finish()
    expect(readable(folder)).toBe(false)
  })
})
