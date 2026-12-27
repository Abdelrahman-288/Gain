import type { Profile } from '../shared/profile'
import { BLOCK_WEEKS, type Block, type Item, type Session, type Training } from '../shared/training'
import { addDays, niceDate, weekday } from './dates'
import { allExercises, isBodyweight, type Exercise } from './exercises'
import { MAX_LAGGING, type Growth } from './growth'
import { blockOn, dateOf, isOver, setsInWeek, weekOf, changeStart, moreSets } from './plan'
import { historyOf, nextTarget, painFixes, painStatus, suggestFixes, warmUp, type Fix, type Target } from './progression'
import type { SetLog } from '../shared/training'
import { toDisplay, type Unit } from '../shared/units'

/** After week 8, a block that hasn't been renewed goes on like its last normal week. */
const planWeek = (block: Block, date: string) => (isOver(block, date) ? BLOCK_WEEKS - 1 : Math.max(weekOf(block, date), 1))

/** "62.5 kg", "bodyweight" or "bodyweight + 10 kg". */
export const weightText = (kg: number, e: Exercise, unit: Unit) =>
  isBodyweight(e) ? (kg ? `bodyweight + ${toDisplay(kg, unit)} ${unit}` : 'bodyweight') : `${toDisplay(kg, unit)} ${unit}${e.kind === 'dumbbell' ? ' each' : ''}`
/** "80 kg, 3 sets of 6", or "80 kg × 8, 8, 7" when the sets differ. */
export const targetText = (t: Target, e: Exercise, unit: Unit) => {
  const same = new Set(t.reps).size === 1
  const sets = `${t.reps.length} ${t.reps.length === 1 ? 'set' : 'sets'} of ${t.reps[0]}`
  if (t.weightKg === null) return `${sets}, find your weight`
  return weightText(t.weightKg, e, unit) + (same ? `, ${sets}` : ` × ${t.reps.join(', ')}`)
}

export type Row = { item: Item; exercise: Exercise; target: Target }

/** Targets for one planned day as they stand on a date, using only what was logged before it. */
export function dayRows(block: Block, day: number, date: string, training: Training, profile: Profile): Row[] {
  const exercises = allExercises(training.custom)
  const week = planWeek(block, date)
  const light = block.lightWeeks.includes(week)
  const earlier = training.sessions.filter((s) => s.date < date)
  const sore = new Set(painStatus(training.pains, date).map((p) => p.area))
  return (setsInWeek(block, week, exercises)[day] ?? []).flatMap((item) => {
    const exercise = exercises.find((e) => e.id === item.exerciseId)
    if (!exercise) return []
    const hold = exercise.loads.some((a) => sore.has(a))
    return [{ item, exercise, target: nextTarget(item, exercise, historyOf(exercise.id, earlier), { profile, sets: item.sets, light, hold }) }]
  })
}

/** The planned day for a date, if its weekday has one. */
export function plannedDay(block: Block | null, date: string): number | null {
  if (!block || isOver(block, date) || date < block.createdOn) return null
  const i = block.days.findIndex((d) => d.weekday === weekday(date))
  return i < 0 ? null : i
}

export type Upcoming = { block: Block; day: number; date: string; name: string; light: boolean; rows: Row[]; warmUp: { exercise: Exercise; sets: SetLog[] } | null }

/** The next session that hasn't been logged yet. Null when there is no plan or the block is finished. */
export function nextSession(training: Training, profile: Profile, today: string): Upcoming | null {
  const block = blockOn(training.blocks, today)
  if (!block) return null
  const logged = new Set(training.sessions.map((s) => s.date))
  for (let i = 0; i < 14; i++) {
    const date = addDays(today, i)
    const day = plannedDay(block, date)
    if (day === null || logged.has(date)) continue
    const rows = dayRows(block, day, date, training, profile)
    const heavy = rows.find((r) => r.item.main && r.target.weightKg)
    const sets = heavy ? warmUp(heavy.target.weightKg!, heavy.exercise, profile) : []
    return { block, day, date, name: block.days[day]!.name, light: block.lightWeeks.includes(weekOf(block, date)), rows, warmUp: heavy && sets.length ? { exercise: heavy.exercise, sets } : null }
  }
  return null
}

/** This week's target for every exercise in the block (its next planned day). */
export function currentTargets(block: Block, today: string, training: Training, profile: Profile): Map<string, Target> {
  const week = Math.min(weekOf(block, today), BLOCK_WEEKS)
  const out = new Map<string, Target>()
  block.days.forEach((d, i) => {
    const date = dateOf(block, week, d.weekday)
    for (const r of dayRows(block, i, date < today ? addDays(today, 1) : date, training, profile)) if (!out.has(r.exercise.id)) out.set(r.exercise.id, r.target)
  })
  return out
}

/** Next time's target for everything in a session just saved, planned or not. */
export function afterSession(session: Session, training: Training, profile: Profile, today: string): { exercise: Exercise; target: Target }[] {
  const exercises = allExercises(training.custom)
  const block = blockOn(training.blocks, session.date)
  const week = block ? planWeek(block, addDays(session.date, 7)) : 0
  const planned = block ? setsInWeek(block, week, exercises) : []
  const items = [...(session.day === null ? [] : (planned[session.day] ?? [])), ...planned.flat()]
  const sore = new Set(painStatus(training.pains, today).map((p) => p.area))
  return session.entries.flatMap(({ exerciseId, sets }) => {
    const exercise = exercises.find((e) => e.id === exerciseId)
    if (!exercise) return []
    const item = items.find((i) => i.exerciseId === exerciseId) ?? { exerciseId, slot: exercise.slot, main: false, repMin: exercise.repMin, repMax: exercise.repMax, sets: sets.length, since: session.date }
    const light = block?.lightWeeks.includes(week) ?? false
    return [{ exercise, target: nextTarget(item, exercise, historyOf(exerciseId, training.sessions), { profile, sets: item.sets, light, hold: exercise.loads.some((a) => sore.has(a)) }) }]
  })
}

/** Everything worth changing in the plan now, one suggestion per exercise. */
export function planFixes(training: Training, profile: Profile, today: string, poorSleep = false, growth: Growth | null = null): Fix[] {
  const block = blockOn(training.blocks, today)
  if (!block || isOver(block, today)) return []
  const exercises = allExercises(training.custom)
  const pain = painFixes(block, training.pains, profile, exercises, today)
  const hurt = new Set(pain.map((f) => 'exerciseId' in f && f.exerciseId))
  const stalls = suggestFixes(block, training.sessions, profile, exercises, today, poorSleep)
  const fixes = [...pain, ...stalls.filter((f) => !('exerciseId' in f) || !hurt.has(f.exerciseId))]
  // More work doesn't help someone who isn't recovering.
  if (!growth || poorSleep || stalls.some((f) => f.kind === 'light')) return fixes
  const sore = new Set<string>(painStatus(training.pains, today).map((p) => p.area))
  const room = MAX_LAGGING - Object.keys(block.extra ?? {}).length
  const lagging = growth.muscles.filter((m) => !block.extra?.[m.muscle]).slice(0, Math.max(0, room))
  return [...fixes, ...lagging.flatMap(({ muscle, why }): Fix[] => {
    const more = moreSets(block, muscle, { priorities: [...profile.history.priorities, ...lagging.map((l) => l.muscle)], exercises, sore, from: changeStart(training.sessions, today) })
    return more ? [{ kind: 'extra', muscle, block: more.block, what: `Give your ${muscle.toLowerCase()} ${more.added === 1 ? 'an extra set' : `${more.added} extra sets`} a week`, why }] : []
  })]
}

/** The next session as plain text for the phone. */
export function sessionText(next: Upcoming, unit: Unit): string {
  const warm = next.warmUp && [`Warm-up, ${next.warmUp.exercise.name}: ${next.warmUp.sets.map((s) => `${toDisplay(s.weightKg, unit)}x${s.reps}`).join(', ')} ${unit}`, '']
  return [
    `${next.name}, ${niceDate(next.date)}${next.light ? ' (light week)' : ''}`,
    '',
    ...(warm ?? []),
    ...next.rows.map((r) => `${r.exercise.name}: ${targetText(r.target, r.exercise, unit)}`)
  ].join('\n')
}
