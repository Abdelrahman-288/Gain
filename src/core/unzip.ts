/** Reads files out of a ZIP (also what .xlsx is), without a library. */
const MAX_BYTES = 200_000_000

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length
    // A tiny file can be made to unpack into something that fills the memory.
    if (size > MAX_BYTES) throw new Error('This file is too big to read.')
    parts.push(r.value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export function openZip(bytes: Uint8Array<ArrayBuffer>): { names: string[]; read: (name: string) => Promise<Uint8Array | null> } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const bad = () => new Error('This file is damaged or is not a ZIP file.')
  // The index is at the end, before a comment of at most 65535 bytes.
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw bad()
  const files = new Map<string, { method: number; size: number; at: number; locked: boolean }>()
  try {
    let at = view.getUint32(end + 16, true)
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw bad()
      const nameLength = view.getUint16(at + 28, true)
      files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
        locked: (view.getUint16(at + 8, true) & 1) === 1, method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true)
      })
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
  } catch (e) {
    if (e instanceof RangeError) throw bad()
    throw e
  }
  return {
    names: [...files.keys()],
    read: async (name) => {
      const f = files.get(name)
      if (!f) return null
      if (f.locked) throw new Error('This file has a password. Save it without one first.')
      if (f.at + 30 > bytes.length || view.getUint32(f.at, true) !== 0x04034b50) throw bad()
      const start = f.at + 30 + view.getUint16(f.at + 26, true) + view.getUint16(f.at + 28, true)
      const data = bytes.subarray(start, start + f.size)
      if (f.method === 0) return data
      if (f.method !== 8) throw bad()
      return inflate(data).catch((e) => {
        throw e instanceof TypeError ? bad() : e
      })
    }
  }
}
