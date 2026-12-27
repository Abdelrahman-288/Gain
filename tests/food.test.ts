import { describe, expect, test } from 'vitest'
import { addDays } from '../src/core/dates'
import { allFoods, allMeals, FOODS, matchFoods, MEALS } from '../src/core/foods'
import { cookFromPantry, costPerProtein, foodMap, foodState, groceryList, planWeek, rankFoods, suggestMeals, totals, weekItems } from '../src/core/meals'
import { calorieAdvice, calorieTarget, formulaMaintenance, intake, maintenance, proteinTarget, weightTrend } from '../src/core/nutrition'
import { sampleData } from '../src/core/sample'
import { DEFAULT_PREFS, foodSchema, mealSchema, type Day, type FoodData, type MealLog } from '../src/shared/food'
import type { Profile } from '../src/shared/profile'

const TODAY = '2026-03-30' // a Monday
const profile: Profile = {
  about: { birthDate: '1998-03-02', sex: 'male', heightCm: 180, weightKg: 80 },
  goal: { pace: 'middle', success: '' },
  history: { years: 2, lifts: [], routine: '', priorities: [] },
  gym: { equipment: ['Barbell'], smallestPlateKg: 1.25, dumbbellStepKg: 2, days: ['Monday', 'Tuesday', 'Wednesday', 'Friday', 'Saturday'], minutes: 60 },
  injuries: { list: [], avoid: '' },
  food: { likes: '', avoids: '', currency: 'EUR', weeklyBudget: 70, mealsPerDay: 4, cooks: 'yes' }
}
const data = (more: Partial<FoodData> = {}): FoodData => ({ days: [], logs: [], foods: {}, meals: [], targets: [], prefs: DEFAULT_PREFS, ...more })
const day = (date: string, more: Partial<Day> = {}): Day => ({ date, weightKg: null, sleepH: null, ateAll: false, ...more })
/** Weigh-ins every other day over the last 28 days, averaging 80 kg, with this weekly change in percent. */
const weighed = (percent: number, from = 27) =>
  Array.from({ length: from + 1 }, (_, i) => i).filter((i) => i % 2 === 0 || i === from).map((i) => day(addDays(TODAY, i - from), { weightKg: 80 + ((i - from / 2) * 0.8 * percent) / 7 }))
const meal = (date: string, kcal: number, protein: number, n = 0): MealLog => ({ id: `${date}-${n}`, date, name: 'Meal', mealId: null, kcal, protein, cost: null })
const target = (kcal: number, date = addDays(TODAY, -40)) => [{ date, kcal, reason: '' }]

describe('calories', () => {
  test('starting targets', () => {
    // 10*80 + 6.25*180 - 5*28 + 5 = 1790, times 1.55 = 2774.5
    expect(formulaMaintenance(profile, 80, TODAY)).toBeCloseTo(2774.5)
    expect(calorieTarget(data(), profile, TODAY).kcal).toBe(3000)
    expect(proteinTarget(data(), profile, TODAY)).toBe(145)
    expect(proteinTarget(data({ prefs: { ...DEFAULT_PREFS, proteinPerKg: 2.2 } }), profile, TODAY)).toBe(175)
  })
  test('a trend needs 8 weigh-ins that really cover 3 weeks', () => {
    const every = (n: number, step: number) => Array.from({ length: n }, (_, i) => day(addDays(TODAY, -i * step), { weightKg: 80 })).reverse()
    expect(weightTrend(every(7, 4), TODAY)).toBeNull()
    expect(weightTrend(every(20, 1), TODAY)).toBeNull()
    expect(weightTrend(every(21, 1), TODAY)?.percent).toBeCloseTo(0)
    expect(weightTrend(every(8, 3), TODAY)).not.toBeNull()
    expect(weightTrend(every(21, 1), addDays(TODAY, 30))).toBeNull()
  })
  test.each([
    [-0.3, 'change', 300], [0, 'change', 300], [0.09, 'change', 300], [0.1, 'change', 150], [0.24, 'change', 150],
    [0.25, 'fine', 0], [0.4, 'fine', 0], [0.5, 'fine', 0], [0.51, 'change', -150], [0.75, 'change', -150], [0.76, 'change', -300]
  ])('a trend of %f%% a week: %s by %i', (percent, kind, step) => {
    const advice = calorieAdvice(data({ days: weighed(percent), targets: target(3000) }), profile, TODAY, null)
    expect(advice.kind).toBe(kind)
    if (advice.kind === 'change') expect(advice.to).toBe(3000 + step)
  })
  test('at most one change in 3 weeks, and the new trend ignores older weigh-ins', () => {
    const f = (ago: number) => calorieAdvice(data({ days: weighed(0), targets: target(3000, addDays(TODAY, -ago)) }), profile, TODAY, null).kind
    expect([f(0), f(20), f(21)]).toEqual(['wait', 'wait', 'change'])
  })
  test('eating under the target is not a reason to raise it', () => {
    const logs = (kcal: number, days: number) => Array.from({ length: days }, (_, d) => [0, 1, 2, 3].map((n) => meal(addDays(TODAY, -1 - d), kcal / 4, 30, n))).flat()
    const f = (kcal: number, days: number) => calorieAdvice(data({ days: weighed(0), targets: target(3000), logs: logs(kcal, days) }), profile, TODAY, null)
    expect(f(2500, 8)).toMatchObject({ kind: 'reach', short: 500 })
    expect(f(2500, 6).kind).toBe('change')
    expect(f(2900, 8).kind).toBe('change')
  })
  test('never below maintenance, never more than 500 above', () => {
    const d = { days: weighed(0), targets: target(3000) }
    expect(maintenance(data(d), profile, TODAY)).toBeCloseTo(3000, -1)
    // Falling fast on a target already far above the formula: the 25% guard stops it.
    const high = calorieAdvice(data({ days: weighed(-1), targets: target(4000) }), profile, TODAY, null)
    expect(high.kind).toBe('limit')
    const low = calorieAdvice(data({ days: weighed(0.6), targets: target(2100) }), profile, TODAY, null)
    expect(low.kind).toBe('limit')
  })
  test('only complete days count', () => {
    const y = addDays(TODAY, -1)
    const logs = [meal(y, 500, 40), meal(TODAY, 500, 40)]
    expect(intake(data({ logs }), 4, TODAY, 14).days).toBe(0)
    expect(intake(data({ logs, days: [day(y, { ateAll: true })] }), 4, TODAY, 14)).toEqual({ days: 1, kcal: 500, protein: 40 })
    const four = [0, 1, 2, 3].flatMap((n) => [meal(y, 500, 40, n), meal(TODAY, 500, 40, n)])
    expect(intake(data({ logs: four }), 4, TODAY, 14)).toEqual({ days: 1, kcal: 2000, protein: 160 })
  })
})

describe('foods', () => {
  test('the lists are valid, unique and complete', () => {
    for (const f of FOODS) expect(foodSchema.safeParse(f).success, f.id).toBe(true)
    for (const m of MEALS) expect(mealSchema.safeParse(m).success, m.id).toBe(true)
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(FOODS.length)
    expect(new Set(MEALS.map((m) => m.id)).size).toBe(MEALS.length)
    const foods = foodMap(FOODS)
    for (const m of MEALS) for (const i of m.items) expect(foods.has(i.foodId), `${m.id}: ${i.foodId}`).toBe(true)
    // Protein has 4 kcal per gram, so it can never add up to more than the total.
    for (const f of FOODS) expect(f.protein * 4, f.id).toBeLessThanOrEqual(f.kcal * 1.05 + 2)
    for (const m of MEALS) {
      const t = totals(m.items, foods)
      expect(t.kcal, m.id).toBeGreaterThan(150)
      expect(t.kcal, m.id).toBeLessThan(1100)
      if (m.slot === 'main') expect(t.protein, m.id).toBeGreaterThanOrEqual(20)
    }
  })
  const avoids = (text: string) => matchFoods(text, FOODS, true)
  test.each([
    ['nuts', ['almonds', 'peanuts', 'peanut-butter', 'granola']], ["I'm allergic to peanuts", ['peanuts', 'peanut-butter']], ['no almonds', ['almonds', 'granola']],
    ['lactose', ['milk-whole', 'greek-yoghurt-0', 'whey', 'cheddar']], ['Milk products', ['milk-semi', 'feta']], ["I don't eat pork", ['pork-loin', 'ham', 'bacon']],
    ['gluten-free', ['oats', 'pasta', 'soy-sauce', 'couscous']], ['seafood', ['prawns', 'salmon']], ['meat', ['chicken-breast', 'lamb-leg', 'beef-mince']],
    ['vegetarian', ['chicken-breast', 'cod', 'prawns']], ['vegan', ['eggs', 'honey', 'milk-whole', 'salmon']], ['eggs', ['eggs', 'egg-white', 'noodles', 'mayonnaise']],
    ['soya', ['tofu', 'soy-sauce', 'edamame']], ['tomatoes', ['tomatoes', 'tomatoes-canned', 'tomato-paste']], ['sesame', ['tahini', 'hummus']], ['Mushroom, liver', ['mushrooms', 'beef-liver']]
  ])('avoiding "%s"', (text, expected) => {
    const { ids, unknown } = avoids(text)
    for (const id of expected) expect(ids.has(id), id).toBe(true)
    expect(unknown).toEqual([])
  })
  test('avoiding one food leaves the others, and unknown words are reported', () => {
    expect(avoids('chicken').ids.has('beef-mince')).toBe(false)
    expect(avoids('chicken').ids.has('turkey-breast')).toBe(false)
    expect(avoids('nothing').ids.size).toBe(0)
    expect(avoids('nothing').unknown).toEqual([])
    expect(avoids('pork, durian and rice').unknown).toEqual(['durian'])
  })
  test('own foods get groups from their name, and changes keep the rest', () => {
    const foods = allFoods(data({ foods: { own1: { name: 'Protein yogurt', kcal: 70, protein: 10, packG: 200 }, eggs: { price: 3 } } }))
    expect(foods.find((f) => f.id === 'own1')!.groups).toContain('dairy')
    expect(foods.find((f) => f.id === 'eggs')).toMatchObject({ price: 3, protein: 12.6 })
  })
  test('no suggestion ever contains an avoided food', () => {
    for (const avoid of ['nuts', 'dairy', 'pork', 'gluten', 'vegan', 'eggs, fish']) {
      const s = foodState(data({ foods: { 'chicken-breast': { pantryG: 5000 }, rice: { pantryG: 5000 } } }), { ...profile, food: { ...profile.food, avoids: avoid } }, TODAY)
      const shown = [...suggestMeals(s, 99), ...cookFromPantry(s, 99)].map((x) => x.meal).concat(planWeek(s, profile, false).entries.map((e) => MEALS.find((m) => m.id === e.mealId)!))
      expect(shown.length, avoid).toBeGreaterThan(5)
      for (const m of shown) for (const i of m.items) expect(s.avoided.ids.has(i.foodId), `${avoid}: ${m.name}`).toBe(false)
    }
  })
})

describe('prices, meals and groceries', () => {
  const prices = { eggs: { price: 3 }, 'chicken-breast': { price: 5 }, rice: { price: 2, pantryG: 100 }, broccoli: { price: 1.5 }, 'olive-oil': { price: 9 } }
  test('ranked by cost per 30 g of protein, and again when a price changes', () => {
    const foods = foodMap(allFoods(data({ foods: prices })))
    // 3 per 600 g with 12.6 g per 100 g: 30 g of protein is 238 g of eggs.
    expect(costPerProtein(foods.get('eggs')!)).toBeCloseTo(1.19, 2)
    expect(costPerProtein(foods.get('tofu')!)).toBeNull()
    const order = (f: FoodData['foods']) => rankFoods(allFoods(data({ foods: f }))).slice(0, 3).map((x) => x.id)
    expect(order(prices)).toEqual(['rice', 'eggs', 'chicken-breast'])
    expect(order({ ...prices, 'chicken-breast': { price: 2 } })).toEqual(['chicken-breast', 'rice', 'eggs'])
  })
  test('a cost is only shown when every price is known', () => {
    const foods = foodMap(allFoods(data({ foods: prices })))
    const items = MEALS.find((m) => m.id === 'chicken-rice')!.items
    expect(totals(items, foods).cost).toBeCloseTo(1.8 + 0.18 + 0.45 + 0.1)
    expect(totals([...items, { foodId: 'salmon', grams: 100 }], foods)).toMatchObject({ cost: null, unpriced: ['Salmon'] })
  })
  test('suggestions fit what is left, liked foods first, then nothing once the target is reached', () => {
    const liked = foodState(data(), { ...profile, food: { ...profile.food, likes: 'Salmon and potatoes' } }, TODAY)
    const [first] = suggestMeals(liked)
    expect(first!.meal.id).toBe('salmon-potatoes')
    expect(first!.kcal).toBeGreaterThan(500)
    expect(first!.kcal).toBeLessThan(1000)
    expect(suggestMeals(foodState(data({ logs: [meal(TODAY, 2950, 150)] }), profile, TODAY))).toEqual([])
    for (const s of suggestMeals(foodState(data({ logs: [meal(TODAY, 2600, 100)] }), profile, TODAY), 99)) expect(s.kcal).toBeLessThanOrEqual(440)
  })
  test('meals over the budget come last', () => {
    const all = Object.fromEntries(FOODS.map((f) => [f.id, { price: f.id === 'salmon' ? 500 : 1 }]))
    const list = suggestMeals(foodState(data({ foods: all }), { ...profile, food: { ...profile.food, likes: 'salmon' } }, TODAY), 99)
    expect(list.at(-1)).toMatchObject({ overBudget: true, meal: { id: 'salmon-potatoes' } })
    expect(list[0]!.overBudget).toBe(false)
  })
  test('cook from the pantry: fewest missing first', () => {
    const at = (pantryG: number) => ({ pantryG })
    const s = foodState(data({ foods: { 'chicken-breast': at(500), rice: at(500), broccoli: at(500), 'olive-oil': at(500) } }), profile, TODAY)
    const list = cookFromPantry(s)
    expect(list[0]).toMatchObject({ meal: { id: 'chicken-rice' }, missing: [] })
    expect(list[1]!.missing.length).toBeGreaterThan(0)
    expect(cookFromPantry(foodState(data(), profile, TODAY))).toEqual([])
  })
  test.each([1, 2, 3, 4, 6, 8])('a week with %i meals a day comes near the target', (mealsPerDay) => {
    const p = { ...profile, food: { ...profile.food, mealsPerDay } }
    const s = foodState(data(), p, TODAY)
    for (const prep of [false, true]) {
      const plan = planWeek(s, p, prep)
      expect(plan.entries.reduce((n, e) => n + e.servings, 0)).toBe(mealsPerDay * 7)
      const t = totals(weekItems(plan, s), s.foods)
      // One or two meals can't hold 3000 kcal at a sensible portion.
      if (mealsPerDay > 2) {
        expect(t.kcal / 7 / 3000).toBeGreaterThan(0.85)
        expect(t.kcal / 7 / 3000).toBeLessThan(1.15)
        expect(t.protein / 7).toBeGreaterThan(145 * 0.85)
      }
    }
    expect(planWeek(s, p, true).entries.length).toBeLessThanOrEqual(planWeek(s, p, false).entries.length)
  })
  test('groceries: minus the pantry, rounded up to packs, missing prices counted', () => {
    const s = foodState(data({ foods: prices }), profile, TODAY)
    const { lines, total, unpriced } = groceryList({ prep: false, entries: [{ mealId: 'chicken-rice', portion: 1, servings: 3 }] }, s)
    const line = (id: string) => lines.find((l) => l.food.id === id)!
    expect(line('chicken-breast')).toMatchObject({ needG: 540, packs: 2, cost: 10 })
    expect(line('rice')).toMatchObject({ needG: 170, packs: 1, cost: 2 })
    expect(total).toBe(10 + 2 + 1.5 + 9)
    expect(unpriced).toBe(0)
    expect(groceryList({ prep: false, entries: [{ mealId: 'gone', portion: 1, servings: 3 }] }, s).lines).toEqual([])
  })
  test('a tight budget picks cheaper meals', () => {
    const all = Object.fromEntries(FOODS.map((f) => [f.id, { price: ['salmon', 'beef-steak'].includes(f.id) ? 30 : 1 }]))
    const p = (weeklyBudget: number) => ({ ...profile, food: { ...profile.food, weeklyBudget, likes: 'salmon, steak' } })
    const cost = (budget: number) => {
      const s = foodState(data({ foods: all }), p(budget), TODAY)
      return totals(weekItems(planWeek(s, p(budget), false), s), s.foods).cost!
    }
    expect(cost(20)).toBeLessThan(cost(10_000))
  })
  test('the sample week stays inside its budget, even with some prices missing', () => {
    const { profile: p, food } = sampleData(TODAY)
    const s = foodState(food, p, TODAY)
    for (const prep of [false, true]) {
      const plan = planWeek(s, p, prep)
      const { total } = groceryList(plan, s)
      expect(plan.entries.some((e) => e.mealId === 'whey-shake')).toBe(false)
      expect(totals(weekItems(plan, s), s.foods).protein / 7).toBeGreaterThan(s.target.protein * 0.9)
      expect(total).toBeLessThanOrEqual(p.food.weeklyBudget)
    }
  })
  test('own meals can use own foods', () => {
    const own = { id: 'm1', name: 'My bowl', slot: 'main' as const, minutes: 5, steps: '', items: [{ foodId: 'gone', grams: 100 }] }
    expect(allMeals(data({ meals: [own] }))).toHaveLength(MEALS.length + 1)
    expect(foodState(data({ meals: [own] }), profile, TODAY).meals.some((m) => m.id === 'm1')).toBe(false)
  })
})
