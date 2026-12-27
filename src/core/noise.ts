import { areaOf, AREAS, SITES, type Area, type Comparison, type Measured, type Scan, type Site } from '../shared/scan'
import { daysBetween } from './dates'

/** What to expect from a phone scan before there is anything of your own, in cm. */
export const START_NOISE: Record<Area, number> = { neck: 1, shoulders: 1.5, chest: 1.5, waist: 1.5, hips: 1.5, upperArm: 1, forearm: 1, thigh: 1.5, calf: 1 }
const LOWEST = 0.5
/** The starting value counts as much as this many of your own results, so one lucky pair changes little. */
const START_WEIGHT = 4
/** From this many scan days on, the scatter around the trend counts too. */
const TREND_DAYS = 4

type Usable = Scan & { measured: Measured }
/** Scans good enough to compare, oldest first. */
export const usable = (scans: Scan[]): Usable[] => scans.filter((s): s is Usable => s.measured !== null && s.report.quality !== 'poor').sort((a, b) => a.date.localeCompare(b.date))

export type Day = { date: string; scans: number; girths: Record<Site, number | null> }
/** One value per scan day: the average of all usable scans from that day. */
export function scanDays(scans: Scan[]): Day[] {
  return [...Map.groupBy(usable(scans), (s) => s.date)].map(([date, list]) => ({
    date, scans: list.length,
    girths: Object.fromEntries(SITES.map((site) => {
      const values = list.flatMap((s) => s.measured.girths[site] ?? [])
      return [site, values.length ? values.reduce((a, b) => a + b, 0) / values.length : null]
    })) as Day['girths']
  }))
}

export type Noise = { cm: number; /** Same-day comparisons it is based on, next to the starting value. */ pairs: number }
/** Changes smaller than this can come from scanning alone. For each area, left and right together. */
export function noiseFloor(scans: Scan[]): Record<Area, Noise> {
  const days = scanDays(scans)
  const sameDay = [...Map.groupBy(usable(scans), (s) => s.date).values()].filter((l) => l.length > 1)
  return Object.fromEntries(AREAS.map((area) => {
    // Every number here is the square of a change that scanning alone would exceed about once in 20 times.
    let [sum, weight, pairs] = [START_WEIGHT * START_NOISE[area] ** 2, START_WEIGHT, 0]
    const sites = SITES.filter((s) => areaOf(s) === area)
    for (const list of sameDay) {
      // Compared with the average of the day: n scans give n - 1 independent differences.
      const spread = sites.flatMap((site) => {
        const v = list.flatMap((s) => s.measured.girths[site] ?? [])
        if (v.length < 2) return []
        const mean = v.reduce((a, b) => a + b, 0) / v.length
        return [{ n: v.length - 1, variance: v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1) }]
      })
      if (!spread.length) continue
      // Left and right come from the same scans, so together they count once.
      const n = Math.max(...spread.map((s) => s.n))
      sum += n * 8 * (spread.reduce((s, x) => s + x.variance, 0) / spread.length)
      weight += n
      pairs += n
    }
    if (days.length >= TREND_DAYS) {
      const spread = sites.flatMap((site) => {
        const v = days.flatMap((d) => (d.girths[site] === null ? [] : [[daysBetween(days[0]!.date, d.date), d.girths[site]!] as const]))
        return v.length < TREND_DAYS ? [] : [{ n: v.length - 2, variance: scatter(v) }]
      })
      if (spread.length) {
        const n = Math.max(...spread.map((s) => s.n))
        sum += n * 8 * (spread.reduce((s, x) => s + x.variance, 0) / spread.length)
        weight += n
      }
    }
    return [area, { cm: Math.max(LOWEST, Math.round(Math.sqrt(sum / weight) * 10) / 10), pairs }]
  })) as Record<Area, Noise>
}

/** Variance around the best straight line, so steady growth doesn't count as noise. */
function scatter(points: (readonly [number, number])[]): number {
  const n = points.length
  const [mx, my] = [0, 1].map((k) => points.reduce((s, p) => s + p[k as 0 | 1], 0) / n) as [number, number]
  const slope = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / points.reduce((s, [x]) => s + (x - mx) ** 2, 0)
  return points.reduce((s, [x, y]) => s + (y - my - slope * (x - mx)) ** 2, 0) / (n - 2)
}

export type Change = { cm: number; /** false = smaller than the noise floor, so nothing can be said. */ real: boolean }
/** Rounded first, so the verdict always fits the number on screen. */
export function change(from: number, to: number, floor: number): Change {
  const cm = Math.round((to - from) * 10) / 10
  return { cm, real: Math.abs(cm) >= floor }
}

/** Upper arm, left and right together, over about 12 weeks. null = no two scan days that far apart. */
export function armChange(scans: Scan[], today: string): Change | null {
  const days = scanDays(scans).filter((d) => daysBetween(d.date, today) <= 98)
  const arm = (d: Day | undefined) => (d && d.girths.upperArmL !== null && d.girths.upperArmR !== null ? (d.girths.upperArmL + d.girths.upperArmR) / 2 : null)
  const [first, last] = [days[0], days.at(-1)]
  const [from, to] = [arm(first), arm(last)]
  if (from === null || to === null || daysBetween(first!.date, last!.date) < 56) return null
  return change(from, to, noiseFloor(scans).upperArm.cm)
}

export type MapClass = 'grew' | 'little' | 'same' | 'smaller' | 'none'
/** A patch averages far fewer points than a tape around the whole limb, so it has to show more. */
const MAP_STRICTER = 1.5
/** What a change map colour means. `floor` is the noise floor around the limb in cm. */
export function mapClass(cm: number, floor: number): MapClass {
  if (Number.isNaN(cm)) return 'none'
  const limit = (MAP_STRICTER * floor) / (2 * Math.PI)
  return cm >= 2 * limit ? 'grew' : cm >= limit ? 'little' : cm <= -limit ? 'smaller' : 'same'
}

export type MapPart = { site: Site } & Record<Exclude<MapClass, 'none'>, number>
/** How much of each area has which colour, from 0 to 1. The map in words. */
export function mapSummary({ distance, site }: Pick<Comparison, 'distance' | 'site'>, floor: Record<Area, number>): MapPart[] {
  const parts = SITES.map((s) => ({ site: s, grew: 0, little: 0, same: 0, smaller: 0 }))
  site.forEach((s, i) => {
    const part = parts[s]
    const c = part && mapClass(distance[i]!, floor[areaOf(part.site)])
    if (part && c && c !== 'none') part[c]++
  })
  return parts.flatMap((p) => {
    const all = p.grew + p.little + p.same + p.smaller
    return all ? [{ site: p.site, grew: p.grew / all, little: p.little / all, same: p.same / all, smaller: p.smaller / all }] : []
  })
}
