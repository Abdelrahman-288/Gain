import type { Profile } from '../shared/profile'
import { BLOCK_WEEKS, type Block, type BodyArea, type Entry, type Item, type Muscle, type Pain, type Session, type SetLog } from '../shared/training'
import { daysBetween } from './dates'
import { isBodyweight, type Exercise } from './exercises'
import { matchExercise } from './notes'
import { choices, muscleSets, setsInWeek, swapExercise, TARGET_ZONE, weekOf } from './plan'

/** Estimated one-rep max (Epley formula). */
export const e1rm = (s: SetLog) => (s.reps === 1 ? s.weightKg : s.weightKg * (1 + s.reps / 30))
const weightFor = (max: number, reps: number) => max / (1 + reps / 30)

export type Past = { date: string; light: boolean; sets: SetLog[]; effort: Entry['effort'] }

/** Everything logged for one exercise, oldest first. */
export const historyOf = (exerciseId: string, sessions: Session[]): Past[] =>
  sessions
    .flatMap((s) => {
      const entries = s.entries.filter((e) => e.exerciseId === exerciseId)
      if (!entries.length) return []
      return [{ date: s.date, light: s.light, sets: entries.flatMap((e) => e.sets), effort: entries.find((e) => e.effort)?.effort ?? null }]
    })
    .sort((a, b) => a.date.localeCompare(b.date))

/** The smallest weight that can be added, in kg. */
export function stepFor(e: Exercise, profile: Profile): number {
  if (e.kind === 'barbell' || e.kind === 'bodyweight') return profile.gym.smallestPlateKg * 2
  if (e.kind === 'dumbbell') return profile.gym.dumbbellStepKg
  // shortcut: stacks are assumed to be marked in kg, so targets in lb look uneven. Ask for the step per machine if lb is used.
  return e.kind === 'machine' ? 5 : 2.5
}
const roundDown = (kg: number, step: number) => Math.max(step, Math.floor(kg / step + 1e-6) * step)

const topWeight = (sets: SetLog[]) => Math.max(...sets.map((s) => s.weightKg))
const repsAt = (sets: SetLog[], kg: number) => sets.filter((s) => s.weightKg === kg).map((s) => s.reps)
const repeat = (reps: number, sets: number) => Array.from({ length: sets }, () => reps)

export type Target = { weightKg: number | null; reps: number[]; why: string; action: 'start' | 'up' | 'reps' | 'keep' | 'light' | 'hold' }
type Context = { profile: Profile; sets: number; light: boolean; hold?: boolean }

/** What to do next time, by double progression. `history` must only hold sessions before that day. */
export function nextTarget(item: Item, e: Exercise, history: Past[], { profile, sets, light, hold = false }: Context): Target {
  const step = stepFor(e, profile)
  const { repMin, repMax } = item
  const last = history.findLast((h) => !h.light)

  if (light) {
    const base = last ? topWeight(last.sets) : null
    const weightKg = base === null ? null : e.kind === 'reps' || base === 0 ? base : roundDown(base * 0.9, step)
    return { weightKg, reps: repeat(repMin, sets), action: 'light', why: 'Light week: about half the sets and 90% of the weight, so you recover.' }
  }

  if (!last) {
    if (isBodyweight(e)) return { weightKg: 0, reps: repeat(repMin, sets), action: 'start', why: 'First time. Stop with about 2 reps left.' }
    const known = profile.history.lifts.filter((l) => l.reps && matchExercise(l.name, [e])?.sure)
    const best = Math.max(0, ...known.map((l) => e1rm(l)))
    // Two reps in reserve.
    if (best > 0) return { weightKg: roundDown(weightFor(best, repMin + 2), step), reps: repeat(repMin, sets), action: 'start', why: 'Worked out from your best lift, with about 2 reps to spare.' }
    return { weightKg: null, reps: repeat(repMin, sets), action: 'start', why: `Find a weight you could lift about ${repMin + 2} times, and stop at ${repMin}.` }
  }

  const weight = topWeight(last.sets)
  const reps = repsAt(last.sets, weight)

  // After a change of rep range, start from an estimate instead of the old weight.
  if (item.since > last.date && !isBodyweight(e) && (Math.min(...reps) > repMax || Math.max(...reps) < repMin)) {
    const best = Math.max(...last.sets.map(e1rm))
    return { weightKg: roundDown(weightFor(best, repMin + 2), step), reps: repeat(repMin, sets), action: 'start', why: `New rep range of ${repMin}-${repMax}. Estimated from your last session.` }
  }
  if (hold) {
    return { weightKg: weight, reps: repeat(repMin, sets), action: 'hold', why: 'You reported pain in an area this loads, so no increase. Swap it or stop if it hurts.' }
  }
  if (last.effort === 'failed' || Math.min(...reps) < repMin) {
    return { weightKg: weight, reps: repeat(repMin, sets), action: 'keep', why: `Reps were missed last time. Same weight, aim for ${repMin} on every set.` }
  }
  const enough = reps.length * 2 >= last.sets.length
  if (enough && reps.every((r) => r >= repMax)) {
    if (e.kind === 'reps') return { weightKg: weight, reps: repeat(Math.min(100, Math.min(...reps) + 1), sets), action: 'up', why: 'Top of the range reached. Keep adding reps, or choose a harder version.' }
    return { weightKg: weight + step, reps: repeat(repMin, sets), action: 'up', why: `You reached ${repMax} reps on every set, so the weight goes up.` }
  }
  const aim = Array.from({ length: sets }, (_, i) => Math.min(repMax, reps[i] ?? Math.min(...reps)))
  if (last.effort === 'easy') return { weightKg: weight, reps: aim.map((r) => Math.min(repMax, r + 1)), action: 'reps', why: 'It felt easy. Same weight, one more rep on every set.' }
  const lowest = aim.indexOf(Math.min(...aim))
  aim[lowest] = Math.min(repMax, aim[lowest]! + 1)
  return { weightKg: weight, reps: aim, action: 'reps', why: 'Same weight, one more rep than last time.' }
}

/** How many sessions in a row brought no more weight and no more reps. Light weeks and sessions before `since` don't count. */
export function stalledFor(history: Past[], since: string): number {
  let best: Past | null = null
  let count = 0
  for (const h of history.filter((x) => !x.light && x.date >= since)) {
    if (best) {
      const [w, bw] = [topWeight(h.sets), topWeight(best.sets)]
      const [r, br] = [repsAt(h.sets, w), repsAt(best.sets, bw)]
      // Compare the same number of sets, so an extra set isn't mistaken for progress.
      const n = Math.min(r.length, br.length)
      const sum = (x: number[]) => x.slice(0, n).reduce((a, b) => a + b, 0)
      if (w <= bw && !(w === bw && sum(r) > sum(br))) {
        count++
        continue
      }
    }
    best = h
    count = 0
  }
  return count
}

export const STALL_SESSIONS = 3
export type Fix =
  | { kind: 'light'; week: number; what: string; why: string }
  | { kind: 'set'; exerciseId: string; what: string; why: string }
  | { kind: 'swap'; exerciseId: string; to: string; what: string; why: string }
  | { kind: 'extra'; muscle: Muscle; block: Block; what: string; why: string }
  | { kind: 'range'; exerciseId: string; repMin: number; repMax: number; what: string; why: string }

/** Suggested fixes for stalled exercises in the block. */
export function suggestFixes(block: Block, sessions: Session[], profile: Profile, exercises: Exercise[], today: string, poorSleep = false): Fix[] {
  const week = weekOf(block, today)
  if (week > BLOCK_WEEKS) return []
  const items = [...new Map(block.days.flatMap((d) => d.items).map((i) => [i.exerciseId, i])).values()]
  const stalled = items.filter((i) => stalledFor(historyOf(i.exerciseId, sessions), i.since) >= STALL_SESSIONS)
  if (stalled.length >= 3 || (poorSleep && stalled.length)) {
    const next = week + 1
    if (block.lightWeeks.includes(week) || block.lightWeeks.includes(next) || next > BLOCK_WEEKS) return []
    return [{ kind: 'light', week: next, what: 'Make next week a light week', why: stalled.length >= 3 ? `${stalled.length} exercises have stalled at the same time, which usually means you need recovery.` : 'A lift has stalled and you sleep under 6 hours, so recovery comes first.' }]
  }
  const planned = muscleSets(setsInWeek(block, week, exercises).flat(), exercises)
  return stalled.flatMap((i): Fix[] => {
    const e = exercises.find((x) => x.id === i.exerciseId)
    if (!e) return []
    const why = `${e.name} hasn't moved for ${STALL_SESSIONS} sessions.`
    const dayFull = block.days.some((d) => d.items.some((x) => x.exerciseId === e.id) && d.items.reduce((n, x) => n + x.sets, 0) >= block.setsPerSession)
    if ((planned[e.muscle] ?? 0) < TARGET_ZONE[0] && i.sets < 5 && !dayFull) {
      return [{ kind: 'set', exerciseId: e.id, what: `Add a set of ${e.name}`, why: `${why} You plan fewer than ${TARGET_ZONE[0]} weekly sets for ${e.muscle.toLowerCase()}.` }]
    }
    if (!i.main) {
      const inUse = new Set(items.map((x) => x.exerciseId))
      const to = choices(i.slot, profile, exercises).find((c) => !c.risky && !inUse.has(c.exercise.id))?.exercise
      if (to) return [{ kind: 'swap', exerciseId: e.id, to: to.id, what: `Swap ${e.name} for ${to.name}`, why }]
    }
    const higher = i.repMin <= e.repMin
    const [repMin, repMax] = higher ? [e.repMin + 3, e.repMax + 4] : [e.repMin, e.repMax]
    return [{ kind: 'range', exerciseId: e.id, repMin, repMax, what: `Do ${e.name} for ${repMin}-${repMax} reps`, why }]
  })
}

/** Swaps for exercises that load an area with recent pain. */
export function painFixes(block: Block, pains: Pain[], profile: Profile, exercises: Exercise[], today: string): Fix[] {
  const sore = new Set(painStatus(pains, today).map((p) => p.area))
  const items = [...new Map(block.days.flatMap((d) => d.items).map((i) => [i.exerciseId, i])).values()]
  const inUse = new Set(items.map((i) => i.exerciseId))
  return items.flatMap((i): Fix[] => {
    const e = exercises.find((x) => x.id === i.exerciseId)
    const area = e?.loads.find((a) => sore.has(a))
    if (!e || !area) return []
    const to = choices(i.slot, profile, exercises).find((c) => !c.risky && !inUse.has(c.exercise.id) && !c.exercise.loads.some((a) => sore.has(a)))?.exercise
    if (!to) return []
    inUse.add(to.id)
    return [{ kind: 'swap', exerciseId: e.id, to: to.id, what: `Swap ${e.name} for ${to.name}`, why: `You reported ${area.toLowerCase()} pain, and ${e.name} loads that area.` }]
  })
}

/** `from` is the first day the change can affect, see changeStart. */
export function applyFix(block: Block, fix: Fix, from: string, exercises: Exercise[]): Block {
  if (fix.kind === 'extra') return fix.block
  if (fix.kind === 'light') return { ...block, lightWeeks: [...block.lightWeeks, fix.week].sort() }
  if (fix.kind === 'swap') return swapExercise(block, fix.exerciseId, exercises.find((e) => e.id === fix.to)!, from)
  let added = false
  return {
    ...block,
    days: block.days.map((d) => ({
      ...d,
      items: d.items.map((i) => {
        if (i.exerciseId !== fix.exerciseId) return i
        if (fix.kind === 'range') return { ...i, repMin: fix.repMin, repMax: fix.repMax, since: from }
        const more = added ? 0 : 1
        added = true
        return { ...i, sets: i.sets + more, since: from }
      })
    }))
  }
}

/** Warm-up sets before the first heavy lift. */
export function warmUp(weightKg: number, e: Exercise, profile: Profile): SetLog[] {
  if (e.kind !== 'barbell' && e.kind !== 'dumbbell' && e.kind !== 'machine') return []
  const step = stepFor(e, profile)
  const bar = e.kind === 'barbell' ? 20 : 0
  const out: SetLog[] = bar && weightKg > bar ? [{ weightKg: bar, reps: 10 }] : []
  for (const [part, reps] of [[0.5, 5], [0.7, 3], [0.85, 1]] as const) {
    const kg = Math.round((weightKg * part) / step) * step
    const before = out.at(-1)?.weightKg ?? 0
    if (kg > bar && kg < weightKg && kg - before >= Math.max(step, weightKg * 0.1)) out.push({ weightKg: kg, reps })
  }
  return out
}

export type PainStatus = { area: BodyArea; side: Pain['side']; seeDoctor: boolean }
const PAIN_ACTIVE_DAYS = 14

/** Areas reported in the last 14 days, and whether it is time to see someone. */
export function painStatus(pains: Pain[], today: string): PainStatus[] {
  const groups = new Map<string, Pain[]>()
  for (const p of pains.filter((x) => x.date <= today)) {
    const key = `${p.area}|${p.side}`
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  return [...groups.values()].flatMap((list) => {
    const sorted = list.sort((a, b) => a.date.localeCompare(b.date))
    const last = sorted.at(-1)!
    if (daysBetween(last.date, today) > PAIN_ACTIVE_DAYS) return []
    // Reports more than two weeks apart are separate episodes.
    let start = last.date
    for (const p of sorted.toReversed()) if (daysBetween(p.date, start) <= PAIN_ACTIVE_DAYS) start = p.date
    const recentWorst = Math.max(...sorted.filter((p) => p.date >= start).map((p) => p.severity))
    return [{ area: last.area, side: last.side, seeDoctor: recentWorst >= 7 || daysBetween(start, last.date) >= 14 }]
  })
}

export type PlanRow = { exercise: Exercise; now: number | null; weeks: { week: number; kg: number | null }[]; light: number | null; nextBlock: number | null; months3: [number, number] | null; basis: string }

/** Weekly strength gain as a fraction: the user's own rate once there is enough data, otherwise cautious for their experience. */
export function weeklyRate(history: Past[], years: number, today: string): { rate: number; own: boolean } {
  const usual = years < 1 ? 0.01 : years < 3 ? 0.005 : 0.0025
  const recent = history.filter((h) => !h.light && daysBetween(h.date, today) <= 56)
  const first = recent[0]
  if (!first || recent.length < 4 || daysBetween(first.date, recent.at(-1)!.date) < 21) return { rate: usual, own: false }
  const points = recent.map((h) => ({ x: daysBetween(first.date, h.date) / 7, y: Math.max(...h.sets.map(e1rm)) }))
  const mean = (f: (p: { x: number; y: number }) => number) => points.reduce((s, p) => s + f(p), 0) / points.length
  const [mx, my] = [mean((p) => p.x), mean((p) => p.y)]
  const slope = mean((p) => (p.x - mx) * (p.y - my)) / mean((p) => (p.x - mx) ** 2)
  return { rate: my > 0 ? Math.min(Math.max(slope / my, 0), usual * 2) : usual, own: true }
}

export function weightsPlan(block: Block, sessions: Session[], profile: Profile, exercises: Exercise[], today: string, targets: Map<string, Target>): PlanRow[] {
  const week = Math.min(weekOf(block, today), BLOCK_WEEKS)
  const mains = [...new Set(block.days.flatMap((d) => d.items.filter((i) => i.main).map((i) => i.exerciseId)))]
  return mains.flatMap((id) => {
    const exercise = exercises.find((e) => e.id === id)
    if (!exercise || exercise.kind === 'reps') return []
    const step = stepFor(exercise, profile)
    const { rate, own } = weeklyRate(historyOf(id, sessions), profile.history.years, today)
    const target = targets.get(id)
    const now = target?.weightKg ?? null
    // In a light week the target is lowered, so project from the last normal weight.
    const last = historyOf(id, sessions).findLast((h) => !h.light)
    const base = target?.action === 'light' && last ? topWeight(last.sets) : now
    const at = (weeks: number, r = rate) => (base === null ? null : base === 0 ? 0 : Math.max(base, base + Math.floor((base * r * weeks) / step + 1e-6) * step))
    const normal = Array.from({ length: BLOCK_WEEKS }, (_, i) => i + 1).filter((w) => w > week && !block.lightWeeks.includes(w))
    const peak = at(BLOCK_WEEKS - week)
    return [{
      exercise, now,
      weeks: normal.map((w) => ({ week: w, kg: at(w - week) })),
      light: peak === null ? null : peak === 0 ? 0 : roundDown(peak * 0.9, step),
      nextBlock: at(BLOCK_WEEKS - week + 1),
      months3: base ? [at(13, rate / 2)!, at(13)!] as [number, number] : null,
      basis: own ? 'your own progress' : 'typical for your experience'
    }]
  })
}
