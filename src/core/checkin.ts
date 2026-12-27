import type { Day, FoodData } from '../shared/food'
import type { Profile } from '../shared/profile'
import type { Checkin } from '../shared/progress'
import type { Scan, Tape } from '../shared/scan'
import type { Training } from '../shared/training'
import { addDays, mondayOf, weekday } from './dates'
import { bodyState } from './growth'
import { weighIns } from './nutrition'
import { verdict, type Verdict } from './verdict'

/** The week a check-in is about: this week from Friday on, before that still the last one. */
export const checkinWeek = (today: string) => (weekday(today) >= 4 ? mondayOf(today) : addDays(mondayOf(today), -7))

/** Average weight of one week, from Monday to Sunday. */
export function weekWeight(days: Day[], monday: string): { kg: number; count: number } | null {
  const list = weighIns(days, monday, addDays(monday, 6))
  return list.length ? { kg: list.reduce((s, d) => s + d.weightKg, 0) / list.length, count: list.length } : null
}

/** True from Sunday until Thursday, while that week has no check-in. */
export const checkinDue = (checkins: Checkin[], today: string, firstDay: string | undefined) => {
  const week = checkinWeek(today)
  return (weekday(today) === 6 || weekday(today) < 4) && firstDay !== undefined && firstDay <= addDays(week, 6) && !checkins.some((c) => c.week === week)
}

/** Muscle changes slowly, and a scan is only accurate to about 1 cm. */
const SCAN_EVERY = 28
/** When the next body scan is due. null before the first one. */
export const nextScan = (scans: { date: string }[]) => (scans.length ? addDays(scans.map((s) => s.date).sort().at(-1)!, SCAN_EVERY) : null)

/** The first day anything was planned or logged. */
export const firstDay = ({ training, food }: { training: Training; food: FoodData }) =>
  [...training.blocks.map((b) => b.createdOn), ...training.sessions.map((s) => s.date), ...food.days.map((d) => d.date)].sort()[0]

/** The verdict for one week, without anything logged after it. */
export function weekVerdict({ training, food, profile, today, scans = [], tape = [] }: { training: Training; food: FoodData; profile: Profile; today: string; scans?: Scan[]; tape?: Tape[] }, week: string): Verdict {
  const sunday = addDays(week, 6)
  const until = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date <= sunday)
  return verdict({
    training: { ...training, sessions: until(training.sessions), pains: until(training.pains) },
    food: { ...food, days: until(food.days), logs: until(food.logs), targets: until(food.targets) },
    profile, today: today <= sunday ? today : addDays(sunday, 1),
    body: bodyState({ scans: until(scans), tape: until(tape), days: until(food.days), priorities: profile.history.priorities, today: today <= sunday ? today : sunday })
  })
}

export const toCheckin = (v: Verdict, week: string, today: string, days: Day[]): Checkin => ({
  week, savedOn: today, weightKg: weekWeight(days, week)?.kg ?? null, headline: v.headline, fix: v.fix, sure: v.sure,
  links: v.links.map(({ id, name, severity, value, detail }) => ({ id, name, severity, value, detail }))
})
