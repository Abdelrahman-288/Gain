import type { Day as FoodDay } from '../shared/food'
import { AREAS, areaOf, SITES, type Area, type Scan, type Tape } from '../shared/scan'
import type { Muscle } from '../shared/training'
import { addDays, daysBetween, niceDate } from './dates'
import { change, noiseFloor, scanDays, START_NOISE, type Change, type Day } from './noise'
import { weighIns } from './nutrition'

const LAG_DAYS = 84
const LAG_SCANS = 3
const WAIST_DAYS = 42
/** Older scans say too little about what to change now. */
const FRESH_DAYS = 56
const WEIGHT_RISE = 1.5
/** Extra sets for more muscles at once would be too much to recover from. */
export const MAX_LAGGING = 2

const MUSCLES_OF: Partial<Record<Area, Muscle[]>> = { shoulders: ['Shoulders'], chest: ['Chest', 'Back'], upperArm: ['Biceps', 'Triceps'], thigh: ['Quads', 'Hamstrings'], calf: ['Calves'] }
const LIMB_AREAS: Area[] = ['upperArm', 'forearm', 'thigh', 'calf']
/** Where growth means muscle more than fat. */
const GROWS: Area[] = ['shoulders', 'chest', ...LIMB_AREAS]
export const AREA_WORDS: Record<Area, string> = { neck: 'neck', shoulders: 'shoulders', chest: 'chest', waist: 'waist', hips: 'hips', upperArm: 'upper arms', forearm: 'forearms', thigh: 'thighs', calf: 'calves' }

type Point = Pick<Day, 'date' | 'girths'>
type Source = { from: 'scan' | 'tape'; points: Point[]; floor: Record<Area, number> }
export type Growth = {
  source: 'scan' | 'tape'
  from: string
  to: string
  /** Scan days in this time. */
  days: number
  areas: Partial<Record<Area, Change>>
  grew: Area[]
  lagging: Area[]
  /** At most two muscles that should get more sets, most important first. */
  muscles: { muscle: Muscle; why: string }[]
}
export type Waist = { cm: number; from: string; to: string }
export type Body = { growth: Growth | null; waist: Waist | null }

export const tapeDays = (tape: Tape[]): Point[] => tape.map((t) => ({ date: t.date, girths: Object.fromEntries(SITES.map((s) => [s, t.values[s] ?? null])) as Day['girths'] }))

/** Change per area, the average of the sides that were measured both times. */
function areaChanges(from: Point, to: Point, floor: Record<Area, number>): Partial<Record<Area, Change>> {
  return Object.fromEntries(AREAS.flatMap((area) => {
    const both = SITES.filter((s) => areaOf(s) === area).flatMap((s) => (from.girths[s] === null || to.girths[s] === null ? [] : [[from.girths[s], to.girths[s]] as const]))
    const mean = (k: 0 | 1) => both.reduce((sum, b) => sum + b[k], 0) / both.length
    return both.length ? [[area, change(mean(0), mean(1), floor[area])]] : []
  }))
}

/** The latest point at least `span` days before the last one. */
function startOf(points: Point[], span: number): Point | null {
  const last = points.at(-1)
  return last ? (points.findLast((p) => daysBetween(p.date, last.date) >= span) ?? null) : null
}
const isUp = (c: Change | undefined) => !!c && c.real && c.cm > 0
const words = (areas: Area[]) => areas.map((a) => AREA_WORDS[a]).join(', ').replace(/, ([^,]*)$/, ' and $1')

function growthOf({ from: source, points, floor }: Source, weights: FoodDay[], priorities: readonly Muscle[]): Growth | null {
  const [start, end] = [startOf(points, LAG_DAYS), points.at(-1)]
  if (!start || !end) return null
  const days = points.filter((p) => p.date >= start.date).length
  if (days < LAG_SCANS) return null
  const areas = areaChanges(start, end, floor)
  const grew = GROWS.filter((a) => isUp(areas[a]))
  const weight = (date: string) => {
    const list = weighIns(weights, addDays(date, -5), addDays(date, 5))
    return list.length ? list.reduce((s, d) => s + d.weightKg, 0) / list.length : null
  }
  const [w1, w2] = [weight(start.date), weight(end.date)]
  const heavier = w1 !== null && w2 !== null && (w2 / w1 - 1) * 100 >= WEIGHT_RISE
  // If nothing grew, more sets for one muscle isn't the answer: food and sleep come first.
  const wanted = (a: Area) => MUSCLES_OF[a]!.some((m) => priorities.includes(m))
  const lagging = !grew.length && !heavier ? [] : (Object.keys(MUSCLES_OF) as Area[])
    .filter((a) => areas[a] && !isUp(areas[a]))
    .sort((a, b) => Number(wanted(b)) - Number(wanted(a)) || areas[a]!.cm / floor[a] - areas[b]!.cm / floor[b])
  const muscles = lagging.flatMap((a) =>
    MUSCLES_OF[a]!.toSorted((x, y) => Number(priorities.includes(y)) - Number(priorities.includes(x))).map((muscle) => ({
      muscle, why: `Your ${AREA_WORDS[a]} didn't grow since ${niceDate(start.date)}, over ${days} ${source === 'scan' ? 'scan days' : 'tape measurements'}, while ${grew.length ? `your ${words(grew)} did` : 'your weight went up'}.`
    }))
  ).slice(0, MAX_LAGGING)
  return { source, from: start.date, to: end.date, days, areas, grew, lagging, muscles }
}

/** Waist up, but neither arms nor legs: more of the gain is fat than it should be. undefined = can't say. */
function waistOf({ points, floor }: Source): Waist | null | undefined {
  const [start, end] = [startOf(points, WAIST_DAYS), points.at(-1)]
  if (!start || !end) return undefined
  const areas = areaChanges(start, end, floor)
  const limbs = LIMB_AREAS.filter((a) => areas[a])
  if (!areas.waist || !limbs.length) return undefined
  return isUp(areas.waist) && !limbs.some((a) => isUp(areas[a])) ? { cm: areas.waist.cm, from: start.date, to: end.date } : null
}

/** What scans say about growth. Tape values are used when there are too few scans, and the two are never mixed. */
export function bodyState({ scans, tape, days, priorities, today }: { scans: Scan[]; tape: Tape[]; days: FoodDay[]; priorities: readonly Muscle[]; today: string }): Body {
  const noise = noiseFloor(scans)
  const sources = ([
    { from: 'scan', points: scanDays(scans), floor: Object.fromEntries(AREAS.map((a) => [a, noise[a].cm])) as Record<Area, number> },
    { from: 'tape', points: tapeDays(tape), floor: START_NOISE }
  ] satisfies Source[]).filter(({ points }) => points.length && daysBetween(points.at(-1)!.date, today) <= FRESH_DAYS)
  let [growth, waist]: [Growth | null, Waist | null | undefined] = [null, undefined]
  for (const s of sources) {
    growth ??= growthOf(s, days, priorities)
    if (waist === undefined) waist = waistOf(s)
  }
  return { growth, waist: waist ?? null }
}

/** The same in one or two sentences. */
export function growthText({ areas, grew, lagging, from, source }: Growth): string {
  const since = `Since ${niceDate(from)}`
  const by = source === 'scan' ? 'your scans show' : 'your tape values show'
  if (!grew.length && !lagging.length) return `${since}, ${by} no real growth yet. That points to food and sleep, not to more sets for one muscle.`
  const up = grew.map((a) => `${AREA_WORDS[a]} +${areas[a]!.cm.toFixed(1)} cm`).join(', ')
  return `${since}, ${by} ${up ? `growth: ${up}.` : 'no area that really grew, although your weight went up.'}${lagging.length ? ` No real growth: ${words(lagging)}.` : ''}`
}
