import type { FoodData } from '../shared/food'
import type { Profile } from '../shared/profile'
import type { Muscle, Training } from '../shared/training'
import { addDays } from './dates'
import type { Body } from './growth'
import { allExercises } from './exercises'
import { calorieAdvice, intake, proteinTarget } from './nutrition'
import { blockOn, muscleSets, setsInWeek, weekOf } from './plan'
import { historyOf, stalledFor, STALL_SESSIONS } from './progression'
import { plannedDay, planFixes } from './views'

/** 0 fine, 1 watch, 2 off, 3 badly off, null = not enough data. */
export type Severity = 0 | 1 | 2 | 3 | null
export type Link = {
  id: 'showing-up' | 'calories' | 'protein' | 'sets' | 'sleep' | 'progression'
  name: string
  severity: Severity
  /** The number for the tile. */
  value: string
  /** The numbers behind it, or what is missing. */
  detail: string
  headline: string
  fix: string
}
export type Verdict = { worst: Link | null; links: Link[]; sure: 'Early guess' | 'Fairly sure' | 'Sure'; headline: string; fix: string }
type Input = { training: Training; food: FoodData; profile: Profile; today: string; /** From scans or a tape, see growth.ts. */ body?: Body }

const WEEKS = 4
const percent = (part: number, whole: number) => Math.round((part / whole) * 100)
const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1')

/** Planned training days in the last 4 weeks up to yesterday, with their planned exercises. */
function plannedDays(training: Training, today: string) {
  const exercises = allExercises(training.custom)
  return Array.from({ length: WEEKS * 7 }, (_, i) => addDays(today, i - WEEKS * 7)).flatMap((date) => {
    const block = blockOn(training.blocks, date)
    const day = plannedDay(block, date)
    return block && day !== null ? [{ date, items: setsInWeek(block, weekOf(block, date), exercises)[day] ?? [] }] : []
  })
}

function showingUp(planned: number, done: number): Omit<Link, 'id' | 'name'> {
  if (planned < 4) return { severity: null, value: '–', detail: 'Needs about a week of your plan.', headline: '', fix: '' }
  const p = Math.min(100, percent(done, planned))
  return {
    severity: p < 60 ? 3 : p < 80 ? 2 : p < 85 ? 1 : 0,
    value: `${p}%`,
    detail: `${done} of ${planned} planned sessions in 4 weeks.`,
    headline: "You're missing too many sessions",
    fix: `You did ${done} of ${planned} planned sessions. Move workouts to days you can keep, or choose a split with fewer days. Fewer sessions you do beat more that you skip.`
  }
}

function calories({ food, profile, today, body }: Input, rising: boolean): Omit<Link, 'id' | 'name'> {
  const a = calorieAdvice(food, profile, today, body?.waist ?? null)
  if (a.kind === 'unknown') return { severity: null, value: '–', detail: a.text, headline: '', fix: '' }
  if (a.kind === 'wait') return { severity: 1, value: 'Waiting', detail: a.text, headline: 'Give the new calorie target time', fix: a.text }
  const p = Math.round(a.trend.percent * 100) / 100
  const base = { value: `${p > 0 ? '+' : ''}${p}%`, detail: `A week, from ${a.trend.count} weigh-ins. The aim is 0.25 to 0.5%.` }
  if (a.kind === 'hold' || (body?.waist && a.text.startsWith('Your waist'))) return { ...base, severity: p > 0.75 ? 3 : 2, headline: "You're gaining around your waist, not in your arms and legs", fix: a.text }
  if (a.kind === 'fine') return { ...base, severity: 0, headline: '', fix: '' }
  const lifts = rising ? 'Your lifts are rising, but ' : ''
  const weight = p < -0.1 ? 'your weight is falling' : p < 0.1 ? 'your weight is flat' : p < 0.25 ? 'your weight is rising too slowly' : 'your weight is rising too fast'
  const line = lifts && p < 0.25 ? lifts + weight : weight[0]!.toUpperCase() + weight.slice(1)
  return { ...base, severity: p < 0.1 || p > 0.75 ? 3 : 2, headline: line, fix: a.text }
}

function protein({ food, profile, today }: Input): Omit<Link, 'id' | 'name'> {
  const target = proteinTarget(food, profile, today)
  const eaten = intake(food, profile.food.mealsPerDay, today, 14)
  if (eaten.days < 5) return { severity: null, value: '–', detail: `Needs 5 fully logged food days in 2 weeks. You have ${eaten.days}.`, headline: '', fix: '' }
  const g = Math.round(eaten.protein)
  const p = percent(g, target)
  return {
    severity: p < 70 ? 3 : p < 85 ? 2 : p < 90 ? 1 : 0,
    value: `${g} g`,
    detail: `A day, over ${eaten.days} logged days. The target is ${target} g.`,
    headline: "You're not eating enough protein",
    fix: `You average ${g} g of protein a day and need about ${target} g. Add about ${Math.max(5, Math.round((target - g) / 5) * 5)} g a day, for example one more portion of a protein food you like.`
  }
}

function sets({ training, profile, food, today, body }: Input, planned: ReturnType<typeof plannedDays>): Omit<Link, 'id' | 'name'> {
  if (planned.length < 4) return { severity: null, value: '–', detail: 'Needs about a week of your plan.', headline: '', fix: '' }
  const exercises = allExercises(training.custom)
  const from = planned[0]!.date
  const to = planned.at(-1)!.date
  const want = muscleSets(planned.flatMap((d) => d.items), exercises)
  const did = muscleSets(training.sessions.filter((s) => s.date >= from && s.date <= to).flatMap((s) => s.entries.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets.length }))), exercises)
  const each = (Object.entries(want) as [Muscle, number][]).map(([muscle, n]) => ({ muscle, p: percent(did[muscle] ?? 0, n) })).sort((a, b) => a.p - b.p)
  const veryLow = each.filter((m) => m.p < 60)
  const priorityLow = each.filter((m) => m.p < 80 && profile.history.priorities.includes(m.muscle))
  const low = [...new Set([...priorityLow, ...veryLow])].slice(0, 3)
  const total = Math.min(100, percent(Object.values(did).reduce((a, b) => a + b, 0), Object.values(want).reduce((a, b) => a + b, 0)))
  const names = list(low.map((m) => m.muscle.toLowerCase()))
  const severity = veryLow.length >= 2 ? 3 : priorityLow.length ? 2 : veryLow.length || total < 85 ? 1 : 0
  // Doing the planned sets comes before planning more of them.
  if (body?.growth && severity < 2) {
    const more = planFixes(training, profile, today, (sleepAverage(food, today)?.hours ?? 8) < 6, body.growth).filter((f) => f.kind === 'extra')
    if (more.length) {
      const muscles = list(more.map((f) => f.muscle.toLowerCase()))
      return { severity: 2, value: `${total}%`, detail: `Of planned sets, in 4 weeks. No real growth: ${muscles}.`, headline: `Your ${muscles} ${more.length === 1 && !more[0]!.muscle.endsWith('s') ? 'lags' : 'lag'} behind`, fix: `${[...new Set(more.map((f) => f.why))].join(' ')} They need more work: accept the extra sets under "Suggested changes".` }
    }
  }
  return {
    severity,
    value: `${total}%`,
    detail: low.length ? `Of planned sets, in 4 weeks. Lowest: ${low.map((m) => `${m.muscle.toLowerCase()} ${m.p}%`).join(', ')}.` : 'Of planned sets, in 4 weeks.',
    headline: low.length ? `Too few sets for your ${names}` : 'You do fewer sets than planned',
    fix: `Do the planned sets${low.length ? ` for your ${names}` : ''} first in the session, before you run out of time. If the sessions are too long, lower the time per session in My profile and make a new plan.`
  }
}

/** Average hours over the last 14 nights, or null under 5 nights. */
export function sleepAverage(food: FoodData, today: string): { hours: number; nights: number } | null {
  const nights = food.days.filter((d) => d.sleepH !== null && d.date > addDays(today, -14) && d.date <= today).map((d) => d.sleepH!)
  return nights.length < 5 ? null : { hours: Math.round((nights.reduce((a, b) => a + b, 0) / nights.length) * 10) / 10, nights: nights.length }
}

function sleep({ food, today }: Input): Omit<Link, 'id' | 'name'> {
  const s = sleepAverage(food, today)
  if (!s) return { severity: null, value: '–', detail: 'Needs 5 nights in 2 weeks.', headline: '', fix: '' }
  return {
    severity: s.hours < 6 ? 3 : s.hours < 7 ? 2 : s.hours < 7.3 ? 1 : 0,
    value: `${s.hours} h`,
    detail: `A night, over ${s.nights} nights. Aim for 7 or more.`,
    headline: "You're not sleeping enough to recover",
    fix: `You average ${s.hours} hours. Go to bed ${Math.max(15, Math.ceil(((7.5 - s.hours) * 60) / 15) * 15)} minutes earlier this week. Muscle is built while you rest.`
  }
}

/** Main lifts with enough sessions to judge, and how many of them are stalled. */
export function liftState(training: Training, today: string): { judged: number; stalled: string[] } {
  const block = blockOn(training.blocks, today)
  const exercises = allExercises(training.custom)
  const mains = new Map(block?.days.flatMap((d) => d.items.filter((i) => i.main).map((i) => [i.exerciseId, i] as const)) ?? [])
  const judged = [...mains.values()].flatMap((i) => {
    const history = historyOf(i.exerciseId, training.sessions).filter((h) => !h.light && h.date >= i.since)
    return history.length > STALL_SESSIONS ? [{ name: exercises.find((e) => e.id === i.exerciseId)?.name ?? i.exerciseId, stalled: stalledFor(history, i.since) >= STALL_SESSIONS }] : []
  })
  return { judged: judged.length, stalled: judged.filter((j) => j.stalled).map((j) => j.name) }
}

function progression(state: ReturnType<typeof liftState>): Omit<Link, 'id' | 'name'> {
  const { judged, stalled } = state
  if (judged < 2) return { severity: null, value: '–', detail: `Needs ${STALL_SESSIONS + 1} sessions of at least 2 main lifts.`, headline: '', fix: '' }
  const part = stalled.length / judged
  return {
    severity: part >= 2 / 3 ? 3 : part >= 1 / 3 ? 2 : stalled.length ? 1 : 0,
    value: `${judged - stalled.length} of ${judged}`,
    detail: stalled.length ? `Main lifts moving. Stuck: ${stalled.join(', ')}.` : 'Main lifts moving.',
    headline: 'Your lifts have stopped going up',
    fix: `${list(stalled)} ${stalled.length === 1 ? "hasn't" : "haven't"} moved for ${STALL_SESSIONS} sessions. Accept the suggested changes below to get them moving.`
  }
}

/** Finds the weakest link. Ties go to the earlier one, because progress is usually the result of the others. */
export function verdict(input: Input): Verdict {
  const { training, today } = input
  const planned = plannedDays(training, today)
  const from = planned[0]?.date ?? today
  const done = training.sessions.filter((s) => s.status === 'trained' && s.date >= from && s.date < today).length
  const lifts = liftState(training, today)
  const links: Link[] = [
    { id: 'showing-up', name: 'Showing up', ...showingUp(planned.length, done) },
    { id: 'calories', name: 'Bodyweight trend', ...calories(input, lifts.judged >= 2 && lifts.stalled.length / lifts.judged < 1 / 3) },
    { id: 'protein', name: 'Protein', ...protein(input) },
    { id: 'sets', name: 'Sets per muscle', ...sets(input, planned) },
    { id: 'sleep', name: 'Sleep', ...sleep(input) },
    { id: 'progression', name: 'Progression', ...progression(lifts) }
  ]
  const top = Math.max(0, ...links.map((l) => l.severity ?? 0))
  const worst = top >= 2 ? links.find((l) => l.severity === top)! : null
  const known = links.filter((l) => l.severity !== null).length
  const weightKnown = links[1]!.severity !== null
  const sure = known >= 5 && weightKnown ? 'Sure' : known >= 3 ? 'Fairly sure' : 'Early guess'
  if (worst) return { worst, links, sure, headline: worst.headline, fix: worst.fix }
  if (!weightKnown || known < 3) {
    return { worst, links, sure, headline: known ? 'Nothing is off so far, but it is too early to say' : 'Not enough data yet', fix: `Log your weight and sleep each day, and your training and meals. Still missing: ${list(links.filter((l) => l.severity === null).map((l) => l.name.toLowerCase()))}.` }
  }
  const watch = links.find((l) => l.severity === 1)
  return { worst, links, sure, headline: 'Everything is on track', fix: watch ? `Keep going. Watch one thing: ${watch.headline.toLowerCase()}. ${watch.detail}` : 'Keep going, and change nothing this week.' }
}
