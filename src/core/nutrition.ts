import type { CalorieTarget, Day, FoodData, MealLog } from '../shared/food'
import { ageOn, type Profile } from '../shared/profile'
import { addDays, daysBetween, niceDate } from './dates'
import type { Waist } from './growth'

const KCAL_PER_KG = 7700
const START_SURPLUS = 250
const MAX_SURPLUS = 500
const WINDOW_DAYS = 28
const MIN_WEIGH_INS = 8
/** First to last weigh-in, so they really cover 3 weeks. */
const MIN_SPAN_DAYS = 20
const WAIT_DAYS = 21

const round50 = (n: number) => Math.round(n / 50) * 50
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length

type Weighed = Day & { weightKg: number }
export const weighIns = (days: Day[], from: string, to: string) => days.filter((d): d is Weighed => d.weightKg !== null && d.date >= from && d.date <= to)

/** Average of the last 7 days, or the latest weigh-in, or the weight from the profile. */
export function bodyWeight(days: Day[], profile: Profile, today: string): number {
  const week = weighIns(days, addDays(today, -6), today)
  return week.length ? mean(week.map((d) => d.weightKg)) : (weighIns(days, '0000', today).at(-1)?.weightKg ?? profile.about.weightKg)
}

export type Trend = { kgPerWeek: number; percent: number; count: number; line: (date: string) => number }

/** The slope of the weigh-ins in the last 28 days, or null when there are too few to trust. */
export function weightTrend(days: Day[], today: string, since = '0000'): Trend | null {
  const start = addDays(today, 1 - WINDOW_DAYS)
  const points = weighIns(days, since > start ? since : start, today)
  const first = points[0]
  if (!first || points.length < MIN_WEIGH_INS || daysBetween(first.date, points.at(-1)!.date) < MIN_SPAN_DAYS) return null
  const x = points.map((p) => daysBetween(first.date, p.date))
  const y = points.map((p) => p.weightKg)
  const [mx, my] = [mean(x), mean(y)]
  const slope = x.reduce((s, v, i) => s + (v - mx) * (y[i]! - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0)
  return { kgPerWeek: slope * 7, percent: (slope * 700) / my, count: points.length, line: (date) => my + slope * (daysBetween(first.date, date) - mx) }
}

/** Average calories and protein over the days that were logged completely. Today only counts once it is marked as complete. */
export function intake(food: FoodData, mealsPerDay: number, today: string, window: number): { days: number; kcal: number; protein: number } {
  const byDate = new Map<string, MealLog[]>()
  for (const l of food.logs) if (l.date > addDays(today, -window) && l.date <= today) byDate.set(l.date, [...(byDate.get(l.date) ?? []), l])
  const all = new Set(food.days.filter((d) => d.ateAll).map((d) => d.date))
  const full = [...byDate].filter(([date, logs]) => all.has(date) || (date < today && logs.length >= mealsPerDay)).map(([, logs]) => logs)
  const average = (f: (l: MealLog) => number) => (full.length ? full.flat().reduce((s, l) => s + f(l), 0) / full.length : 0)
  return { days: full.length, kcal: average((l) => l.kcal), protein: average((l) => l.protein) }
}

/** Calories that keep weight steady by formula (Mifflin-St Jeor with an activity factor for the training days). */
export function formulaMaintenance(profile: Profile, weightKg: number, today: string): number {
  const { sex, heightCm, birthDate } = profile.about
  const rest = 10 * weightKg + 6.25 * heightCm - 5 * ageOn(birthDate, new Date(`${today}T12:00:00`)) + (sex === 'male' ? 5 : -161)
  const days = profile.gym.days.length
  return rest * (days <= 3 ? 1.45 : days <= 5 ? 1.55 : 1.65)
}

export function calorieTarget(food: FoodData, profile: Profile, today: string): CalorieTarget & { first: boolean } {
  const last = food.targets.at(-1)
  if (last) return { ...last, first: false }
  return {
    first: true,
    date: food.days[0]?.date ?? today,
    kcal: round50(formulaMaintenance(profile, profile.about.weightKg, today) + START_SURPLUS),
    reason: `About ${round50(formulaMaintenance(profile, profile.about.weightKg, today))} kcal to stay the same weight, plus ${START_SURPLUS} to grow. It adjusts once your weight trend is known.`
  }
}

export const proteinTarget = (food: FoodData, profile: Profile, today: string) =>
  Math.round((food.prefs.proteinPerKg * bodyWeight(food.days, profile, today)) / 5) * 5

/** Maintenance from what really happened, kept within 25% of the formula in case the food log is off. */
export function maintenance(food: FoodData, profile: Profile, today: string): number {
  const formula = formulaMaintenance(profile, bodyWeight(food.days, profile, today), today)
  const target = calorieTarget(food, profile, today)
  const trend = weightTrend(food.days, today, target.first ? undefined : target.date)
  if (!trend) return formula
  const eaten = intake(food, profile.food.mealsPerDay, today, WINDOW_DAYS)
  const real = (eaten.days >= 14 ? eaten.kcal : target.kcal) - (trend.kgPerWeek * KCAL_PER_KG) / 7
  return Math.min(formula * 1.25, Math.max(formula * 0.75, real))
}

export type CalorieAdvice =
  | { kind: 'unknown'; text: string }
  | { kind: 'wait'; until: string; text: string }
  | { kind: 'fine'; trend: Trend; text: string }
  /** The target is fine but not reached. */
  | { kind: 'reach'; trend: Trend; short: number; text: string }
  /** The waist grows but the limbs don't, and weight already rises slowly: no more food. */
  | { kind: 'hold'; trend: Trend; text: string }
  | { kind: 'limit'; trend: Trend; text: string }
  | { kind: 'change'; trend: Trend; to: number; text: string }

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`

/** What the weight trend says about calories, and the waist if scans or a tape measured it. */
export function calorieAdvice(food: FoodData, profile: Profile, today: string, waist: Waist | null): CalorieAdvice {
  const target = calorieTarget(food, profile, today)
  const trend = weightTrend(food.days, today, target.first ? undefined : target.date)
  if (!target.first && daysBetween(target.date, today) < WAIT_DAYS) {
    const until = addDays(target.date, WAIT_DAYS)
    return { kind: 'wait', until, text: `You changed to ${target.kcal} kcal on ${niceDate(target.date)}. It takes 3 weeks to show, so wait until ${niceDate(until)}.` }
  }
  if (!trend) {
    const have = weighIns(food.days, addDays(today, 1 - WINDOW_DAYS), today).length
    return { kind: 'unknown', text: `Needs at least ${MIN_WEIGH_INS} weigh-ins across 3 weeks. You have ${have} in the last 4 weeks.` }
  }
  // Rounded first, so what is shown and what is decided always agree.
  const p = Math.round(trend.percent * 100) / 100
  const pace = `${signed(p)}% a week`
  // Measured after the last change, or it would be counted against you twice. Losing weight always means eating more.
  const belly = waist && (target.first || waist.to > target.date) && p >= -0.1 ? `Your waist grew ${waist.cm.toFixed(1)} cm since ${niceDate(waist.from)}, but your arms and legs didn't really grow.` : null
  if (belly && p < 0.25) return { kind: 'hold', trend, text: `${belly} So keep ${target.kcal} kcal for now, although your weight only changes ${pace}. Check protein and training first, and measure again in 4 weeks.` }
  if (!belly && p >= 0.25 && p <= 0.5) return { kind: 'fine', trend, text: `Your weight is going up ${pace}. That is the range you want.` }
  const eaten = intake(food, profile.food.mealsPerDay, today, 14)
  if (p < 0.25 && eaten.days >= 7 && eaten.kcal < target.kcal - 150) {
    const short = round50(target.kcal - eaten.kcal)
    return { kind: 'reach', trend, short, text: `Your weight trend is ${pace}. You eat about ${round50(eaten.kcal)} kcal, but your target is ${target.kcal}. Add about ${short} kcal a day to reach it.` }
  }
  const step = p < 0.1 ? 300 : p < 0.25 ? 150 : p <= 0.75 ? -150 : -300
  const stay = maintenance(food, profile, today)
  const to = round50(Math.min(stay + MAX_SURPLUS, Math.max(stay, target.kcal + step)))
  // The limits may allow less than the full step, but never a step the other way.
  if (Math.sign(to - target.kcal) !== Math.sign(step)) {
    if (belly) return { kind: 'hold', trend, text: `${belly} ${target.kcal} kcal is already about what you need to stay the same weight, so don't go lower. Check protein and training, and measure again in 4 weeks.` }
    return { kind: 'limit', trend, text: `Your weight trend is ${pace}, but ${target.kcal} kcal is already at the safe limit. Log every meal for 2 weeks, so the target can be worked out from what you really eat.` }
  }
  if (belly) return { kind: 'change', trend, to, text: `${belly} That's more fat than you want. Eat about ${target.kcal - to} kcal less a day: ${to} instead of ${target.kcal}. Aim for a weight gain of about 0.25% a week.` }
  const how = p < 0.1 ? (p < -0.1 ? 'falling' : 'flat') : p < 0.25 ? 'rising too slowly' : 'rising faster than muscle can grow'
  return { kind: 'change', trend, to, text: `Your weight is ${how} (${pace}). Eat about ${Math.abs(to - target.kcal)} kcal ${step > 0 ? 'more' : 'less'} a day: ${to} instead of ${target.kcal}.` }
}

