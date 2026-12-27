import { z } from 'zod'

const date = z.iso.date('Check the date.')
const id = z.string().min(1).max(100)
const grams = z.number().min(0).max(100_000)

/** One day's quick entry. Everything may be left empty. */
export const daySchema = z.object({
  date,
  weightKg: z.number().min(35, 'Check the weight: it should be at least 35 kg.').max(250, 'Check the weight: it should be at most 250 kg.').nullable(),
  sleepH: z.number().min(0).max(24, 'Check the hours of sleep.').nullable(),
  /** The user said everything eaten that day is logged. */
  ateAll: z.boolean()
})
export type Day = z.infer<typeof daySchema>

export const GROUPS = ['dairy', 'gluten', 'egg', 'nuts', 'peanut', 'fish', 'shellfish', 'soy', 'sesame', 'pork', 'beef', 'poultry', 'lamb', 'honey'] as const
export type Group = (typeof GROUPS)[number]

/** Nutrition is per 100 g as bought (raw or dry). */
export const foodSchema = z.object({
  id,
  name: z.string().trim().min(2, 'Name the food.').max(80),
  kcal: z.number().min(0).max(900, 'Check the calories: they are per 100 g, so at most 900.'),
  protein: z.number().min(0).max(100, 'Check the protein: it is per 100 g, so at most 100.'),
  groups: z.array(z.enum(GROUPS)),
  packG: z.number().min(1, 'Check the pack size.').max(100_000),
  price: z.number().min(0).max(100_000_000).nullable(),
  pantryG: grams
})
export type Food = z.infer<typeof foodSchema>
/** Only what the user changed about a built-in food, or a whole food of their own. */
export const foodChangeSchema = foodSchema.partial().omit({ id: true })
export type FoodChange = z.infer<typeof foodChangeSchema>

export const itemSchema = z.object({ foodId: id, grams: grams.min(1) })
export type MealItem = z.infer<typeof itemSchema>
export const SLOTS = ['breakfast', 'main', 'snack'] as const
export const mealSchema = z.object({
  id,
  name: z.string().trim().min(2, 'Name the meal.').max(80),
  slot: z.enum(SLOTS),
  minutes: z.number().int().min(0).max(600),
  items: z.array(itemSchema).min(1, 'Add at least one food.').max(30),
  steps: z.string().max(2000)
})
export type Meal = z.infer<typeof mealSchema>

export const mealLogSchema = z.object({
  id,
  date,
  name: z.string().trim().min(1, 'Name it.').max(120),
  mealId: id.nullable(),
  kcal: z.number().min(0).max(10_000, 'Check the calories.'),
  protein: z.number().min(0).max(1000, 'Check the protein.'),
  cost: z.number().min(0).nullable()
})
export type MealLog = z.infer<typeof mealLogSchema>

export const targetSchema = z.object({ date, kcal: z.number().int().min(1000).max(8000), reason: z.string().max(500) })
export type CalorieTarget = z.infer<typeof targetSchema>

export const weekPlanSchema = z.object({
  prep: z.boolean(),
  entries: z.array(z.object({ mealId: id, portion: z.number().min(0.25).max(4), servings: z.number().int().min(1).max(60) })).max(40)
})
export type WeekPlan = z.infer<typeof weekPlanSchema>

export const foodPrefsSchema = z.object({ usual: z.array(id).max(50), week: weekPlanSchema.nullable(), proteinPerKg: z.number().min(1.6).max(2.2) })
export type FoodPrefs = z.infer<typeof foodPrefsSchema>
export const DEFAULT_PREFS: FoodPrefs = { usual: [], week: null, proteinPerKg: 1.8 }

export type FoodData = {
  days: Day[]
  logs: MealLog[]
  /** Changes and own foods by id. */
  foods: Record<string, FoodChange>
  meals: Meal[]
  targets: CalorieTarget[]
  prefs: FoodPrefs
}
