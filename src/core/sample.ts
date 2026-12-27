import type { FoodData } from '../shared/food'
import type { Profile } from '../shared/profile'
import type { Session, Training } from '../shared/training'
import type { Checkin } from '../shared/progress'
import { checkinWeek, toCheckin, weekVerdict } from './checkin'
import { addDays, mondayOf } from './dates'
import { LIBRARY } from './exercises'
import { allFoods, MEALS } from './foods'
import { foodMap, scaled, totals } from './meals'
import { DEFAULT_PREFS } from '../shared/food'
import { buildBlock } from './plan'
import { dayRows, plannedDay } from './views'

/** Repeatable "random" numbers from 0 to 1, so the sample is always the same. */
function dice(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
}

const PRICES: Record<string, number> = {
  'chicken-breast': 5.5, eggs: 3.2, rice: 2.1, oats: 1.4, pasta: 1.2, 'milk-semi': 1.1, 'greek-yoghurt-0': 2.4, 'tuna-canned': 1.6, lentils: 1.7, potatoes: 2.6,
  'beef-mince-lean': 6.2, 'bread-whole': 1.9, banana: 1.8, broccoli: 1.7, 'olive-oil': 9.5, 'peanut-butter': 2.9, 'tomatoes-canned': 0.8, onion: 1.2, salmon: 6.9, whey: 24
}

/** 14 weeks of made-up training and 16 of food, in the middle of the second block. The story: lifts go up, but weight has been flat for the last 4 weeks. */
export function sampleData(today: string): { profile: Profile; training: Training; food: FoodData; checkins: Checkin[] } {
  const roll = dice(7)
  const profile: Profile = {
    about: { birthDate: '1999-05-14', sex: 'male', heightCm: 179, weightKg: 74 },
    goal: { pace: 'middle', success: 'Fill out my T-shirts by summer' },
    history: { years: 2, lifts: [{ name: 'Bench press', weightKg: 60, reps: 8 }, { name: 'Squat', weightKg: 80, reps: 8 }], routine: '', priorities: ['Chest', 'Shoulders'] },
    gym: { equipment: ['Barbell', 'Dumbbells', 'Cables', 'Machines', 'Pull-up bar'], smallestPlateKg: 1.25, dumbbellStepKg: 2, days: ['Monday', 'Tuesday', 'Wednesday', 'Friday', 'Saturday'], minutes: 60 },
    injuries: { list: [], avoid: '' },
    food: { likes: 'Chicken, rice, eggs, yoghurt', avoids: 'Pork, mushrooms', currency: 'EUR', weeklyBudget: 65, mealsPerDay: 4, cooks: 'yes' }
  }
  const start = addDays(mondayOf(today), -13 * 7)
  const training: Training = { blocks: [], sessions: [], pains: [], custom: [], aliases: {}, changes: [], draft: null }
  const block = (number: number, from: string) => {
    const previous = training.blocks.at(-1)
    training.blocks.push(buildBlock({ profile, split: 'ppl-ul', today: from, number, startSets: 10, exercises: LIBRARY, id: `sample-${number}`, previous }))
    training.changes.unshift({ date: from, what: `Started block ${number}: Push / Pull / Legs + Upper / Lower`, why: 'You can train 5 days a week.' })
  }
  const first: Record<string, number> = { barbell: 40, dumbbell: 12, machine: 40, cable: 20, bodyweight: 0, reps: 0 }
  for (let date = start; date < today; date = addDays(date, 1)) {
    if (date === start) block(1, date)
    if (date === addDays(start, 56)) block(2, date)
    const current = training.blocks.at(-1)!
    const day = plannedDay(current, date)
    if (day === null) continue
    const base = { date, blockId: current.id, day, light: current.lightWeeks.includes(((Date.parse(date) - Date.parse(current.startDate)) / 604_800_000 + 1) | 0) }
    if (roll() < 0.07) {
      training.sessions.push({ ...base, status: 'skipped', entries: [] })
      continue
    }
    const entries: Session['entries'] = dayRows(current, day, date, training, profile).map(({ exercise, target }) => ({
      exerciseId: exercise.id,
      effort: roll() < 0.2 ? 'hard' : null,
      sets: target.reps.map((reps) => ({ weightKg: target.weightKg ?? first[exercise.kind]!, reps: Math.max(3, reps + (roll() < 0.12 ? -1 : roll() < 0.35 ? 1 : 0)) }))
    }))
    training.sessions.push({ ...base, status: 'trained', entries })
  }

  const food: FoodData = {
    days: [], logs: [], meals: [], targets: [],
    foods: Object.fromEntries(Object.entries(PRICES).map(([id, price]) => [id, { price, pantryG: ['rice', 'oats', 'eggs', 'pasta', 'olive-oil'].includes(id) ? 600 : 0 }])),
    prefs: { ...DEFAULT_PREFS, usual: ['oats-yoghurt', 'chicken-rice', 'tuna-pasta', 'shake'] }
  }
  const foods = foodMap(allFoods(food))
  // Own dice: how many rolls the training took depends on the weekday, and the story shouldn't.
  const dish = dice(11)
  for (let i = 0; i < 16 * 7; i++) {
    const date = addDays(today, i - 16 * 7)
    // Up for 12 weeks, then flat.
    const trend = 74 + Math.min(i, 84) * 0.034
    const weight = dish() < 0.85 ? Math.round((trend + (dish() - 0.5) * 1.1) * 10) / 10 : null
    food.days.push({ date, weightKg: weight, sleepH: dish() < 0.9 ? Math.round((6.7 + dish() * 1.6) * 2) / 2 : null, ateAll: false })
    if (dish() < 0.2) continue
    for (const [n, id] of ['oats-yoghurt', dish() < 0.5 ? 'chicken-rice' : 'bolognese', dish() < 0.5 ? 'tuna-pasta' : 'chicken-pasta', dish() < 0.5 ? 'shake' : 'yoghurt-fruit'].entries()) {
      const meal = MEALS.find((m) => m.id === id)!
      const { kcal, protein, cost } = totals(scaled(meal.items, 1.25), foods)
      food.logs.push({ id: `${date}-${n}`, date, name: meal.name, mealId: id, kcal, protein, cost })
    }
  }
  // The latest week has no check-in yet, so that screen has something to do.
  const checkins = [7, 6, 5, 4, 3, 2].map((n) => {
    const week = addDays(checkinWeek(today), -7 * (n - 1))
    return toCheckin(weekVerdict({ training, food, profile, today }, week), week, addDays(week, 6), food.days)
  })
  return { profile, training, food, checkins }
}
