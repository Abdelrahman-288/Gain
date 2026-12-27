import { randomUUID } from 'node:crypto'
import { nativeImage } from 'electron'
import { addDays } from '../core/dates'
import { NO_ALIGN, POSES, type Photo, type Pose } from '../shared/progress'

const [W, H] = [480, 640]
/** A body part from one point to another, with a thickness at both ends. */
type Part = [x1: number, y1: number, r1: number, x2: number, y2: number, r2: number]

/** A grey figure like a shop dummy. `size` makes the muscles bigger. */
function figure(pose: Pose, size: number): Part[] {
  if (pose === 'side') {
    return [
      [240, 88, 32, 244, 100, 28], [238, 128, 14, 236, 150, 18], [240, 185, 42 * size, 242, 270, 34], [242, 270, 34, 236, 335, 40],
      [236, 345, 40 * size, 244, 460, 25], [244, 465, 27 * size, 238, 575, 13], [238, 590, 13, 262, 596, 9], [238, 180, 24 * size, 236, 270, 17], [236, 275, 18 * size, 244, 360, 11]
    ]
  }
  const half = (s: 1 | -1): Part[] => [
    [240 + s * 30, 185, 38 * size, 240 + s * 26, 265, 34], [240 + s * 26, 270, 34, 240 + s * 24, 335, 38], [240 + s * 66, 172, 25 * size, 240 + s * 92, 265, 16 * size],
    [240 + s * 92, 270, 16 * size, 240 + s * 112, 355, 10], [240 + s * 32, 345, 37 * size, 240 + s * 38, 460, 22], [240 + s * 38, 465, 25 * size, 240 + s * 40, 580, 12], [240 + s * 40, 594, 11, 240 + s * 50, 598, 8]
  ]
  return [[240, 85, 29, 240, 102, 25], [240, 128, 15, 240, 152, 20], ...half(1), ...half(-1)]
}

function draw(pose: Pose, size: number): Uint8Array {
  const parts = figure(pose, size)
  const pixels = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let depth = 0
      for (const [x1, y1, r1, x2, y2, r2] of parts) {
        const [dx, dy] = [x2 - x1, y2 - y1]
        const t = Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        const r = r1 + (r2 - r1) * t
        depth = Math.max(depth, 1 - ((x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2) / (r * r))
      }
      const wall = 52 - Math.round((y / H) * 18)
      const light = depth > 0 ? 95 + Math.round(95 * Math.sqrt(depth)) - (pose === 'back' ? 20 : 0) : wall
      const at = (y * W + x) * 4
      pixels[at] = light - (depth > 0 ? 14 : 4)
      pixels[at + 1] = light - (depth > 0 ? 5 : 0)
      pixels[at + 2] = light
      pixels[at + 3] = 255
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: W, height: H }).toJPEG(88)
}

/** Drawn figures for the sample data, at three dates. */
export const samplePhotos = (today: string): { photo: Photo; jpeg: Uint8Array }[] =>
  [[105, 1], [49, 1.05], [14, 1.1]].flatMap(([ago, size]) => POSES.map((pose) => ({ photo: { id: randomUUID(), date: addDays(today, -ago!), pose, align: NO_ALIGN }, jpeg: draw(pose, size!) })))
