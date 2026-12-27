import { AREAS, LIMBS, PLACE_LIMITS, SITES, VOLUMES, areaOf, type Area, type Measured, type Places, type Scan, type Site, type Volume } from '../shared/scan'
import { sections, type Section } from './clean'
import { slice, transform, type Mesh, type Segment, type Vec } from './mesh'

/** Raise this when results would change, so stored scans are measured again. */
export const RULES = 1
const BINS = 90
/** A larger part of the outline missing can't be guessed: 45 degrees. */
const MAX_GAP = BINS / 8
/** Height of the shoulder joint. The arm turns around it, so distances from here don't depend on how high the arms are held. */
const JOINT = 0.8
const USUAL: Places = { neck: 0.85, shoulders: JOINT, chest: 0.71, waist: 0.61, hips: 0.51, upperArm: 0.095, forearm: 0.22, thigh: 0.375, calf: 0.2 }
const UP: Vec = [0, 1, 0]
export type Slice = { centre: Vec; axis: Vec }
/** Distance from the middle to the outside, in BINS directions. */
type Outline = { radius: Float64Array; middle: [number, number] }

const BAND = 0.5
type Bands = { indices: Uint32Array; start: Uint32Array; low: number; tallest: number }
const sorted = new WeakMap<Mesh, Bands>()
/** The triangles between two heights, and maybe a few more. Looking through all of them for every slice takes far too long. */
function between(mesh: Mesh, from: number, to: number): Mesh {
  let b = sorted.get(mesh)
  if (!b) {
    const { positions: p, indices } = mesh
    const count = indices.length / 3
    const bottom = new Float32Array(count)
    let [low, high, tallest] = [Infinity, -Infinity, 0]
    for (let t = 0; t < count; t++) {
      const [y1, y2, y3] = [p[indices[t * 3]! * 3 + 1]!, p[indices[t * 3 + 1]! * 3 + 1]!, p[indices[t * 3 + 2]! * 3 + 1]!]
      const y = (bottom[t] = Math.min(y1, y2, y3))
      if (y < low) low = y
      if (y > high) high = y
      tallest = Math.max(tallest, Math.max(y1, y2, y3) - y)
    }
    const band = (t: number) => Math.floor((bottom[t]! - low) / BAND)
    const start = new Uint32Array(count ? Math.floor((high - low) / BAND) + 2 : 1)
    for (let t = 0; t < count; t++) start[band(t) + 1]!++
    for (let i = 1; i < start.length; i++) start[i]! += start[i - 1]!
    const [next, out] = [start.slice(), new Uint32Array(indices.length)]
    for (let t = 0; t < count; t++) out.set(indices.subarray(t * 3, t * 3 + 3), next[band(t)]!++ * 3)
    sorted.set(mesh, (b = { indices: out, start, low, tallest }))
  }
  const { low, start, tallest } = b
  const at = (y: number, extra: number) => start[Math.min(start.length - 1, Math.max(0, Math.floor((y - low) / BAND) + extra))]! * 3
  return { positions: mesh.positions, indices: b.indices.subarray(at(from - tallest, 0), at(to, 1)) }
}
/** No limb reaches further than this from its middle, in cm. */
const REACH = 25
function cut(mesh: Mesh, centre: Vec, axis: Vec): Segment[] {
  const up = REACH * Math.sqrt(Math.max(0, 1 - axis[1] ** 2)) + 0.01
  return slice(between(mesh, centre[1] - up, centre[1] + up), centre, axis)
}

function middleOf(parts: Section[]): [number, number] {
  let [x, z, l] = [0, 0, 0]
  for (const { segments } of parts) for (const [x1, z1, x2, z2] of segments) {
    const d = Math.hypot(x2 - x1, z2 - z1)
    x += ((x1 + x2) / 2) * d
    z += ((z1 + z2) / 2) * d
    l += d
  }
  return [x / l, z / l]
}
const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]!

/** The surface seen from the middle, averaged per direction. NaN = nothing there. */
function spokes(segments: Segment[], [mx, mz]: [number, number]): Float64Array {
  const points: [bin: number, r: number][] = []
  const far = new Float64Array(BINS)
  for (const [x1, z1, x2, z2] of segments) {
    const n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.15) + 1
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n
      const [x, z] = [x1 + (x2 - x1) * f - mx, z1 + (z2 - z1) * f - mz]
      const bin = Math.floor(((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1) * BINS) % BINS
      const r = Math.hypot(x, z)
      points.push([bin, r])
      if (r > far[bin]!) far[bin] = r
    }
  }
  const [sum, count] = [new Float64Array(BINS), new Float64Array(BINS)]
  // Only the outer skin counts, as with a tape.
  for (const [bin, r] of points) if (r > far[bin]! - 1.5) (sum[bin]! += r), count[bin]!++
  return sum.map((s, i) => s / count[i]!)
}

/** Fills small gaps with a straight change of radius. null = too much is missing. */
function closed(radius: Float64Array): Float64Array | null {
  const known = [...radius.keys()].filter((i) => !Number.isNaN(radius[i]!))
  if (known.length < BINS / 2) return null
  const out = radius.slice()
  for (const [k, i] of known.entries()) {
    const j = known[(k + 1) % known.length]!
    const gap = (j - i + BINS) % BINS
    if (gap > MAX_GAP) return null
    for (let g = 1; g < gap; g++) out[(i + g) % BINS] = radius[i]! + ((radius[j]! - radius[i]!) * g) / gap
  }
  return out
}

/** Smallest shape in the outline that counts, in cm. Anything finer is scan noise, which would push the tape outward. */
const DETAIL = 5
/** Keeps only the slow changes of the radius around the body part. */
function smooth(radius: Float64Array): Float64Array {
  const mean = radius.reduce((a, b) => a + b, 0) / BINS
  const waves = Math.max(3, Math.round((2 * Math.PI * mean) / DETAIL))
  const out = new Float64Array(BINS).fill(mean)
  for (let w = 1; w <= Math.min(waves, BINS / 3); w++) {
    let [c, s] = [0, 0]
    for (let i = 0; i < BINS; i++) {
      c += radius[i]! * Math.cos((2 * Math.PI * w * i) / BINS)
      s += radius[i]! * Math.sin((2 * Math.PI * w * i) / BINS)
    }
    for (let i = 0; i < BINS; i++) out[i]! += (2 / BINS) * (c * Math.cos((2 * Math.PI * w * i) / BINS) + s * Math.sin((2 * Math.PI * w * i) / BINS))
  }
  return out
}

/** The outline of the body part around `centre`, from slices close to each other. */
export function outlineAt(mesh: Mesh, { centre, axis }: Slice, offsets: number[]): Outline | null {
  const cuts = offsets.map((o) => cut(mesh, [centre[0] + axis[0] * o, centre[1] + axis[1] * o, centre[2] + axis[2] * o], axis))
  const own = cuts.map((segments) => {
    const parts = sections(segments, 0.7).map((p) => ({ p, m: middleOf([p]) })).sort((a, b) => Math.hypot(...a.m) - Math.hypot(...b.m))
    if (!parts.length) return []
    const reach = Math.max(...parts[0]!.p.segments.map((s) => Math.hypot(s[0], s[1])))
    // Gaps can split an outline into pieces. Pieces no further out than the first one belong to it.
    return parts.filter(({ p }, i) => i === 0 || p.segments.every((s) => Math.hypot(s[0], s[1]) < reach * 1.1)).map(({ p }) => p)
  })
  const main = own[own.length >> 1]!
  if (!main.length) return null
  const middle = middleOf(main)
  const all = own.map((parts) => spokes(parts.flatMap((p) => p.segments), middle))
  const radius = new Float64Array(BINS)
  for (let i = 0; i < BINS; i++) {
    const seen = all.map((s) => s[i]!).filter((r) => !Number.isNaN(r))
    radius[i] = seen.length ? median(seen) : NaN
  }
  const full = closed(radius)
  return full && { middle, radius: smooth(full) }
}

export const outlinePoints = ({ radius, middle }: Outline): [number, number][] =>
  Array.from(radius, (r, i) => {
    const a = ((i + 0.5) / BINS) * 2 * Math.PI
    return [middle[0] + r * Math.cos(a), middle[1] + r * Math.sin(a)]
  })

/** Length of a tape around the points: it goes straight over hollows. */
export function tapeAround(points: [number, number][]): number {
  const list = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (from: [number, number][]) => {
    const hull: [number, number][] = []
    for (const p of from) {
      while (hull.length > 1) {
        const [a, b] = [hull.at(-2)!, hull.at(-1)!]
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        hull.pop()
      }
      hull.push(p)
    }
    return hull.slice(0, -1)
  }
  const hull = [...half(list), ...half(list.toReversed())]
  return hull.reduce((s, p, i) => s + Math.hypot(hull[(i + 1) % hull.length]![0] - p[0], hull[(i + 1) % hull.length]![1] - p[1]), 0)
}

const TAPE = [-1, -0.5, 0, 0.5, 1]
/** What a tape shows at this place, and its outline. */
export function girthAt(mesh: Mesh, at: Slice): { cm: number; outline: [number, number][] } | null {
  const o = outlineAt(mesh, at, TAPE)
  if (!o) return null
  const outline = outlinePoints(o)
  return { cm: tapeAround(outline), outline }
}

export type Track = { /** Distance from the start in cm: from the floor, or from the shoulder joint. */ at: number; point: Vec }[]

/** The line through the middle of each leg and arm, from level slices. */
export function tracks(mesh: Mesh, height: number): { leg: (side: 1 | -1) => Track; arm: (side: 1 | -1) => Track; /** No arm is joined to the body at this height, so a slice shows the torso alone. */ alone: (y: number) => boolean; apart: number | null; crotch: number | null } {
  const levels: { y: number; parts: { length: number; m: [number, number] }[] }[] = []
  for (let y = 0.05 * height; y < 0.76 * height; y++) levels.push({ y, parts: sections(cut(mesh, [0, y, 0], UP), 0.7).map((p) => ({ length: p.length, m: middleOf([p]) })) })
  const near = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 4
  const legs = ([1, -1] as const).map((side) => {
    const out: Track = []
    for (const { y, parts } of levels) {
      if (y > 0.5 * height) break
      const own = parts.filter((p) => p.m[0] * side > 0.015 * height && Math.abs(p.m[0]) < 0.17 * height).sort((a, b) => b.length - a.length)[0]
      if (!own) continue
      const point: Vec = [own.m[0], y, own.m[1]]
      // Where the legs join, the middle jumps.
      if (out.length > 5 && !near(point, out.at(-1)!.point)) break
      out.push({ at: y, point })
    }
    return out
  })
  const arms = ([1, -1] as const).map((side) => {
    const out: Vec[] = []
    for (const { y, parts } of levels.toReversed()) {
      if (y < 0.38 * height) break
      if (parts.length < 2) continue
      const trunk = parts.toSorted((a, b) => b.length - a.length)[0]!
      const own = parts.filter((p) => p !== trunk && p.length > 11 && p.m[0] * side > 0.09 * height).sort((a, b) => b.length - a.length)[0]
      if (!own) continue
      const point: Vec = [own.m[0], y, own.m[1]]
      if (out.length && !near(point, out.at(-1)!)) {
        if (out.length > 5) break
        out.length = 0
      }
      out.push(point)
    }
    if (out.length < 8) return []
    // Extends the upper arm to the shoulder joint, and counts from there.
    const top = out.filter((p) => out[0]![1] - p[1] < 0.08 * height)
    const line = fit(top.map((point) => ({ at: 0, point })))
    const f = (JOINT * height - line.centre[1]) / line.axis[1]
    let last: Vec = [0, 1, 2].map((k) => line.centre[k]! + line.axis[k]! * f) as Vec
    let at = 0
    return [{ at, point: last }, ...out.map((point) => {
      at += Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2])
      last = point
      return { at, point }
    })]
  })
  const trunk = (y: number) => Math.max(0, ...(levels.find((l) => l.y >= y)?.parts.map((p) => p.length) ?? []))
  const alone = (y: number) => arms.every((arm) => {
    if (!arm.length || y > arm[1]!.point[1] + 1) return false
    const end = arm.at(-1)!.point[1]
    // Below the arm's end: did the hand stop there, or does it touch the body from there on?
    return y >= end || trunk(end - 3) - trunk(end + 1) < 8
  })
  const free = levels.filter(({ y, parts }) => y > 0.6 * height && [1, -1].every((side) => parts.some((p) => p.m[0] * side > 0.09 * height)))
  const split = levels.filter(({ y }) => y < 0.5 * height && legs.every((l) => l.some((t) => t.at === y)))
  return { leg: (s) => legs[s === 1 ? 0 : 1]!, arm: (s) => arms[s === 1 ? 0 : 1]!, alone, apart: free.at(-1)?.y ?? null, crotch: split.at(-1)?.y ?? null }
}

/** Straight line through points of a track: least squares over height, because limbs are never level in this pose. */
export function fit(points: Track): Slice {
  const c = [0, 1, 2].map((k) => points.reduce((s, p) => s + p.point[k]!, 0) / points.length) as Vec
  let [yy, xy, zy] = [0, 0, 0]
  for (const { point: p } of points) {
    yy += (p[1] - c[1]) ** 2
    xy += (p[0] - c[0]) * (p[1] - c[1])
    zy += (p[2] - c[2]) * (p[1] - c[1])
  }
  const d: Vec = yy ? [xy / yy, 1, zy / yy] : UP
  const l = Math.hypot(...d)
  return { centre: c, axis: d.map((v) => v / l) as Vec }
}

/** Middle and direction of the limb at a distance along its track. null = the limb wasn't found there. */
export function onTrack(track: Track, at: number): Slice | null {
  const i = track.findIndex((t) => t.at >= at)
  if (i < 1) return null
  const [a, b] = [track[i - 1]!, track[i]!]
  const f = (at - a.at) / (b.at - a.at)
  // The shoulder joint itself is calculated, not seen, and there can be a stretch without points below it.
  const close = track.filter((t, k) => k > 0 && Math.abs(t.at - at) < 6)
  return { centre: a.point.map((v, k) => v + (b.point[k]! - v) * f) as Vec, axis: close.length > 4 ? fit(close).axis : fit([a, b]).axis }
}

type Found = ReturnType<typeof tracks>
function sliceFor(area: Area | 'torso', side: 1 | -1, share: number, height: number, found: Found): Slice | null {
  if (area === 'upperArm' || area === 'forearm') return onTrack(found.arm(side), share * height)
  if (area === 'thigh' || area === 'calf') return onTrack(found.leg(side), share * height)
  // Otherwise the tape would go around the arms as well, which looks like huge growth.
  if (area !== 'neck' && area !== 'shoulders' && !found.alone(share * height)) return null
  return { centre: [0, share * height, 0], axis: UP }
}
/** Finds the slice for a place on this body. Used while a place is being moved. */
export function slicer(mesh: Mesh, height: number): (site: Site, share: number) => Slice | null {
  const found = tracks(mesh, height)
  return (site, share) => sliceFor(areaOf(site), sideOf(site), share, height, found)
}
const sideOf = (site: string) => (site.endsWith('R') ? -1 : 1)

/** Good places on this body: narrowest neck and waist, widest hips, forearm and calf. */
function findPlaces(mesh: Mesh, height: number, found: Found): Places {
  const best = (area: Area, from: number, to: number, sign: 1 | -1) => {
    let [place, value] = [USUAL[area], -Infinity]
    for (let share = from; share <= to + 1e-9; share += 0.005) {
      const at = sliceFor(area, 1, share, height, found) ?? sliceFor(area, -1, share, height, found)
      const girth = at && girthAt(mesh, at)
      if (girth && girth.cm * sign > value) [place, value] = [share, girth.cm * sign]
    }
    return place
  }
  const clamp = (area: Area, v: number) => Math.min(PLACE_LIMITS[area][1], Math.max(PLACE_LIMITS[area][0], v))
  const crotch = found.crotch === null ? 0.46 : Math.min(0.49, Math.max(0.42, found.crotch / height))
  const places: Places = {
    ...USUAL,
    neck: best('neck', 0.83, 0.875, -1), waist: best('waist', 0.57, 0.65, -1), hips: best('hips', 0.47, 0.54, 1),
    // Right under the armpits. A little lower, so it also works when the arms are held lower another time.
    chest: found.apart === null ? USUAL.chest : Math.min(0.73, Math.max(0.68, found.apart / height - 0.015)),
    forearm: best('forearm', 0.2, 0.25, 1), thigh: (crotch + 0.285) / 2, calf: best('calf', 0.17, 0.24, 1)
  }
  return Object.fromEntries(AREAS.map((a) => [a, Math.round(clamp(a, places[a]) * 1000) / 1000])) as Places
}

const REGIONS: Record<'torso' | 'upperArm' | 'thigh' | 'calf', [number, number]> = { torso: [0.55, 0.69], upperArm: [0.08, 0.155], thigh: [0.3, 0.42], calf: [0.08, 0.26] }
/** Slices every 2 cm, added up. In litres. */
function volumeOf(mesh: Mesh, volume: Volume, height: number, found: Found): number | null {
  const region = volume.replace(/[LR]$/, '') as keyof typeof REGIONS
  const [from, to] = REGIONS[region].map((s) => s * height) as [number, number]
  const n = Math.round((to - from) / 2)
  const areas = Array.from({ length: n }, (_, i) => {
    const at = sliceFor(region, sideOf(volume), (from + ((i + 0.5) * (to - from)) / n) / height, height, found)
    const o = at && outlineAt(mesh, at, [0])
    return o ? o.radius.reduce((s, r, k) => s + r * o.radius[(k + 1) % BINS]!, 0) * (Math.sin((2 * Math.PI) / BINS) / 2) : null
  }).filter((a) => a !== null)
  return areas.length < n * 0.8 ? null : ((areas.reduce((a, b) => a + b, 0) / areas.length) * (to - from)) / 1000
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits
const roundAll = (v: Vec, digits: number) => v.map((x) => round(x, digits)) as Vec
/** Half a turn, for scans whose front and back were swapped. */
export const HALF_TURN = [-1, 0, 0, 0, 1, 0, 0, 0, -1]

/** Measures a cleaned, standing body. Without `places`, good ones are looked for. */
export function measure(standing: Mesh, height: number, turned: boolean, places?: Places): Measured {
  const mesh = turned ? transform(standing, HALF_TURN) : standing
  const found = tracks(mesh, height)
  const at = places ?? findPlaces(mesh, height, found)
  const girths = {} as Measured['girths']
  const slices = {} as Measured['slices']
  for (const site of SITES) {
    const s = sliceFor(areaOf(site), sideOf(site), at[areaOf(site)], height, found)
    const girth = s && girthAt(mesh, s)
    // Legs or arms that touch something give one large outline.
    const joined = girth && (LIMBS as readonly string[]).includes(areaOf(site)) && girth.cm > 0.5 * height
    girths[site] = girth && !joined ? round(girth.cm, 1) : null
    slices[site] = s && { centre: roundAll(s.centre, 1), axis: roundAll(s.axis, 4) }
  }
  const volumes = Object.fromEntries(VOLUMES.map((v) => {
    const litres = volumeOf(mesh, v, height, found)
    return [v, litres === null ? null : round(litres, 2)]
  })) as Measured['volumes']
  return { rules: RULES, height, girths, volumes, slices, places: at }
}

/** Height to measure with. Your real height is steadier than the top of your hair, unless the scan is clearly off. */
export const measuringHeight = (scannedCm: number, profileCm: number) => (Math.abs(scannedCm / profileCm - 1) > 0.02 ? scannedCm : profileCm)
/** Never measured, measured with an older method, or your height in the profile has changed since. */
export const outdated = ({ measured, report }: Pick<Scan, 'measured' | 'report'>, profileCm: number) =>
  measured === null || measured.rules < RULES || measured.height !== measuringHeight(report.heightCm, profileCm)

/** The same results seen after half a turn: left becomes right. */
export function swapSides(m: Measured): Measured {
  const other = (key: string) => key.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L'))
  const swap = <T>(o: Record<string, T>, change: (v: T) => T = (v) => v) => Object.fromEntries(Object.keys(o).map((k) => [k, change(o[other(k)]!)]))
  const back = ([x, y, z]: Vec): Vec => [-x, y, -z]
  return {
    ...m, girths: swap(m.girths) as Measured['girths'], volumes: swap(m.volumes) as Measured['volumes'],
    slices: swap<Measured['slices'][Site]>(m.slices, (s) => s && { centre: back(s.centre as Vec), axis: back(s.axis as Vec) }) as Measured['slices']
  }
}
