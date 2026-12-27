import type { DatabaseSync } from 'node:sqlite'
import { toDate } from '../core/dates'
import { sampleData } from '../core/sample'
import { addTarget, logMeal, saveBlock, saveCheckin, saveDay, saveFood, saveFoodPrefs, saveProfile, saveSession } from './store'

export function fillWithSample(db: DatabaseSync, today = toDate(new Date())): void {
  const { profile, training, food, checkins } = sampleData(today)
  // Every save waits for the disk. For made-up data that is hundreds of needless waits.
  db.exec('PRAGMA synchronous = OFF')
  for (const b of training.blocks) saveBlock(db, b, training.changes.find((c) => c.date === b.createdOn) ?? null)
  for (const s of training.sessions) saveSession(db, { session: s, pains: [], aliases: {} })
  for (const d of food.days) saveDay(db, d)
  for (const l of food.logs) logMeal(db, l, [])
  for (const [id, change] of Object.entries(food.foods)) saveFood(db, id, change)
  for (const t of food.targets) addTarget(db, t)
  saveFoodPrefs(db, food.prefs)
  for (const c of checkins) saveCheckin(db, c)
  // Last, because a missing profile is what triggers filling.
  saveProfile(db, profile)
  db.exec('PRAGMA synchronous = FULL')
}
