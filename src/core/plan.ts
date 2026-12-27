import { DAYS, type Profile } from '../shared/profile'
import { BLOCK_WEEKS, type Block, type Item, type Muscle, type Session, type Split } from '../shared/training'
import { addDays, daysBetween, mondayOf } from './dates'
import type { Exercise } from './exercises'
import { matchExercise } from './notes'

export const MAX_WEEKLY_SETS = 20
export const TARGET_ZONE = [10, 20] as const
const MINUTES_PER_SET = 3
const MAX_SETS_PER_EXERCISE = 5
/** A lagging muscle may go one higher, or its extra sets would vanish in the last hard weeks. */
const maxSets = (e: Exercise, extra: Block['extra']) => MAX_SETS_PER_EXERCISE + (extra?.[e.muscle] ? 1 : 0)

/** Slots per training day, most important first. A star marks a main lift, which stays the same between blocks. */
const TEMPLATES: Record<Split, { name: string; slots: string }[]> = {
  full: [
    { name: 'Full body A', slots: '*squat, *press, *row, leg curl, side raise, biceps, calves' },
    { name: 'Full body B', slots: '*hinge, *shoulder press, *pulldown, quads, fly, triceps, abs' },
    { name: 'Full body C', slots: '*squat, *incline, *row, leg curl, rear delt, biceps, triceps' }
  ],
  'upper-lower': [
    { name: 'Upper A', slots: '*press, *row, *shoulder press, *pulldown, side raise, biceps, triceps' },
    { name: 'Lower A', slots: '*squat, *hinge, leg curl, quads, calves, abs' },
    { name: 'Upper B', slots: '*incline, *pulldown, *row, fly, side raise, triceps, biceps' },
    { name: 'Lower B', slots: '*hinge, *squat, quads, leg curl, calves, abs' }
  ],
  'ppl-ul': [
    { name: 'Push', slots: '*press, *shoulder press, fly, side raise, triceps, triceps' },
    { name: 'Pull', slots: '*pulldown, *row, rear delt, biceps, biceps' },
    { name: 'Legs', slots: '*squat, *hinge, quads, leg curl, calves, abs' },
    { name: 'Upper', slots: '*incline, *row, *pulldown, side raise, biceps, triceps' },
    { name: 'Lower', slots: '*hinge, *squat, leg curl, quads, calves, abs' }
  ],
  ppl: [
    { name: 'Push A', slots: '*press, *shoulder press, fly, side raise, triceps' },
    { name: 'Pull A', slots: '*pulldown, *row, rear delt, biceps' },
    { name: 'Legs A', slots: '*squat, *hinge, quads, leg curl, calves, abs' },
    { name: 'Push B', slots: '*incline, *shoulder press, side raise, triceps, fly' },
    { name: 'Pull B', slots: '*row, *pulldown, biceps, rear delt' },
    { name: 'Legs B', slots: '*hinge, *squat, leg curl, quads, calves, abs' }
  ]
}

export const SPLIT_INFO: Record<Split, { name: string; days: number; about: string }> = {
  full: { name: 'Full body', days: 3, about: 'Every muscle three times a week. Good when you have few days.' },
  'upper-lower': { name: 'Upper / Lower', days: 4, about: 'Every muscle twice a week, with rest days in between.' },
  'ppl-ul': { name: 'Push / Pull / Legs + Upper / Lower', days: 5, about: 'Every muscle twice a week, with room for arms and shoulders.' },
  ppl: { name: 'Push / Pull / Legs', days: 6, about: 'Every muscle twice a week in shorter sessions. Leaves one rest day.' }
}

export function recommendSplit(profile: Profile): { split: Split; why: string } {
  const n = profile.gym.days.length
  const split: Split = n <= 3 ? 'full' : n === 4 ? 'upper-lower' : n === 5 ? 'ppl-ul' : 'ppl'
  return { split, why: `You can train ${n} days a week.` }
}

/** What the user says they do now, in sets per muscle per week. */
export const START_SETS = { low: 8, middle: 10, high: 13, unsure: 10 } as const

const BIG = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings'] as const

/** Starting sets for the next block from what was really done, or null with fewer than 3 normal weeks logged. */
export function startSetsFrom(block: Block, sessions: Session[], exercises: Exercise[]): number | null {
  const done = sessions.filter((s) => s.status === 'trained' && !s.light && s.date >= block.startDate && !isOver(block, s.date))
  const weeks = new Set(done.map((s) => weekOf(block, s.date))).size
  if (weeks < 3) return null
  const sets = muscleSets(done.flatMap((s) => s.entries.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets.length }))), exercises)
  const average = BIG.reduce((sum, m) => sum + (sets[m] ?? 0), 0) / BIG.length / weeks
  return Math.min(START_SETS.high, Math.max(START_SETS.low, Math.round(average)))
}

function weeklyTargets(start: number, priorities: readonly Muscle[]): Partial<Record<Muscle, number>> {
  const t: Partial<Record<Muscle, number>> = { Calves: Math.max(6, start - 2), Abs: 6 }
  for (const m of BIG) t[m] = start
  for (const m of priorities) t[m] = Math.min(MAX_WEEKLY_SETS, (t[m] ?? start - 3) + 3)
  return t
}

const byId = (exercises: Exercise[]) => new Map(exercises.map((e) => [e.id, e]))

/** Weekly sets per muscle. A direct set counts 1, a helping muscle 0.5. */
export function muscleSets(items: { exerciseId: string; sets: number }[], exercises: Exercise[]): Partial<Record<Muscle, number>> {
  const map = byId(exercises)
  const total: Partial<Record<Muscle, number>> = {}
  for (const { exerciseId, sets } of items) {
    const e = map.get(exerciseId)
    if (!e) continue
    total[e.muscle] = (total[e.muscle] ?? 0) + sets
    for (const m of e.also) total[m] = (total[m] ?? 0) + sets / 2
  }
  return total
}

type Counted = { exerciseId: string; sets: number }

/** Adds sets one at a time to the muscle furthest below its target, within the time and per-muscle limits. */
function fill<T extends Counted>(days: T[][], targets: Partial<Record<Muscle, number>>, perSession: number, exercises: Exercise[], extra?: Block['extra']): T[][] {
  const map = byId(exercises)
  const out = days.map((d) => d.map((i) => ({ ...i })))
  for (;;) {
    const now = muscleSets(out.flat(), exercises)
    const short = (Object.entries(targets) as [Muscle, number][])
      .map(([m, target]) => ({ m, gap: target - (now[m] ?? 0) }))
      .filter((x) => x.gap > 0)
      .sort((a, b) => b.gap - a.gap)
    const next = short
      .map(({ m }) =>
        out
          .filter((d) => d.reduce((sum, i) => sum + i.sets, 0) < perSession)
          .flat()
          .filter((i) => {
            const e = map.get(i.exerciseId)
            const helped = e ? [...e.also.map((x) => [x, 0.5] as const), [e.muscle, 1] as const] : []
            return e?.muscle === m && i.sets < maxSets(e, extra) && helped.every(([x, add]) => (now[x] ?? 0) + add <= MAX_WEEKLY_SETS)
          })
          .sort((a, b) => a.sets - b.sets)[0]
      )
      .find(Boolean)
    if (!next) return out
    next.sets++
  }
}

/** Items per day with their sets for one week: slowly rising, and about half in a light week. */
export function setsInWeek(block: Block, week: number, exercises: Exercise[]): Item[][] {
  const light = block.lightWeeks.includes(week)
  const extra = Math.floor((Math.min(light ? week - 1 : week, BLOCK_WEEKS - 1) - 1) / 2)
  const targets = Object.fromEntries(Object.entries(block.targets).map(([m, n]) => [m, Math.min(MAX_WEEKLY_SETS, n + Math.max(0, extra))]))
  const days = fill(block.days.map((d) => d.items), extra > 0 ? targets : {}, block.setsPerSession, exercises, block.extra)
  return light ? days.map((d) => d.map((i) => ({ ...i, sets: Math.ceil(i.sets / 2) }))) : days
}

export type Choice = { exercise: Exercise; risky: boolean }

/** Exercises for a slot that the gym allows, with ones that load an injured area last. */
export function choices(slot: string, profile: Profile, exercises: Exercise[]): Choice[] {
  const avoid = new Set(
    profile.injuries.avoid.split(/[,;\n]+/).flatMap((name) => {
      const m = matchExercise(name, exercises)
      return m?.sure ? [m.id] : []
    })
  )
  const hurt = new Set(profile.injuries.list.map((i) => i.area))
  return exercises
    .filter((e) => e.slot === slot && !avoid.has(e.id) && (e.needs === null || profile.gym.equipment.includes(e.needs)))
    .map((exercise) => ({ exercise, risky: exercise.loads.some((a) => hurt.has(a)) }))
    .sort((a, b) => Number(a.risky) - Number(b.risky))
}

/** The best-spread weekdays for n sessions, using available days first. */
export function spreadDays(n: number, available: number[]): number[] {
  let best: number[] = []
  let bestScore = -Infinity
  for (let mask = 0; mask < 128; mask++) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => mask & (1 << d))
    if (days.length !== n) continue
    const gaps = days.map((d, i) => (i ? d - days[i - 1]! : d + 7 - days.at(-1)!))
    const score = days.filter((d) => available.includes(d)).length * 100 - gaps.reduce((s, g) => s + g * g, 0)
    if (score > bestScore) [best, bestScore] = [days, score]
  }
  return best
}

export function buildBlock(opts: { profile: Profile; split: Split; today: string; number: number; startSets: number; exercises: Exercise[]; id: string; previous?: Block; /** Muscles that lag, see growth.ts. */ lagging?: Muscle[] }): Block {
  const { profile, split, today, number, startSets, exercises, id, previous, lagging = [] } = opts
  const perSession = Math.max(4, Math.floor(profile.gym.minutes / MINUTES_PER_SET))
  const template = TEMPLATES[split]
  const weekdays = spreadDays(template.length, profile.gym.days.map((d) => DAYS.indexOf(d)))
  const known = new Set(profile.history.lifts.flatMap((l) => matchExercise(l.name, exercises)?.id ?? []))
  const timesUsed = new Map<string, number>()
  const priorities = [...new Set([...profile.history.priorities, ...lagging])]
  const extraSlots: Partial<Record<Muscle, string>> = { Glutes: 'glutes', Forearms: 'forearms', Abs: 'abs', Calves: 'calves' }

  const days = template.map((day, dayIndex) => {
    const slots = day.slots.split(', ')
    // Muscles without their own place in the template get one, twice a week.
    for (const m of priorities) {
      const slot = extraSlots[m]
      const has = template.filter((d) => d.slots.includes(slot ?? '-')).length
      if (slot && has < 2 && !slots.includes(slot) && dayIndex % 2 === (template.length > 3 ? 1 : 0)) slots.push(slot)
    }
    const used = new Set<string>()
    const items: Item[] = []
    for (const raw of slots) {
      const main = raw.startsWith('*')
      const slot = raw.replace('*', '')
      const all = choices(slot, profile, exercises)
      const safe = all.filter((c) => !c.risky)
      const pool = (safe.length ? safe : all).map((c) => c.exercise)
      // Main lifts the user already does come first.
      if (main) pool.sort((a, b) => Number(known.has(b.id)) - Number(known.has(a.id)))
      if (!pool.length) continue
      const nth = timesUsed.get(slot) ?? 0
      timesUsed.set(slot, nth + 1)
      const offset = main ? nth : nth + number - 1
      const pick = pool.map((_, k) => pool[(offset + k) % pool.length]!).find((e) => !used.has(e.id))
      if (!pick) continue
      used.add(pick.id)
      // An unchanged exercise keeps its stall count.
      const same = previous?.days.flatMap((d) => d.items).find((i) => i.exerciseId === pick.id && i.repMin === pick.repMin && i.repMax === pick.repMax)
      items.push({ exerciseId: pick.id, slot, main, repMin: pick.repMin, repMax: pick.repMax, sets: 2, since: same?.since ?? today })
    }
    // Two sets each must fit the session, so short sessions lose exercises from the end, wanted muscles last.
    const map = byId(exercises)
    while (items.length * 2 > perSession) {
      const drop = items.findLastIndex((i) => !i.main && !priorities.includes(map.get(i.exerciseId)!.muscle))
      items.splice(drop >= 0 ? drop : items.length - 1, 1)
    }
    return { name: day.name, weekday: weekdays[dayIndex]!, items }
  })

  const targets = weeklyTargets(startSets, profile.history.priorities)
  for (const m of lagging) targets[m] = Math.min(MAX_WEEKLY_SETS, (targets[m] ?? startSets - 3) + EXTRA_SETS)
  const filled = fill(days.map((d) => d.items), targets, perSession, exercises)
  return {
    id, number, split, startDate: mondayOf(today), createdOn: today, setsPerSession: perSession, targets, lightWeeks: [BLOCK_WEEKS],
    ...(lagging.length ? { extra: Object.fromEntries(lagging.map((m) => [m, EXTRA_SETS])) } : {}),
    days: days.map((d, i) => ({ ...d, items: filled[i]! })).filter((d) => d.items.length)
  }
}

/** What a lagging muscle gets on top, per week. */
export const EXTRA_SETS = 2

/** Adds weekly sets for one muscle. In a full session, a muscle that is neither wanted nor lagging gives up a set. null = no room. */
export function moreSets(block: Block, muscle: Muscle, opts: { priorities: readonly Muscle[]; exercises: Exercise[]; sore: ReadonlySet<string>; from: string }): { block: Block; added: number } | null {
  const map = byId(opts.exercises)
  const days = block.days.map((d) => ({ ...d, items: d.items.map((i) => ({ ...i })) }))
  const targets = { ...block.targets }
  const keep = new Set<Muscle>([...opts.priorities, ...(Object.keys(block.extra ?? {}) as Muscle[]), muscle])
  let added = 0
  for (; added < EXTRA_SETS; added++) {
    const now = muscleSets(days.flatMap((d) => d.items), opts.exercises)
    const best = days.flatMap((d) => {
      const full = d.items.reduce((n, i) => n + i.sets, 0) >= block.setsPerSession
      const giver = d.items
        .filter((i) => i.sets > 1 && map.has(i.exerciseId) && !keep.has(map.get(i.exerciseId)!.muscle))
        .sort((a, b) => now[map.get(b.exerciseId)!.muscle]! - now[map.get(a.exerciseId)!.muscle]!)[0]
      if (full && !giver) return []
      return d.items.flatMap((item) => {
        const e = map.get(item.exerciseId)
        if (e?.muscle !== muscle || item.sets > MAX_SETS_PER_EXERCISE || e.loads.some((a) => opts.sore.has(a))) return []
        if ((now[muscle] ?? 0) >= MAX_WEEKLY_SETS || e.also.some((m) => (now[m] ?? 0) >= MAX_WEEKLY_SETS)) return []
        return [{ item, giver: full ? giver! : null }]
      })
    }).sort((a, b) => Number(!!a.giver) - Number(!!b.giver) || a.item.sets - b.item.sets)[0]
    if (!best) break
    best.item.sets++
    best.item.since = opts.from
    if (best.giver) {
      best.giver.sets--
      best.giver.since = opts.from
      const from = map.get(best.giver.exerciseId)!.muscle
      // Otherwise the rising weeks would take the set back.
      targets[from] = Math.max(1, (targets[from] ?? now[from]!) - 1)
    }
    targets[muscle] = Math.min(MAX_WEEKLY_SETS, (targets[muscle] ?? now[muscle]!) + 1)
  }
  return added ? { block: { ...block, days, targets, extra: { ...block.extra, [muscle]: added } }, added } : null
}

/** The latest block that had started by this date. */
export const blockOn = (blocks: Block[], date: string) => blocks.filter((b) => b.startDate <= date).at(-1) ?? null
/** 1 to 8 inside the block; higher once it is over. */
export const weekOf = (block: Block, date: string) => Math.floor(daysBetween(block.startDate, date) / 7) + 1
export const isOver = (block: Block, date: string) => weekOf(block, date) > BLOCK_WEEKS
export const dateOf = (block: Block, week: number, weekday: number) => addDays(block.startDate, (week - 1) * 7 + weekday)

/** Moves a session to another weekday. If that day is taken, the two swap. */
export function moveDay(block: Block, day: number, to: number): Block {
  const from = block.days[day]!.weekday
  return { ...block, days: block.days.map((d, i) => (i === day ? { ...d, weekday: to } : d.weekday === to ? { ...d, weekday: from } : d)) }
}

/** The first day a change can affect: a session already logged today was done the old way. */
export const changeStart = (sessions: Session[], today: string) => (sessions.some((s) => s.date === today && s.status === 'trained') ? addDays(today, 1) : today)

/** Replaces one exercise wherever it appears in the block, except on days that already have the new one. */
export function swapExercise(block: Block, from: string, to: Exercise, today: string): Block {
  return {
    ...block,
    days: block.days.map((d) =>
      d.items.some((i) => i.exerciseId === to.id)
        ? d
        : { ...d, items: d.items.map((i) => (i.exerciseId === from ? { ...i, exerciseId: to.id, repMin: to.repMin, repMax: to.repMax, since: today } : i)) }
    )
  }
}

export const findExercise = (exercises: Exercise[], id: string) => exercises.find((e) => e.id === id)
