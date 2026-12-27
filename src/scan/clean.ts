import { UNITS, UPS, type Issue, type ReadAs, type Report, type ScanUnit, type Up } from '../shared/scan'
import { bounds, facing, groups, pick, pieces, sliceLevel, transform, weld, type Mesh, type Segment } from './mesh'

const TO_CM: Record<ScanUnit, number> = { m: 100, cm: 1, mm: 0.1, in: 2.54 }
/** Turns, never mirrors: a mirrored body would swap left and right. */
const TURN: Record<Up, number[]> = {
  y: [1, 0, 0, 0, 1, 0, 0, 0, 1], '-y': [1, 0, 0, 0, -1, 0, 0, 0, -1], z: [1, 0, 0, 0, 0, 1, 0, -1, 0],
  '-z': [1, 0, 0, 0, 0, -1, 0, 1, 0], x: [0, -1, 0, 1, 0, 0, 0, 0, 1], '-x': [0, 1, 0, -1, 0, 0, 0, 0, 1]
}
/** How far the height may be off for something to count as this person. Units differ by much more than this. */
const HEIGHT_MATCH = 0.15
const HEIGHT_WARN = 0.02
const HEIGHT_POOR = 0.1
const HOLES_WARN = 1
const HOLES_POOR = 8

type Found = { body: Mesh; floor: number | null; height: number; off: number }

/** Height of the floor: the lowest level with a large flat area. */
function floorLevel(mesh: Mesh, tall: number): number | null {
  const { min, max } = bounds(mesh)
  const bins = Math.ceil(max[1] - min[1]) + 1
  if (!(bins < 5000)) return null
  const area = new Float64Array(bins)
  const { positions: p, indices } = mesh
  for (let t = 0; t < indices.length / 3; t++) {
    const f = facing(mesh, t)
    if (f.flat < 0.85) continue
    const y = (p[indices[t * 3]! * 3 + 1]! + p[indices[t * 3 + 1]! * 3 + 1]! + p[indices[t * 3 + 2]! * 3 + 1]!) / 3
    area[Math.floor(y - min[1])]! += f.area
  }
  // Bigger than the soles of two feet, smaller than the little floor some apps leave.
  const enough = 0.04 * tall * tall
  const near = (b: number) => (area[b - 1] ?? 0) + area[b]! + (area[b + 1] ?? 0)
  for (let b = 0; b < bins; b++) {
    if (near(b) < enough) continue
    let best = b
    for (let c = b; c < Math.min(b + 8, bins); c++) if (near(c) > near(best)) best = c
    const [lo, mid, hi] = [area[best - 1] ?? 0, area[best]!, area[best + 1] ?? 0]
    return min[1] + best + 0.5 + (hi - lo) / (lo + mid + hi)
  }
  return null
}

/** The person in a mesh that is already in cm with y up. With `any`, the biggest piece counts whatever its height. */
function findBody(mesh: Mesh, tall: number, cut: number, any: boolean): Found | null {
  const floor = floorLevel(mesh, tall)
  const { positions: p } = mesh
  const above = floor === null ? mesh : pick(mesh, (t) => [0, 1, 2].every((k) => p[mesh.indices[t * 3 + k]! * 3 + 1]! > floor + cut))
  if (!above.indices.length) return null
  const piece = pieces(above)
  const q = above.positions
  type Box = { lo: number[]; hi: number[]; area: number }
  const boxes = new Map<number, Box>()
  for (let t = 0; t < above.indices.length / 3; t++) {
    const id = piece(above.indices[t * 3]!)
    let b = boxes.get(id)
    if (!b) boxes.set(id, (b = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], area: 0 }))
    b.area += facing(above, t).area
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
      const v = q[above.indices[t * 3 + k]! * 3 + a]!
      if (v < b.lo[a]!) b.lo[a] = v
      if (v > b.hi[a]!) b.hi[a] = v
    }
  }
  const heightOf = (b: Box) => b.hi[1]! - (floor ?? b.lo[1]!)
  let main: [number, Box] | null = null
  for (const entry of boxes) {
    const b = entry[1]
    if (!any) {
      const stands = floor === null || b.lo[1]! < floor + cut + 12
      const slim = Math.max(b.hi[0]! - b.lo[0]!, b.hi[2]! - b.lo[2]!) < heightOf(b)
      if (!stands || !slim || Math.abs(heightOf(b) / tall - 1) > HEIGHT_MATCH) continue
    }
    if (!main || b.area > main[1].area) main = entry
  }
  if (!main) return null
  const [mainId, box] = main

  // A gap at the wrist or elbow can cut off part of an arm. Bigger pieces right next to the body belong to it.
  // So does a second skin from moving, which the check has to see.
  const CELL = 4
  const cell = (v: number) => `${Math.floor(q[v * 3]! / CELL)},${Math.floor(q[v * 3 + 1]! / CELL)},${Math.floor(q[v * 3 + 2]! / CELL)}`
  const extra = [...boxes].filter(([id, b]) => id !== mainId && b.area > box.area * 0.01 && (b.lo[1]! > (floor ?? box.lo[1]!) + 15 || b.hi[1]! - b.lo[1]! > tall * 0.3) && b.hi[1]! <= box.hi[1]! + 5)
  const keep = new Set([mainId])
  if (extra.length) {
    const near = new Set<string>()
    for (let v = 0; v < q.length / 3; v++) if (piece(v) === mainId) near.add(cell(v))
    const wanted = new Set(extra.map(([id]) => id))
    for (let v = 0; v < q.length / 3; v++) if (wanted.has(piece(v)) && near.has(cell(v))) keep.add(piece(v))
  }
  const height = heightOf(box)
  return { body: pick(above, (t) => keep.has(piece(above.indices[t * 3]!))), floor, height, off: Math.abs(height / tall - 1) }
}

/** Phones know which way is down, but not perfectly. This puts the floor exactly level. */
function level(mesh: Mesh, found: Found): Mesh {
  if (found.floor === null) return mesh
  const { min, max } = bounds(found.body)
  const [cx, cz] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2]
  const { positions: p, indices } = mesh
  // Least squares for y = a x + b z + c over floor triangles close to the body.
  const s = { w: 0, x: 0, z: 0, y: 0, xx: 0, zz: 0, xz: 0, xy: 0, zy: 0 }
  for (let t = 0; t < indices.length / 3; t++) {
    const { area, flat } = facing(mesh, t)
    if (flat < 0.85) continue
    const [x, y, z] = [0, 1, 2].map((a) => [0, 1, 2].reduce((sum, k) => sum + p[indices[t * 3 + k]! * 3 + a]!, 0) / 3) as [number, number, number]
    const [dx, dy, dz] = [x - cx, y - found.floor, z - cz]
    if (Math.abs(dy) > 5 || dx * dx + dz * dz > 120 * 120) continue
    s.w += area; s.x += area * dx; s.z += area * dz; s.y += area * dy
    s.xx += area * dx * dx; s.zz += area * dz * dz; s.xz += area * dx * dz; s.xy += area * dx * dy; s.zy += area * dz * dy
  }
  const [xx, zz, xz, xy, zy] = [s.xx - (s.x * s.x) / s.w, s.zz - (s.z * s.z) / s.w, s.xz - (s.x * s.z) / s.w, s.xy - (s.x * s.y) / s.w, s.zy - (s.z * s.y) / s.w]
  const det = xx * zz - xz * xz
  if (!(det > 0)) return mesh
  const [a, b] = [(xy * zz - zy * xz) / det, (zy * xx - xy * xz) / det]
  const tilt = Math.hypot(a, b)
  if (tilt < 0.002 || tilt > 0.18) return mesh
  // The turn that takes the floor's normal to straight up.
  const l = Math.hypot(a, 1, b)
  const [nx, ny, nz] = [-a / l, 1 / l, -b / l]
  const h = 1 / (1 + ny)
  return transform(mesh, [1 - nx * nx * h, -nx, -nx * nz * h, nx, ny, nz, -nx * nz * h, -nz, 1 - nz * nz * h])
}

export type Section = { segments: Segment[]; length: number }
/** The separate parts of a slice, such as two legs. Parts closer than about `gap` cm count as touching. */
export function sections(segments: Segment[], gap = 2): Section[] {
  const cells = new Map<string, number>()
  const key = (x: number, z: number) => `${Math.floor(x / gap)},${Math.floor(z / gap)}`
  for (const [x1, z1, x2, z2] of segments) for (const k of [key(x1, z1), key(x2, z2)]) if (!cells.has(k)) cells.set(k, cells.size)
  const g = groups(cells.size)
  for (const [k, id] of cells) {
    const [x, z] = k.split(',').map(Number) as [number, number]
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const other = cells.get(`${x + dx},${z + dz}`)
      if (other !== undefined) g.join(id, other)
    }
  }
  for (const [x1, z1, x2, z2] of segments) g.join(cells.get(key(x1, z1))!, cells.get(key(x2, z2))!)
  const out = new Map<number, Section>()
  for (const s of segments) {
    const id = g.find(cells.get(key(s[0], s[1]))!)
    const part = out.get(id) ?? { segments: [], length: 0 }
    part.segments.push(s)
    part.length += Math.hypot(s[2] - s[0], s[3] - s[1])
    out.set(id, part)
  }
  // A wrist is about 15 cm around.
  return [...out.values()].filter((p) => p.length > 9)
}

/** Share of directions in which a section has two skins, as happens when you move during the scan. */
function doubled({ segments, length }: Section): number {
  let [cx, cz] = [0, 0]
  for (const [x1, z1, x2, z2] of segments) {
    const l = Math.hypot(x2 - x1, z2 - z1) / length
    cx += ((x1 + x2) / 2) * l
    cz += ((z1 + z2) / 2) * l
  }
  const RAYS = 48
  let twice = 0
  for (let r = 0; r < RAYS; r++) {
    const [dx, dz] = [Math.cos(((r + 0.5) / RAYS) * 2 * Math.PI), Math.sin(((r + 0.5) / RAYS) * 2 * Math.PI)]
    const hits: number[] = []
    for (const [x1, z1, x2, z2] of segments) {
      const [a, b] = [(x1 - cx) * dz - (z1 - cz) * dx, (x2 - cx) * dz - (z2 - cz) * dx]
      if (a > 0 === b > 0) continue
      const f = a / (a - b)
      const d = (x1 + f * (x2 - x1) - cx) * dx + (z1 + f * (z2 - z1) - cz) * dz
      if (d > 0) hits.push(d)
    }
    hits.sort((a, b) => a - b)
    if (hits.some((d, i) => i > 0 && d - hits[i - 1]! > 0.4)) twice++
  }
  return twice / RAYS
}

/** Missing surface in percent of the whole, from the edges that only have a triangle on one side. */
function holes(mesh: Mesh, floor: number | null): number {
  const { positions: p, indices } = mesh
  const points = p.length / 3
  const edges = new Float64Array(indices.length)
  let area = 0
  for (let t = 0; t < indices.length; t += 3) {
    area += facing(mesh, t / 3).area
    for (let k = 0; k < 3; k++) {
      const [a, b] = [indices[t + k]!, indices[t + ((k + 1) % 3)]!]
      edges[t + k] = Math.min(a, b) * points + Math.max(a, b)
    }
  }
  edges.sort()
  const open: [number, number][] = []
  for (let i = 0; i < edges.length; ) {
    let j = i + 1
    while (edges[j] === edges[i]) j++
    if (j === i + 1) open.push([Math.floor(edges[i]! / points), edges[i]! % points])
    i = j
  }
  const g = groups(points)
  for (const [a, b] of open) g.join(a, b)
  const loops = new Map<number, { around: number; lo: number[]; hi: number[] }>()
  for (const [a, b] of open) {
    const l = loops.get(g.find(a)) ?? { around: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }
    l.around += Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!)
    for (let k = 0; k < 3; k++) {
      l.lo[k] = Math.min(l.lo[k]!, p[a * 3 + k]!, p[b * 3 + k]!)
      l.hi[k] = Math.max(l.hi[k]!, p[a * 3 + k]!, p[b * 3 + k]!)
    }
    loops.set(g.find(a), l)
  }
  let missing = 0
  for (const l of loops.values()) {
    // The soles are always open, because the floor was cut off there.
    if (floor !== null && l.lo[1]! < floor + 6) continue
    const wide = Math.hypot(l.hi[0]! - l.lo[0]!, l.hi[1]! - l.lo[1]!, l.hi[2]! - l.lo[2]!)
    missing += Math.min((l.around * l.around) / (4 * Math.PI), wide * wide * 0.6)
  }
  return (missing / (area + missing)) * 100
}

/** Faces the body forward (+z) with its middle above 0,0 and the floor at 0. `sure` is false if the feet don't show the front. */
function faceForward(mesh: Mesh, base: number, tall: number): { mesh: Mesh; sure: boolean } {
  const { positions: p } = mesh
  const mean = (lo: number, hi: number) => {
    const s = [0, 0, 0]
    for (let i = 0; i < p.length; i += 3) if (p[i + 1]! - base >= lo && p[i + 1]! - base <= hi) (s[0]! += p[i]!), (s[1]! += p[i + 2]!), s[2]!++
    return [s[0]! / s[2]!, s[1]! / s[2]!] as const
  }
  const [mx, mz] = mean(0, Infinity)
  let [xx, zz, xz] = [0, 0, 0]
  for (let i = 0; i < p.length; i += 3) {
    const [x, z] = [p[i]! - mx, p[i + 2]! - mz]
    xx += x * x
    zz += z * z
    xz += x * z
  }
  // The body is widest from arm to arm.
  const angle = Math.atan2(2 * xz, xx - zz) / 2
  let [c, s] = [Math.cos(angle), Math.sin(angle)]
  const [feet, shins] = [mean(2, 0.04 * tall), mean(0.08 * tall, 0.14 * tall)]
  const toes = -s * (feet[0] - shins[0]) + c * (feet[1] - shins[1])
  if (toes < 0) [c, s] = [-c, -s]
  const [ox, oz] = mean(0.3 * tall, 0.42 * tall)
  return { mesh: transform(mesh, [c, 0, s, 0, 1, 0, -s, 0, c], [-(c * ox + s * oz), -base, s * ox - c * oz]), sure: Math.abs(toes) > 1.5 }
}

const counts = (mesh: Mesh, tall: number, at: number[]) => at.map((f) => sections(sliceLevel(mesh, f * tall)).length)

/** True when the low end has two feet and the high end one head. Null if it can't be told. */
function feetDown(body: Mesh, tall: number): boolean | null {
  const { min, max } = bounds(body)
  const parts = (y: number) => sections(sliceLevel(body, y)).length
  const [low, high] = [[0.06, 0.12, 0.2].map((f) => parts(min[1] + f * tall)), [0.03, 0.06, 0.1].map((f) => parts(max[1] - f * tall))]
  const [two, one] = [low.filter((n) => n >= 2).length >= 2, high.filter((n) => n === 1).length >= 2]
  return two && one ? true : low.filter((n) => n === 1).length >= 2 && high.filter((n) => n >= 2).length >= 2 ? false : null
}

export type Cleaned = { mesh: Mesh; report: Report }

/** Finds the person in a scan, stands them up facing forward in cm, and checks the scan. Null = nobody of this height was found. */
export function cleanScan(raw: Mesh, heightCm: number, as?: ReadAs, step: (name: string) => void = () => {}): Cleaned | null {
  step('Joining the surface')
  const mesh = weld(raw)
  if (mesh.indices.length < 300) throw new Error('This scan has almost no surface. Scan again, slower and closer.')
  const box = bounds(mesh)
  step('Finding you in the scan')
  let best: { mesh: Mesh; found: Found; unit: ScanUnit; up: Up; score: number } | null = null
  for (const up of as ? [as.up] : UPS) {
    const axis = 'xyz'.indexOf(up.at(-1)!)
    for (const unit of as ? [as.unit] : UNITS) {
      const extent = (box.max[axis]! - box.min[axis]!) * TO_CM[unit]
      // Never stretched: only these fixed units are tried.
      if (!as && (extent < heightCm * (1 - HEIGHT_MATCH) || extent > heightCm * 5)) continue
      const turned = transform(mesh, TURN[up].map((v) => v * TO_CM[unit]))
      const found = findBody(turned, heightCm, 6, !!as)
      if (!found) continue
      let score = found.off
      // Without a floor below, the feet have to show which end is down.
      if (!as && found.floor === null) score += feetDown(found.body, heightCm) ? 0.5 : 1
      if (!best || score < best.score) best = { mesh: turned, found, unit, up, score }
    }
  }
  if (!best) return null
  const straight = level(best.mesh, best.found)
  const { body, floor, height } = findBody(straight, heightCm, 2, !!as) ?? best.found
  const base = floor ?? bounds(body).min[1]

  step('Checking the scan')
  const { mesh: standing, sure } = faceForward(body, base, height)
  const holePercent = holes(standing, floor === null ? null : 0)
  const most = (list: number[], test: (n: number) => boolean) => list.filter(test).length >= 3
  const arms = counts(standing, height, [0.56, 0.59, 0.62, 0.65, 0.68])
  const legs = counts(standing, height, [0.15, 0.2, 0.25, 0.3, 0.35])
  const skins = [0.2, 0.3, 0.6].flatMap((f) => sections(sliceLevel(standing, f * height)).map(doubled))
  const off = Math.abs(height / heightCm - 1)
  const issues: Issue[] = []
  if (off > HEIGHT_WARN) issues.push('height')
  if (holePercent > HOLES_WARN) issues.push('holes')
  if (!most(arms, (n) => n >= 3)) issues.push(most(arms, (n) => n >= 2) ? 'one-arm' : 'arms')
  if (!most(legs, (n) => n >= 2)) issues.push('legs')
  if (skins.some((s) => s > 0.2)) issues.push('moved')
  if (!sure) issues.push('front')
  if (floor === null) issues.push('no-floor')
  const poor = off > HEIGHT_POOR || holePercent > HOLES_POOR || (issues.includes('arms') && issues.includes('legs'))
  // Not seeing the front or the floor doesn't make the scan itself worse.
  const real = issues.filter((i) => i !== 'front' && i !== 'no-floor')
  return {
    mesh: standing,
    report: { unit: best.unit, up: best.up, heightCm: Math.round(height * 10) / 10, expectedCm: heightCm, triangles: standing.indices.length / 3, holePercent: Math.round(holePercent * 10) / 10, quality: poor ? 'poor' : real.length ? 'warnings' : 'good', issues }
  }
}
