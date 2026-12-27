import type { Mesh, Vec } from './mesh'

/** A rounded cone from a to b with a radius at each end. `flat` squeezes it from front to back. */
type Part = { a: Vec; b: Vec; ra: number; rb: number; flat?: number }
export type BodyShape = { heightCm?: number; /** Degrees between the arms and straight down. */ armAngle?: number; /** Extra radius in cm. */ arms?: number; thighs?: number; waist?: number; chest?: number }

/** The parts of a simple standing person in cm: y up, facing +z, the person's left at +x. */
export function bodyParts({ heightCm = 180, armAngle = 38, arms = 0, thighs = 0, waist = 0, chest = 0 }: BodyShape = {}): Part[] {
  const s = heightCm / 180
  const [sin, cos] = [Math.sin((armAngle * Math.PI) / 180), Math.cos((armAngle * Math.PI) / 180)]
  const parts: Part[] = [
    { a: [0, 163, 1], b: [0, 171, 1], ra: 8.5, rb: 9 }, { a: [0, 148, 0], b: [0, 160, 1], ra: 6.5, rb: 6 },
    { a: [0, 118, 0], b: [0, 136, 0], ra: 16 + waist, rb: 18 + chest, flat: 0.72 }, { a: [0, 97, 0], b: [0, 118, 0], ra: 17.5, rb: 15.5 + waist, flat: 0.75 }
  ]
  for (const side of [1, -1]) {
    const at = (d: number): Vec => [side * (18 + d * sin), 143 - d * cos, 0]
    parts.push(
      { a: [side * 9, 143, 0], b: at(0), ra: 7, rb: 6.5 }, { a: at(0), b: at(30), ra: 5.8 + arms, rb: 4.8 + arms }, { a: at(30), b: at(55), ra: 4.7, rb: 3 }, { a: at(55), b: at(70), ra: 3.4, rb: 2.4 },
      { a: [side * 9.5, 92, 0], b: [side * 13, 50, 0], ra: 9.2 + thighs, rb: 6 }, { a: [side * 13, 50, 0], b: [side * 15, 9, -1], ra: 5.8, rb: 3.8 },
      { a: [side * 15, 4, -3], b: [side * 16, 3.4, 13], ra: 4, rb: 3.2 }
    )
  }
  return parts.map((p) => ({ ...p, a: p.a.map((v) => v * s) as Vec, b: p.b.map((v) => v * s) as Vec, ra: p.ra * s, rb: p.rb * s }))
}

function distance({ a, b, ra, rb, flat = 1 }: Part, x: number, y: number, z: number): number {
  const [px, py, pz] = [x - a[0], y - a[1], (z - a[2]) / flat]
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], (b[2] - a[2]) / flat]
  const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)))
  return (Math.hypot(px - t * dx, py - t * dy, pz - t * dz) - (ra + (rb - ra) * t)) * flat
}

/** Turns the parts into one closed surface, with points about `step` cm apart. */
export function buildBody(shape: BodyShape = {}, step = 1.5): Mesh {
  const parts = bodyParts(shape)
  const low: Vec = [Infinity, Infinity, Infinity]
  const high: Vec = [-Infinity, -Infinity, -Infinity]
  for (const p of parts) for (const [end, r] of [[p.a, p.ra], [p.b, p.rb]] as const) for (let k = 0; k < 3; k++) {
    low[k] = Math.min(low[k]!, end[k]! - r - 2 * step)
    high[k] = Math.max(high[k]!, end[k]! + r + 2 * step)
  }
  const n = [0, 1, 2].map((k) => Math.ceil((high[k]! - low[k]!) / step) + 1) as Vec
  const value = new Float32Array(n[0] * n[1] * n[2])
  const id = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k)
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    let d = Infinity
    for (const p of parts) d = Math.min(d, distance(p, low[0] + i * step, low[1] + j * step, low[2] + k * step))
    value[id(i, j, k)] = d
  }
  // Surface nets: one point in every cell the surface goes through, one square across every grid line it crosses.
  const point = new Int32Array(value.length).fill(-1)
  const positions: number[] = []
  const indices: number[] = []
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const sum = [0, 0, 0]
    let crossings = 0
    for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
      if (c & bit) continue
      const [p, q] = [c, c | bit].map((o) => value[id(i + (o & 1), j + ((o >> 1) & 1), k + (o >> 2))]!) as [number, number]
      if (p < 0 === q < 0) continue
      const f = p / (p - q)
      sum[0]! += (c & 1) + (bit === 1 ? f : 0)
      sum[1]! += ((c >> 1) & 1) + (bit === 2 ? f : 0)
      sum[2]! += (c >> 2) + (bit === 4 ? f : 0)
      crossings++
    }
    if (!crossings) continue
    point[id(i, j, k)] = positions.length / 3
    positions.push(low[0] + (i + sum[0]! / crossings) * step, low[1] + (j + sum[1]! / crossings) * step, low[2] + (k + sum[2]! / crossings) * step)
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    const [p, q, r, s] = [point[a]!, point[b]!, point[c]!, point[d]!]
    indices.push(...(flip ? [p, r, q, p, s, r] : [p, q, r, p, r, s]))
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const inside = value[id(i, j, k)]! < 0
    if (inside !== value[id(i + 1, j, k)]! < 0) quad(id(i, j - 1, k - 1), id(i, j, k - 1), id(i, j, k), id(i, j - 1, k), !inside)
    if (inside !== value[id(i, j + 1, k)]! < 0) quad(id(i - 1, j, k - 1), id(i - 1, j, k), id(i, j, k), id(i, j, k - 1), !inside)
    if (inside !== value[id(i, j, k + 1)]! < 0) quad(id(i - 1, j - 1, k), id(i, j - 1, k), id(i, j, k), id(i - 1, j, k), !inside)
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) }
}

/** Puts several meshes in one file, like a scan of a whole room. */
export function merge(...meshes: Mesh[]): Mesh {
  const positions = new Float32Array(meshes.reduce((n, m) => n + m.positions.length, 0))
  const indices = new Uint32Array(meshes.reduce((n, m) => n + m.indices.length, 0))
  let [p, i] = [0, 0]
  for (const m of meshes) {
    positions.set(m.positions, p)
    m.indices.forEach((v, k) => (indices[i + k] = v + p / 3))
    p += m.positions.length
    i += m.indices.length
  }
  return { positions, indices }
}

/** A flat grid through `corner`, spanned by two directions. */
export function sheet(corner: Vec, u: Vec, v: Vec, cells = 40): Mesh {
  const positions: number[] = []
  const indices: number[] = []
  for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) for (let k = 0; k < 3; k++) positions.push(corner[k]! + (u[k]! * i + v[k]! * j) / cells)
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const a = j * (cells + 1) + i
    indices.push(a, a + 1, a + cells + 2, a, a + cells + 2, a + cells + 1)
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) }
}

export function writeObj({ positions: p, indices }: Mesh): Uint8Array<ArrayBuffer> {
  const lines: string[] = []
  for (let i = 0; i < p.length; i += 3) lines.push(`v ${p[i]!.toFixed(4)} ${p[i + 1]!.toFixed(4)} ${p[i + 2]!.toFixed(4)}`)
  for (let i = 0; i < indices.length; i += 3) lines.push(`f ${indices[i]! + 1} ${indices[i + 1]! + 1} ${indices[i + 2]! + 1}`)
  return new TextEncoder().encode(lines.join('\n'))
}
