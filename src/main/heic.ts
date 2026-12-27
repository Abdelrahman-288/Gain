import { nativeImage } from 'electron'
import createWorker from './heic.worker?nodeWorker'

/** Turns an iPhone HEIC photo into a JPEG. */
export function heicToJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = createWorker({})
    const fail = () => reject(new Error("This HEIC photo couldn't be read. On the iPhone, choose Settings, Camera, Formats, Most Compatible, or send it as JPEG."))
    worker.once('error', fail)
    worker.once('message', (m: { width: number; height: number; data: Uint8Array } | { error: string }) => {
      void worker.terminate()
      if ('error' in m) return fail()
      const image = nativeImage.createFromBitmap(Buffer.from(m.data.buffer, m.data.byteOffset, m.data.byteLength), { width: m.width, height: m.height })
      resolve(image.toJPEG(92))
    })
    worker.postMessage(bytes)
  })
}
