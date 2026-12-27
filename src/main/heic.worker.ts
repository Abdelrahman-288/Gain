import { parentPort } from 'node:worker_threads'
import decode from 'heic-decode'

// In its own thread, because a 12 MP photo takes a second or two.
parentPort!.on('message', async (buffer: Uint8Array) => {
  try {
    const { width, height, data } = await decode({ buffer })
    // Windows bitmaps are BGRA.
    for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2]!, data[i]!]
    parentPort!.postMessage({ width, height, data })
  } catch (e) {
    parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
})
