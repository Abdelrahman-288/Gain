import { bounds, transform, type Mesh, type Vec } from './mesh'

/** A turn (3x3, row by row) and a shift. Never a stretch: real change of size is what we look for. */
export type Fit = { turn: number[]; shift: Vec; /** Typical distance between the two surfaces in cm. */ off: number }

const POINTS = 3000
const CELL = 2
/** Beyond this gap in cm a point counts less the further it is off: loose shorts, arms, real growth. Leaving such points out instead can tip a body that grew evenly to one side. */
const CLOSE = 0.1

/** Points of the torso and hips with the direction they face. The rest moves too freely between scans. */
function torso(mesh: Mesh, height: number): { p: Vec[]; n: Vec[] } {
  const { positions: v, indices } = mesh
  const [p, n]: [Vec[], Vec[]] = [[], []]
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3]
    const m = [0, 1, 2].map((k) => (v[a + k]! + v[b + k]! + v[c + k]!) / 3) as Vec
    if (m[1] < 0.44 * height || m[1] > 0.8 * height || Math.abs(m[0]) > 0.11 * height) continue
    const [ux, uy, uz] = [v[b]! - v[a]!, v[b + 1]! - v[a + 1]!, v[b + 2]! - v[a + 2]!]
    const [wx, wy, wz] = [v[c]! - v[a]!, v[c + 1]! - v[a + 1]!, v[c + 2]! - v[a + 2]!]
    const d: Vec = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx]
    const l = Math.hypot(...d)
    if (!l) continue
    p.push(m)
    n.push([d[0] / l, d[1] / l, d[2] / l])
  }
  return { p, n }
}

/** Solves a small system of equations. null = no single answer. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]!])
  for (let i = 0; i < n; i++) {
    let best = i
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[best]![i]!)) best = r
    ;[m[i], m[best]] = [m[best]!, m[i]!]
    if (Math.abs(m[i]![i]!) < 1e-9) return null
    for (let r = 0; r < n; r++) {
      if (r === i) continue
      const f = m[r]![i]! / m[i]![i]!
      for (let c = i; c <= n; c++) m[r]![c]! -= f * m[i]![c]!
    }
  }
  return m.map((row, i) => row[n]! / row[i]!)
}

const multiply = (a: number[], b: number[]) => Array.from({ length: 9 }, (_, i) => [0, 1, 2].reduce((s, k) => s + a[Math.floor(i / 3) * 3 + k]! * b[k * 3 + (i % 3)]!, 0))
export const move = (turn: number[], shift: Vec, [x, y, z]: Vec): Vec => [0, 1, 2].map((r) => turn[r * 3]! * x + turn[r * 3 + 1]! * y + turn[r * 3 + 2]! * z + shift[r]!) as Vec

/** Turns and shifts `scan` onto `target`, by torso and hips. Both stand upright and face about the same way. */
export function align(scan: Mesh, target: Mesh, height: number): Fit | null {
  const [from, to] = [torso(scan, height), torso(target, height)]
  if (from.p.length < 200 || to.p.length < 200) return null
  const step = Math.max(1, from.p.length / POINTS)
  const points = Array.from({ length: Math.floor(from.p.length / step) }, (_, i) => from.p[Math.floor(i * step)]!)
  const grid = new Map<string, number[]>()
  const cell = (v: number) => Math.floor(v / CELL)
  to.p.forEach((q, i) => {
    const key = `${cell(q[0])},${cell(q[1])},${cell(q[2])}`
    const list = grid.get(key)
    if (list) list.push(i)
    else grid.set(key, [i])
  })
  const nearest = (q: Vec) => {
    let [best, far] = [-1, Infinity]
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      for (const i of grid.get(`${cell(q[0]) + x},${cell(q[1]) + y},${cell(q[2]) + z}`) ?? []) {
        const t = to.p[i]!
        const d = (t[0] - q[0]) ** 2 + (t[1] - q[1]) ** 2 + (t[2] - q[2]) ** 2
        if (d < far) [best, far] = [i, d]
      }
    }
    return best
  }
  const centre = (list: Vec[]) => [0, 1, 2].map((k) => list.reduce((s, q) => s + q[k]!, 0) / list.length) as Vec
  const [a, b] = [centre(from.p), centre(to.p)]
  let turn = [1, 0, 0, 0, 1, 0, 0, 0, 1]
  let shift: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  let off = Infinity
  for (let round = 0; round < 40; round++) {
    const pairs = points.flatMap((p) => {
      const q = move(turn, shift, p)
      const i = nearest(q)
      if (i < 0) return []
      const [t, n] = [to.p[i]!, to.n[i]!]
      return [{ q, n, gap: (t[0] - q[0]) * n[0] + (t[1] - q[1]) * n[1] + (t[2] - q[2]) * n[2] }]
    })
    // Too far apart to be the same person in the same pose.
    if (pairs.length < points.length * 0.5) return null
    const A = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0])
    const B = [0, 0, 0, 0, 0, 0]
    let [sum, weights] = [0, 0]
    for (const { q, n, gap } of pairs) {
      const w = Math.min(1, CLOSE / Math.abs(gap))
      const [x, y, z] = [q[0] - b[0], q[1] - b[1], q[2] - b[2]]
      const row = [y * n[2] - z * n[1], z * n[0] - x * n[2], x * n[1] - y * n[0], ...n]
      for (let r = 0; r < 6; r++) {
        B[r]! += w * row[r]! * gap
        for (let c = 0; c < 6; c++) A[r]![c]! += w * row[r]! * row[c]!
      }
      sum += w * gap * gap
      weights += w
    }
    off = Math.sqrt(sum / weights)
    // Keeps directions the shape says nothing about (a tube can slide along itself) where they are.
    for (let r = 0; r < 6; r++) A[r]![r]! += weights * (r < 3 ? 0.01 : 0.001)
    const s = solve(A, B)
    if (!s) return null
    const angle = Math.hypot(s[0]!, s[1]!, s[2]!)
    const [ux, uy, uz] = angle ? [s[0]! / angle, s[1]! / angle, s[2]! / angle] : [0, 1, 0]
    const [co, si] = [Math.cos(angle), Math.sin(angle)]
    const k = 1 - co
    const small = [co + ux * ux * k, ux * uy * k - uz * si, ux * uz * k + uy * si, uy * ux * k + uz * si, co + uy * uy * k, uy * uz * k - ux * si, uz * ux * k - uy * si, uz * uy * k + ux * si, co + uz * uz * k]
    // Turns around the middle of the target.
    const next = move(small, [0, 0, 0], [shift[0] - b[0], shift[1] - b[1], shift[2] - b[2]])
    turn = multiply(small, turn)
    shift = [next[0] + b[0] + s[3]!, next[1] + b[1] + s[4]!, next[2] + b[2] + s[5]!]
    if (angle < 1e-5 && Math.hypot(s[3]!, s[4]!, s[5]!) < 1e-4) break
  }
  return { turn, shift, off }
}

/** Aligns a scan as it is and after half a turn. `swapped` = it only fits well the other way around. */
export function alignEitherWay(scan: Mesh, target: Mesh, height: number, halfTurn: number[]): { fit: Fit | null; swapped: boolean } {
  const [straight, turned] = [align(scan, target, height), align(transform(scan, halfTurn), target, height)]
  const better = turned !== null && (straight === null || turned.off < straight.off * 0.6)
  return { fit: better ? turned : straight, swapped: better }
}

/** For tests and checks: how far a mesh moves at most. */
export function largestMove(mesh: Mesh, fit: Fit, back: (p: Vec) => Vec): number {
  const { min, max } = bounds(mesh)
  let far = 0
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
    const q = move(fit.turn, fit.shift, back([x, y, z]))
    far = Math.max(far, Math.hypot(q[0] - x, q[1] - y, q[2] - z))
  }
  return far
}
