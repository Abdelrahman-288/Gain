import { NO_SITE, SITES, type Comparison, type Site } from '../shared/scan'
import { align, move } from './align'
import { fit, onTrack, outlineAt, tracks, type Slice, type Track } from './measure'
import { across, type Mesh, type Vec } from './mesh'

const CELL = 2
/** Points are averaged with their neighbours up to about 2 to 3 cm away. A single point of a phone scan says nothing. */
const PATCH = 1.5
/** With another arm angle, the shoulder itself changes shape. */
const SAME_ANGLE = Math.cos((6 * Math.PI) / 180)

/** Parts of arms and legs, as a share of your height: along the arm from the shoulder joint, on the leg from the floor. */
const PARTS = [
  { site: 'upperArm', limb: 'arm', from: 0.07, to: 0.158, reach: 0.06 },
  { site: 'forearm', limb: 'arm', from: 0.17, to: 0.285, reach: 0.05 },
  { site: 'thigh', limb: 'leg', from: 0.29, to: 0.42, reach: 0.085 },
  { site: 'calf', limb: 'leg', from: 0.07, to: 0.27, reach: 0.06 }
] as const
/** The torso from the hips up. The hands, feet, head and crotch are not tracked. */
const TORSO: [Site, number, number][] = [['hips', 0.47, 0.56], ['waist', 0.56, 0.66], ['chest', 0.66, 0.76], ['shoulders', 0.76, 0.825], ['neck', 0.825, 0.86]]

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const plus = (a: Vec, b: Vec, f = 1): Vec => [a[0] + b[0] * f, a[1] + b[1] * f, a[2] + b[2] * f]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512)

/** Outward directions, also when a file has its surface inside out. */
function outward(mesh: Mesh): { triangles: { p: Vec; n: Vec }[]; points: Float32Array } {
  const { positions: v, indices } = mesh
  const at = (i: number): Vec => [v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!]
  const triangles: { p: Vec; n: Vec }[] = []
  const points = new Float32Array(v.length)
  let volume = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [at(indices[t]!), at(indices[t + 1]!), at(indices[t + 2]!)]
    const n = cross(minus(b, a), minus(c, a))
    const l = Math.hypot(...n)
    if (!l) continue
    // Counted from the middle of the body, so holes hardly matter.
    volume += dot(n, minus(a, [0, a[1], 0]))
    for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) points[indices[t + k]! * 3 + d]! += n[d]!
    triangles.push({ p: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], n: [n[0] / l, n[1] / l, n[2] / l] })
  }
  const flip = volume < 0 ? -1 : 1
  if (flip < 0) for (const t of triangles) t.n = [-t.n[0], -t.n[1], -t.n[2]]
  for (let i = 0; i < points.length; i += 3) {
    const l = Math.hypot(points[i]!, points[i + 1]!, points[i + 2]!) * flip || 1
    for (let d = 0; d < 3; d++) points[i + d]! /= l
  }
  return { triangles, points }
}

/** Signed distance to a surface: positive = outside it. NaN = nothing close that faces the same way. */
function distanceTo(mesh: Mesh): (q: Vec, n: Vec) => number {
  const { triangles } = outward(mesh)
  const grid = new Map<number, number[]>()
  const cell = (x: number) => Math.floor(x / CELL)
  triangles.forEach(({ p }, i) => {
    const k = key(cell(p[0]), cell(p[1]), cell(p[2]))
    const list = grid.get(k)
    if (list) list.push(i)
    else grid.set(k, [i])
  })
  return (q, n) => {
    let [best, far] = [-1, Infinity]
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      for (const i of grid.get(key(cell(q[0]) + x, cell(q[1]) + y, cell(q[2]) + z)) ?? []) {
        const t = triangles[i]!
        const d = (t.p[0] - q[0]) ** 2 + (t.p[1] - q[1]) ** 2 + (t.p[2] - q[2]) ** 2
        if (d < far && dot(t.n, n) > 0.3) [best, far] = [i, d]
      }
    }
    return best < 0 ? NaN : dot(minus(q, triangles[best]!.p), triangles[best]!.n)
  }
}

/** The straight middle line of a part of a limb, from cuts across it. `centre` is always the same place on the limb. */
function middleLine(mesh: Mesh, track: Track, from: number, to: number): Slice | null {
  const middles: Track = []
  for (let i = 0; i < 7; i++) {
    const s = onTrack(track, from + ((i + 0.5) / 7) * (to - from))
    const o = s && outlineAt(mesh, s, [0])
    if (!o) continue
    const [u, v] = across(s.axis)
    middles.push({ at: 0, point: plus(plus(s.centre, u, o.middle[0]), v, o.middle[1]) })
  }
  const place = onTrack(track, (from + to) / 2)
  if (middles.length < 5 || !place) return null
  const line = fit(middles)
  return { axis: line.axis, centre: plus(line.centre, line.axis, dot(minus(place.centre, line.centre), line.axis)) }
}

/** Turns around a direction (Rodrigues). */
function turned(p: Vec, axis: Vec, cos: number, sin: number): Vec {
  const [c, d] = [cross(axis, p), dot(axis, p) * (1 - cos)]
  return [0, 1, 2].map((k) => p[k]! * cos + c[k]! * sin + axis[k]! * d) as Vec
}
function between(a: Vec, b: Vec): (p: Vec) => Vec {
  const c = cross(a, b)
  const sin = Math.hypot(...c)
  if (sin < 1e-6) return (p) => p
  const axis: Vec = [c[0] / sin, c[1] / sin, c[2] / sin]
  return (p) => turned(p, axis, dot(a, b), sin)
}

type Part = { site: number; line: Slice; half: number; reach: number; toBefore: (p: Vec) => Vec; direction: (n: Vec) => Vec }

/** How the surface moved between two standing scans of one person. null = they don't fit on each other. */
export function compareBodies(now: Mesh, before: Mesh, height: number): Comparison | null {
  const torso = align(now, before, height)
  if (!torso) return null
  const far = distanceTo(before)
  const { points: normals } = outward(now)
  const count = now.positions.length / 3
  const point = (i: number): Vec => [now.positions[i * 3]!, now.positions[i * 3 + 1]!, now.positions[i * 3 + 2]!]
  const normal = (i: number): Vec => [normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!]
  const [a, b] = [tracks(now, height), tracks(before, height)]
  const site = new Uint8Array(count).fill(NO_SITE)
  const part = new Int8Array(count).fill(-1)

  const parts: Part[] = []
  const sameArm = [true, true]
  for (const side of [1, -1] as const) for (const p of PARTS) {
    const [line, old] = [middleLine(now, a[p.limb](side), p.from * height, p.to * height), middleLine(before, b[p.limb](side), p.from * height, p.to * height)]
    // In the torso's position: did the arm itself move?
    if (p.site === 'upperArm') sameArm[side === 1 ? 0 : 1] = !!line && !!old && dot(move(torso.turn, [0, 0, 0], line.axis), old.axis) > SAME_ANGLE
    if (!line || !old) continue
    const straighten = between(line.axis, old.axis)
    parts.push({
      site: SITES.indexOf(`${p.site}${side === 1 ? 'L' : 'R'}`), line, half: ((p.to - p.from) * height) / 2, reach: p.reach * height,
      toBefore: (q) => plus(old.centre, straighten(minus(q, line.centre))), direction: straighten
    })
  }

  // Below the armpits, an arm that touches the body would be compared as if it were the body.
  const clear = (y: number) => [a, b].every((t) => t.apart !== null && (y > t.apart || t.alone(y)))
  /** Where the arm runs into the chest. It moves with the arm, so it is neither of the two. */
  const joint = (p: Vec) => parts.some((x) => {
    if (!SITES[x.site]!.startsWith('upperArm')) return false
    const d = minus(p, x.line.centre)
    const along = dot(d, x.line.axis)
    return along > x.half && Math.hypot(...plus(d, x.line.axis, -along)) < x.reach * 0.75
  })
  const clearAt = new Map<number, boolean>()
  for (let i = 0; i < count; i++) {
    const [p, n] = [point(i), normal(i)]
    let near = 1
    parts.forEach((x, k) => {
      const d = minus(p, x.line.centre)
      const along = dot(d, x.line.axis)
      const out = plus(d, x.line.axis, -along)
      const r = Math.hypot(...out)
      // The inside of the other leg, or the ribs next to the arm, face the other way.
      if (Math.abs(along) > x.half || r / x.reach >= near || dot(out, n) < 0.3 * r) return
      near = r / x.reach
      part[i] = k
      site[i] = x.site
    })
    if (part[i] !== -1) continue
    const [side, y] = [Math.abs(p[0]) / height, p[1] / height]
    const area = TORSO.find(([, low, high]) => y >= low && y < high)
    if (!area || side > (y > 0.7 ? 0.15 : 0.125) || (y > 0.68 && side > 0.08 && !sameArm[p[0] > 0 ? 0 : 1])) continue
    if (area[0] !== 'neck' && area[0] !== 'shoulders') {
      const level = Math.floor(p[1])
      if (!clearAt.has(level)) clearAt.set(level, clear(level))
      if (!clearAt.get(level) || joint(p)) continue
    }
    part[i] = parts.length
    site[i] = SITES.indexOf(area[0])
  }

  // An arm can be rolled a little differently. Only the best turn around its own middle line is taken.
  parts.forEach((x, k) => {
    const { toBefore, direction } = x
    const own = [...part.keys()].filter((i) => part[i] === k)
    const some = own.filter((_, i) => i % Math.ceil(own.length / 250) === 0)
    const roll = (degrees: number) => {
      const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
      return { toBefore: (q: Vec) => toBefore(plus(x.line.centre, turned(minus(q, x.line.centre), x.line.axis, c, s))), direction: (n: Vec) => direction(turned(n, x.line.axis, c, s)) }
    }
    const spread = (degrees: number) => {
      const r = roll(degrees)
      const d = some.map((i) => far(r.toBefore(point(i)), r.direction(normal(i)))).filter((v) => !Number.isNaN(v))
      const mean = d.reduce((s, v) => s + v, 0) / d.length
      return d.length < some.length / 2 ? Infinity : d.reduce((s, v) => s + Math.abs(v - mean), 0) / d.length
    }
    // Slightly against turning, so a round limb stays as it is.
    const best = [0, 5, -5, 10, -10, 15, -15, 20, -20, 30, -30].map((degrees) => ({ degrees, off: spread(degrees) + Math.abs(degrees) * 0.0005 })).sort((m, n) => m.off - n.off)[0]!
    if (best.degrees) Object.assign(x, roll(best.degrees))
  })

  const raw = new Float32Array(count).fill(NaN)
  for (let i = 0; i < count; i++) {
    if (part[i] === -1) continue
    const x = parts[part[i]!]
    raw[i] = x ? far(x.toBefore(point(i)), x.direction(normal(i))) : far(move(torso.turn, torso.shift, point(i)), move(torso.turn, [0, 0, 0], normal(i)))
  }

  const patches = parts.concat([null as never]).map(() => new Map<number, { sum: number; seen: number; all: number }>())
  const cell = (v: number) => Math.floor(v / PATCH)
  for (let i = 0; i < count; i++) {
    if (part[i] === -1) continue
    const [map, k] = [patches[part[i]!]!, key(cell(now.positions[i * 3]!), cell(now.positions[i * 3 + 1]!), cell(now.positions[i * 3 + 2]!))]
    const c = map.get(k) ?? { sum: 0, seen: 0, all: 0 }
    c.all++
    if (!Number.isNaN(raw[i]!)) (c.sum += raw[i]!), c.seen++
    map.set(k, c)
  }
  const distance = new Float32Array(count).fill(NaN)
  for (let i = 0; i < count; i++) {
    if (part[i] === -1) continue
    const [x0, y0, z0] = [cell(now.positions[i * 3]!), cell(now.positions[i * 3 + 1]!), cell(now.positions[i * 3 + 2]!)]
    let [sum, seen, all] = [0, 0, 0]
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const c = patches[part[i]!]!.get(key(x0 + x, y0 + y, z0 + z))
      if (c) [sum, seen, all] = [sum + c.sum, seen + c.seen, all + c.all]
    }
    // Mostly holes in the earlier scan: nothing to compare with.
    if (seen > all / 2) distance[i] = sum / seen
    else site[i] = NO_SITE
  }

  const t = torso.turn
  const back = [t[0]!, t[3]!, t[6]!, t[1]!, t[4]!, t[7]!, t[2]!, t[5]!, t[8]!]
  return { distance, site, turn: back, shift: move(back, [0, 0, 0], [-torso.shift[0], -torso.shift[1], -torso.shift[2]]) }
}
