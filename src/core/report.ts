import type { FoodData } from '../shared/food'
import type { Profile } from '../shared/profile'
import type { Checkin } from '../shared/progress'
import type { Scan, Tape } from '../shared/scan'
import type { SetLog, Training } from '../shared/training'
import { firstDay } from './checkin'
import { addDays, daysBetween, monthOf } from './dates'
import { allExercises, type Exercise } from './exercises'
import { bodyState, type Growth } from './growth'
import { usable } from './noise'
import { calorieTarget, intake, proteinTarget, weighIns } from './nutrition'
import { historyOf } from './progression'
import { bestSet, dayStates, personalBests } from './records'

type Data = { profile: Profile | null; training: Training; food: FoodData; checkins: Checkin[]; scans: Scan[]; tape: Tape[] }
/** For meal logs, only a little more than this is loaded. */
const MONTHS = 12
/** A weight change needs a first and a last week that don't overlap or touch. */
const MIN_WEIGHT_DAYS = 21

/** Months with anything in them, newest first, as "2026-12". */
export function reportMonths(data: Data, today: string): string[] {
  const first = [firstDay(data), data.scans[0]?.date, data.tape[0]?.date].filter((d) => d !== undefined).sort()[0]
  const months: string[] = []
  for (let day = today; first && monthOf(day) >= monthOf(first) && months.length < MONTHS; day = addDays(`${monthOf(day)}-01`, -1)) months.push(monthOf(day))
  return months
}
/** Early in a month there is little to report, so the finished one comes first. */
export const usualMonth = (months: string[], today: string) => (Number(today.slice(8)) <= 7 ? months[1] : undefined) ?? months[0]

export type Lift = { exercise: Exercise; before: SetLog | null; now: SetLog; record: boolean }
export type MonthReport = {
  from: string
  /** The last day of the month, or today. */
  to: string
  finished: boolean
  sessions: { trained: number; planned: number }
  weight: { kg: number; /** null = too few days to say. */ change: number | null; count: number } | null
  food: { days: number; kcal: number; kcalTarget: number; protein: number; proteinTarget: number } | null
  sleep: { hours: number; nights: number } | null
  checkins: Checkin[]
  /** Best set of each main lift, next to the best of the month before. */
  lifts: Lift[]
  /** New bests in all other exercises. */
  records: Exercise[]
  scan: { now: Scan; before: Scan | null } | null
  tape: { now: Tape; before: Tape | null } | null
  growth: Growth | null
}

/** The latest of the month, against the last one before the month. If there is none, against an earlier one in it. */
function pair<T extends { date: string }>(list: T[], from: string): { now: T; before: T | null } | null {
  const now = list.at(-1)
  if (!now || now.date < from) return null
  return { now, before: list.findLast((x) => x.date < from) ?? list.findLast((x) => x.date < now.date) ?? null }
}

/** One month as it stood on its last day: nothing from later is used. */
export function monthReport(data: Data, month: string, today: string): MonthReport {
  const profile = data.profile!
  const from = `${month}-01`
  const end = addDays(`${monthOf(addDays(from, 31))}-01`, -1)
  const finished = end < today
  const to = finished ? end : today
  const until = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date <= to)
  const inMonth = (date: string) => date >= from && date <= to
  const training = { ...data.training, sessions: until(data.training.sessions) }
  const food = { ...data.food, days: until(data.food.days), logs: until(data.food.logs), targets: until(data.food.targets) }

  const states = dayStates(training, from, daysBetween(from, to) + 1, today)
  const count = (s: string) => states.filter((d) => d.state === s).length
  const trained = count('trained')

  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
  const weights = (a: string, b: string) => weighIns(food.days, a, b).map((d) => d.weightKg)
  const [all, first, last] = [weights(from, to), weights(from, addDays(from, 6)), weights(addDays(to, -6), to)]
  const nights = food.days.flatMap((d) => (inMonth(d.date) && d.sleepH !== null ? [d.sleepH] : []))
  // In a finished month the last day is over too, so it counts like the others.
  const eaten = intake(food, profile.food.mealsPerDay, finished ? addDays(to, 1) : to, daysBetween(from, to) + (finished ? 2 : 1))

  const mains = new Set(training.blocks.flatMap((b) => b.days.flatMap((d) => d.items.filter((i) => i.main).map((i) => i.exerciseId))))
  const monthBefore = `${monthOf(addDays(from, -1))}-01`
  const records = new Set(personalBests(training).filter((r) => r.before && inMonth(r.date)).map((r) => r.exercise.id))
  const exercises = allExercises(training.custom)
  const lifts = exercises.filter((e) => mains.has(e.id)).flatMap((exercise): Lift[] => {
    const history = historyOf(exercise.id, training.sessions)
    const best = (a: string, b: string) => bestSet(exercise, history.filter((h) => h.date >= a && h.date <= b).flatMap((h) => h.sets))
    const now = best(from, to)
    return now ? [{ exercise, before: best(monthBefore, addDays(from, -1)), now, record: records.has(exercise.id) }] : []
  })
  return {
    from, to, finished,
    sessions: { trained, planned: trained + count('missed') + count('skipped') },
    weight: all.length ? { kg: mean(last.length ? last : all), change: first.length && last.length && daysBetween(from, to) >= MIN_WEIGHT_DAYS - 1 ? mean(last) - mean(first) : null, count: all.length } : null,
    food: eaten.days ? { ...eaten, kcalTarget: calorieTarget(food, profile, to).kcal, proteinTarget: proteinTarget(food, profile, to) } : null,
    sleep: nights.length ? { hours: mean(nights), nights: nights.length } : null,
    checkins: data.checkins.filter((c) => inMonth(addDays(c.week, 6))),
    lifts,
    records: exercises.filter((e) => records.has(e.id) && !mains.has(e.id)),
    scan: pair(usable(until(data.scans)), from),
    tape: pair(until(data.tape), from),
    growth: bodyState({ scans: until(data.scans), tape: until(data.tape), days: food.days, priorities: profile.history.priorities, today: to }).growth
  }
}
