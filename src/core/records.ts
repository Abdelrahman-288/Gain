import type { Change } from './noise'
import type { Day } from '../shared/food'
import { PACE, type Profile } from '../shared/profile'
import type { SetLog, Training } from '../shared/training'
import { addDays, mondayOf } from './dates'
import { allExercises, type Exercise } from './exercises'
import { weekWeight } from './checkin'
import { blockOn } from './plan'
import { e1rm, historyOf } from './progression'
import { plannedDay } from './views'

export type PersonalBest = { exercise: Exercise; set: SetLog; date: string; /** The best before this one, or null for a first session. */ before: SetLog | null }

/** By estimated strength. Reps-only exercises count reps, and so does added weight 0, where the estimate is 0. */
const better = (e: Exercise, a: SetLog, b: SetLog) => (e.kind === 'reps' ? a.reps > b.reps : e1rm(a) > e1rm(b) + 1e-9 || (e1rm(a) === e1rm(b) && a.reps > b.reps))
export const bestSet = (e: Exercise, sets: SetLog[]): SetLog | null => sets.reduce<SetLog | null>((best, s) => (!best || better(e, s, best) ? s : best), null)

/** The best set of every exercise, newest first. */
export function personalBests(training: Training): PersonalBest[] {
  return allExercises(training.custom).flatMap((exercise): PersonalBest[] => {
    let best = null as PersonalBest | null
    for (const h of historyOf(exercise.id, training.sessions)) {
      const top = bestSet(exercise, h.sets)
      if (top && (!best || better(exercise, top, best.set))) best = { exercise, set: top, date: h.date, before: best?.set ?? null }
    }
    return best ? [best] : []
  }).sort((a, b) => b.date.localeCompare(a.date))
}

export type CalendarDay = { date: string; state: 'trained' | 'missed' | 'skipped' | 'rest' | 'future' }
export function dayStates(training: Training, from: string, count: number, today: string): CalendarDay[] {
  const status = new Map(training.sessions.map((s) => [s.date, s.status]))
  return Array.from({ length: count }, (_, i): CalendarDay => {
    const date = addDays(from, i)
    if (date > today) return { date, state: 'future' }
    const logged = status.get(date)
    if (logged) return { date, state: logged }
    // Today can still happen.
    return { date, state: date < today && plannedDay(blockOn(training.blocks, date), date) !== null ? 'missed' : 'rest' }
  })
}
/** Weeks from Monday to Sunday, oldest first, ending with this week. */
export const calendar = (training: Training, today: string, weeks: number): CalendarDay[][] =>
  Array.from({ length: weeks }, (_, w) => dayStates(training, addDays(mondayOf(today), 7 * (w + 1 - weeks)), 7, today))

export type Pace = { name: string; expected: string; soFar: string | null }
/** Muscle a month in kg and upper arm in cm over 3 months, on the careful side. */
const TYPICAL = [
  { under: 1, muscle: [0.5, 1], arm: '1 to 1.5' },
  { under: 3, muscle: [0.25, 0.5], arm: '0.5 to 1' },
  { under: Infinity, muscle: [0.1, 0.25], arm: '0.25 to 0.5' }
] as const

/** What 3 months can bring for this much experience, next to what the last 12 weeks brought. */
export function expectedPace(profile: Profile, training: Training, days: Day[], today: string, show: (kg: number) => string, arm: Change | null = null): Pace[] {
  const typical = TYPICAL.find((t) => profile.history.years < t.under)!
  // Women gain about half as much in kg, and about the same in percent.
  const share = profile.about.sex === 'male' ? 1 : 0.5
  const kg = weekWeight(days, addDays(mondayOf(today), -7))?.kg ?? profile.about.weightKg
  const range = (low: number, high: number) => `+${show(low)} to ${show(high)}`
  const now = weekWeight(days, addDays(today, -6))
  const then = weekWeight(days, addDays(today, -84 - 6))
  const change = now && then ? now.kg - then.kg : null
  const lifts = strengthChange(training, today)
  return [
    { name: 'Bodyweight', expected: `${range((kg * PACE.slow * 13) / 100, (kg * PACE.fast * 13) / 100)}, part of it fat and water`, soFar: change === null ? null : `${change < 0 ? '−' : '+'}${show(Math.abs(change))}` },
    { name: 'Muscle', expected: range(typical.muscle[0] * share * 3, typical.muscle[1] * share * 3), soFar: null },
    { name: 'Upper arm', expected: `+${typical.arm} cm`, soFar: arm && (arm.real ? `${arm.cm < 0 ? '−' : '+'}${Math.abs(arm.cm).toFixed(1)} cm` : 'No real change') },
    { name: 'Main lifts', expected: profile.history.years < 1 ? '+7 to 13%' : profile.history.years < 3 ? '+3 to 7%' : '+1 to 3%', soFar: lifts === null ? null : `${lifts < 0 ? '−' : '+'}${Math.abs(lifts)}%` }
  ]
}

/** Average change of the main lifts over 12 weeks in whole percent, comparing the best of the first and last 3 weeks. */
export function strengthChange(training: Training, today: string): number | null {
  const mains = new Set(training.blocks.flatMap((b) => b.days.flatMap((d) => d.items.filter((i) => i.main).map((i) => i.exerciseId))))
  const exercises = allExercises(training.custom)
  const changes = [...mains].flatMap((id) => {
    if (exercises.find((e) => e.id === id)?.kind === 'reps') return []
    const history = historyOf(id, training.sessions).filter((h) => !h.light)
    const best = (from: string, to: string) => Math.max(0, ...history.filter((h) => h.date > from && h.date <= to).flatMap((h) => h.sets.map(e1rm)))
    const [old, recent] = [best(addDays(today, -84), addDays(today, -63)), best(addDays(today, -21), today)]
    return old && recent ? [recent / old - 1] : []
  })
  return changes.length < 2 ? null : Math.round((changes.reduce((a, b) => a + b, 0) / changes.length) * 100)
}
