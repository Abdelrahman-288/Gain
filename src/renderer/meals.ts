import type { AppState } from '../shared/api'
import type { FoodPrefs, Meal } from '../shared/food'
import { bodyState } from '../core/growth'
import { scaled, totals, type Foods } from '../core/meals'

/** What scans or tape values say about growth. */
export const bodyOf = (state: AppState, today: string) =>
  bodyState({ scans: state.scans, tape: state.tape, days: state.food.days, priorities: state.profile!.history.priorities, today })

export type Run = (work: () => Promise<void>) => void

// shortcut: removing a logged meal doesn't put it back in the week plan; add that if it annoys.
/** Logs a meal, takes its food out of the pantry, and ticks one portion off the week plan. */
export async function eat(state: AppState, meal: Meal, portion: number, date: string, foods: Foods): Promise<void> {
  const items = scaled(meal.items, portion)
  const { kcal, protein, cost } = totals(items, foods)
  await window.gain.logMeal({ id: crypto.randomUUID(), date, name: portion === 1 ? meal.name : `${meal.name}, ${portion} portions`, mealId: meal.id, kcal, protein, cost }, items)
  const { week } = state.food.prefs
  if (week?.entries.some((e) => e.mealId === meal.id)) {
    await savePrefs(state, { week: { ...week, entries: week.entries.flatMap((e) => (e.mealId !== meal.id ? [e] : e.servings > 1 ? [{ ...e, servings: e.servings - 1 }] : [])) } })
  }
}

export const savePrefs = (state: AppState, part: Partial<FoodPrefs>) => window.gain.saveFoodPrefs({ ...state.food.prefs, ...part })
