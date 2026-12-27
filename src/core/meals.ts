import type { Food, FoodData, Meal, MealItem, WeekPlan } from '../shared/food'
import type { Profile } from '../shared/profile'
import { mondayOf, weekday } from './dates'
import { allFoods, allMeals, matchFoods } from './foods'
import { calorieTarget, proteinTarget } from './nutrition'

export type Foods = Map<string, Food>
export const foodMap = (foods: Food[]): Foods => new Map(foods.map((f) => [f.id, f]))

export const PROTEIN_PORTION = 30
/** What 30 g of protein costs, or null without a price or without protein. */
export const costPerProtein = (f: Food) => (f.price === null || f.protein <= 0 ? null : (f.price / f.packG) * (PROTEIN_PORTION / f.protein) * 100)

/** Priced foods from cheapest protein up, then the rest in list order. */
export const rankFoods = (foods: Food[]) => foods.toSorted((a, b) => (costPerProtein(a) ?? Infinity) - (costPerProtein(b) ?? Infinity) || 0)

export type Totals = { kcal: number; protein: number; cost: number | null; unpriced: string[] }
/** Amounts for these items. The cost is null as soon as one price is missing. */
export function totals(items: MealItem[], foods: Foods): Totals {
  let [kcal, protein, cost] = [0, 0, 0]
  const unpriced: string[] = []
  for (const { foodId, grams } of items) {
    const f = foods.get(foodId)
    if (!f) continue
    kcal += (f.kcal * grams) / 100
    protein += (f.protein * grams) / 100
    if (f.price === null) unpriced.push(f.name)
    else cost += (f.price * grams) / f.packG
  }
  return { kcal: Math.round(kcal), protein: Math.round(protein), cost: unpriced.length ? null : cost, unpriced }
}

export const scaled = (items: MealItem[], portion: number): MealItem[] => items.map((i) => ({ ...i, grams: Math.max(1, Math.round(i.grams * portion)) }))

/** Everything the food screens need to choose meals: what is allowed, liked, and still open today. */
export function foodState(data: FoodData, profile: Profile, today: string) {
  const list = allFoods(data)
  const foods = foodMap(list)
  const avoided = matchFoods(profile.food.avoids, list, true)
  const liked = matchFoods(profile.food.likes, list, false).ids
  // A meal whose food was deleted can't be checked against the avoided foods, so it isn't offered.
  const meals = allMeals(data).filter((m) => m.items.every((i) => foods.has(i.foodId) && !avoided.ids.has(i.foodId)))
  const target = { kcal: calorieTarget(data, profile, today).kcal, protein: proteinTarget(data, profile, today) }
  const eatenToday = data.logs.filter((l) => l.date === today)
  const eaten = { kcal: eatenToday.reduce((s, l) => s + l.kcal, 0), protein: eatenToday.reduce((s, l) => s + l.protein, 0) }
  const week = data.logs.filter((l) => l.date >= mondayOf(today) && l.date <= today)
  const spentBefore = week.filter((l) => l.date < today).reduce((s, l) => s + (l.cost ?? 0), 0)
  const spentToday = eatenToday.reduce((s, l) => s + (l.cost ?? 0), 0)
  const daysLeft = 7 - weekday(today)
  return {
    list, foods, avoided, liked, meals, target, eaten, eatenToday,
    mealsLeft: Math.max(1, profile.food.mealsPerDay - eatenToday.length),
    spent: spentBefore + spentToday,
    /** What can still be spent today to stay inside the week's budget. */
    budgetToday: (profile.food.weeklyBudget - spentBefore) / daysLeft - spentToday
  }
}
export type FoodState = ReturnType<typeof foodState>

export const PORTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const portionFor = (kcal: number, wanted: number) => PORTIONS.reduce((best, p) => (Math.abs(p * kcal - wanted) < Math.abs(best * kcal - wanted) ? p : best))
export const fitPortion = (meal: Meal, kcal: number, foods: Foods) => portionFor(totals(meal.items, foods).kcal, kcal)
const likedCount = (m: Meal, liked: Set<string>) => m.items.filter((i) => liked.has(i.foodId)).length

export type Suggestion = Totals & { meal: Meal; portion: number; overBudget: boolean; enoughProtein: boolean }

/** Meals that fit what is left today: budget and protein first, then liked foods, then price. */
export function suggestMeals(s: FoodState, count = 6): Suggestion[] {
  const kcalLeft = s.target.kcal - s.eaten.kcal
  if (kcalLeft < 100) return []
  const wanted = { kcal: kcalLeft / s.mealsLeft, protein: Math.max(0, s.target.protein - s.eaten.protein) / s.mealsLeft }
  return s.meals
    .map((meal) => {
      const portion = portionFor(totals(meal.items, s.foods).kcal, wanted.kcal)
      const t = totals(scaled(meal.items, portion), s.foods)
      return { meal, portion, ...t, overBudget: t.cost !== null && t.cost > s.budgetToday, enoughProtein: t.protein >= wanted.protein * 0.8 }
    })
    // Not more than what is left, with a little room.
    .filter((x) => x.kcal <= Math.max(kcalLeft * 1.1, 150))
    .sort((a, b) =>
      Number(a.overBudget) - Number(b.overBudget) || Number(b.enoughProtein) - Number(a.enoughProtein) ||
      likedCount(b.meal, s.liked) - likedCount(a.meal, s.liked) || (a.cost ?? Infinity) - (b.cost ?? Infinity) || b.protein / b.kcal - a.protein / a.kcal || 0
    )
    .slice(0, count)
}

/** Meals from the pantry, fewest missing foods first. Meals with nothing at home are left out. */
export function cookFromPantry(s: FoodState, count = 6): { meal: Meal; missing: string[] }[] {
  return s.meals
    .map((meal) => {
      const missing = meal.items.filter((i) => (s.foods.get(i.foodId)?.pantryG ?? 0) < i.grams).map((i) => s.foods.get(i.foodId)!.name)
      return { meal, missing }
    })
    .filter((x) => x.missing.length < x.meal.items.length)
    .sort((a, b) => a.missing.length - b.missing.length || likedCount(b.meal, s.liked) - likedCount(a.meal, s.liked))
    .slice(0, count)
}

/** Seven days of meals near the targets. Meal prep uses fewer recipes, cooked in bigger batches. */
export function planWeek(s: FoodState, profile: Profile, prep: boolean): WeekPlan {
  const perDay = profile.food.mealsPerDay
  const mains = Math.min(2, Math.max(1, perDay - 1))
  const counts = { breakfast: perDay > 1 ? 1 : 0, main: mains, snack: Math.max(0, perDay - 1 - mains) }
  const recipes = prep ? { breakfast: 1, main: 2, snack: 1 } : { breakfast: 2, main: 5, snack: 2 }
  const share = { breakfast: 1, main: 1.3, snack: 0.7 }
  const unit = s.target.kcal / (counts.breakfast * share.breakfast + counts.main * share.main + counts.snack * share.snack)
  const density = s.target.protein / s.target.kcal

  // Protein powder is optional, so it is only planned for people who already use it.
  const powder = s.liked.has('whey') || (s.foods.get('whey')?.pantryG ?? 0) > 0
  const usable = s.meals.filter((m) => powder || !m.items.some((i) => i.foodId === 'whey'))

  const make = (cheapest: boolean, protein: boolean) => {
    const entries = (['breakfast', 'main', 'snack'] as const).flatMap((slot) => {
      const total = counts[slot] * 7
      if (!total) return []
      const all = usable
        .filter((m) => m.slot === slot)
        .map((meal) => {
          const portion = fitPortion(meal, unit * share[slot], s.foods)
          const t = totals(scaled(meal.items, portion), s.foods)
          return { meal, portion, cost: t.cost ?? Infinity, enough: t.protein / t.kcal >= density * 0.9 }
        })
      const priced = all.filter((x) => x.cost < Infinity)
      const ranked = (cheapest && priced.length ? priced : all)
        .sort((a, b) =>
          (protein ? Number(b.enough) - Number(a.enough) : 0) || (cheapest ? 0 : likedCount(b.meal, s.liked) - likedCount(a.meal, s.liked)) || (a.cost === b.cost ? 0 : a.cost - b.cost)
        )
        .slice(0, Math.min(recipes[slot], total))
      return ranked.map(({ meal, portion }, i) => ({ mealId: meal.id, portion, servings: Math.floor(total / ranked.length) + (i < total % ranked.length ? 1 : 0) }))
    })
    const plan: WeekPlan = { prep, entries }
    // The total is what the shop would charge: whole packs, minus the pantry.
    return { plan, total: groceryList(plan, s).total, protein: totals(weekItems(plan, s), s.foods).protein / 7 }
  }

  const liked = make(false, true)
  if (liked.total <= profile.food.weeklyBudget) return liked.plan
  const cheap = [make(true, false), make(true, true)].filter((x) => x.protein >= s.target.protein * 0.9)
  return [liked, ...cheap].reduce((best, x) => (x.total < best.total ? x : best)).plan
}

/** All ingredients of a week plan together. */
export function weekItems(plan: WeekPlan, s: Pick<FoodState, 'meals'>): MealItem[] {
  const grams = new Map<string, number>()
  for (const e of plan.entries) {
    const meal = s.meals.find((m) => m.id === e.mealId)
    for (const i of meal ? scaled(meal.items, e.portion) : []) grams.set(i.foodId, (grams.get(i.foodId) ?? 0) + i.grams * e.servings)
  }
  return [...grams].map(([foodId, g]) => ({ foodId, grams: g }))
}

export type Grocery = { food: Food; needG: number; packs: number; cost: number | null }
/** What to buy: the week's ingredients minus the pantry, rounded up to whole packs. */
export function groceryList(plan: WeekPlan, s: FoodState): { lines: Grocery[]; total: number; unpriced: number } {
  const lines = weekItems(plan, s).flatMap(({ foodId, grams }) => {
    const food = s.foods.get(foodId)!
    const needG = grams - food.pantryG
    if (needG <= 0) return []
    const packs = Math.ceil(needG / food.packG)
    return [{ food, needG, packs, cost: food.price === null ? null : packs * food.price }]
  })
  return { lines, total: lines.reduce((sum, l) => sum + (l.cost ?? 0), 0), unpriced: lines.filter((l) => l.cost === null).length }
}

export const money = (amount: number, currency: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(amount)
