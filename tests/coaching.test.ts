import { describe, expect, test } from 'vitest'
import { addDays, weekday } from '../src/core/dates'
import { LIBRARY } from '../src/core/exercises'
import { buildBlock, changeStart, choices, moveDay, muscleSets, recommendSplit, setsInWeek, SPLIT_INFO, spreadDays, startSetsFrom, swapExercise, weekOf } from '../src/core/plan'
import { applyFix, historyOf, nextTarget, painStatus, stalledFor, suggestFixes, warmUp, weeklyRate, weightsPlan, type Past } from '../src/core/progression'
import { afterSession, currentTargets, dayRows, nextSession, planFixes } from '../src/core/views'
import { DAYS, EQUIPMENT, type Profile } from '../src/shared/profile'
import { blockSchema, SPLITS, type Item, type Session, type Training } from '../src/shared/training'

const MONDAY = '2026-01-05'
const profile: Profile = {
  about: { birthDate: '1998-03-02', sex: 'male', heightCm: 180, weightKg: 78 },
  goal: { pace: 'middle', success: '' },
  history: { years: 2, lifts: [{ name: 'bench', weightKg: 80, reps: 8 }], routine: '', priorities: ['Chest'] },
  gym: { equipment: [...EQUIPMENT], smallestPlateKg: 1.25, dumbbellStepKg: 2, days: ['Monday', 'Tuesday', 'Wednesday', 'Friday', 'Saturday'], minutes: 60 },
  injuries: { list: [], avoid: '' },
  food: { likes: '', avoids: '', currency: 'EUR', weeklyBudget: 60, mealsPerDay: 4, cooks: 'yes' }
}
const ex = (id: string) => LIBRARY.find((e) => e.id === id)!
const bench = ex('bench-press')
const item: Item = { exerciseId: 'bench-press', slot: 'press', main: true, repMin: 6, repMax: 10, sets: 3, since: MONDAY }
const past = (reps: number[], weightKg = 60, more: Partial<Past> = {}): Past => ({ date: MONDAY, light: false, effort: null, sets: reps.map((r) => ({ weightKg, reps: r })), ...more })
const ctx = { profile, sets: 3, light: false }
const make = (split = recommendSplit(profile).split, p = profile, number = 1) => buildBlock({ profile: p, split, today: MONDAY, number, startSets: 10, exercises: LIBRARY, id: 'b1' })
const training = (more: Partial<Training>): Training => ({ blocks: [], sessions: [], pains: [], custom: [], aliases: {}, changes: [], draft: null, ...more })
const log = (date: string, exerciseId: string, reps: number[], weightKg: number, more: Partial<Session> = {}): Session => ({
  date, status: 'trained', blockId: 'b1', day: 0, light: false, entries: [{ exerciseId, effort: null, sets: reps.map((r) => ({ weightKg, reps: r })) }], ...more
})

describe('double progression', () => {
  const next = (h: Past[], c = {}) => {
    const t = nextTarget(item, bench, h, { ...ctx, ...c })
    return [t.action, t.weightKg, t.reps.join(' ')]
  }
  test('all sets at the top: add the smallest step', () => expect(next([past([10, 10, 10])])).toEqual(['up', 62.5, '6 6 6']))
  test('one rep short of the top: same weight', () => expect(next([past([10, 10, 9])])).toEqual(['reps', 60, '10 10 10']))
  test('inside the range: one more rep on the weakest set', () => expect(next([past([8, 7, 7])])).toEqual(['reps', 60, '8 8 7']))
  test('exactly the bottom is not a miss', () => expect(next([past([6, 6, 6])])).toEqual(['reps', 60, '7 6 6']))
  test('below the range: keep the weight', () => expect(next([past([8, 7, 5])])).toEqual(['keep', 60, '6 6 6']))
  test('"couldn\'t finish" beats good numbers', () => expect(next([past([10, 10, 10], 60, { effort: 'failed' })])).toEqual(['keep', 60, '6 6 6']))
  test('easy: one more rep on every set', () => expect(next([past([8, 8, 7], 60, { effort: 'easy' })])).toEqual(['reps', 60, '9 9 8']))
  test('one heavy single after lighter sets is not "all sets"', () => {
    const h = past([10, 10], 60)
    h.sets.push({ weightKg: 70, reps: 10 })
    expect(next([h])[0]).toBe('reps')
  })
  test('light weeks: 90%, and ignored afterwards', () => {
    expect(next([past([8, 8, 8])], { light: true })).toEqual(['light', 52.5, '6 6 6'])
    expect(next([past([8, 8, 8]), past([6], 52.5, { light: true })])).toEqual(['reps', 60, '9 8 8'])
  })
  test('pain stops increases', () => expect(next([past([10, 10, 10])], { hold: true })).toEqual(['hold', 60, '6 6 6']))
  test('first time: from the best lift, or honest that it is unknown', () => {
    expect(next([])).toEqual(['start', 80, '6 6 6'])
    expect(nextTarget(item, ex('leg-press'), [], ctx).weightKg).toBeNull()
  })
  test('dumbbells use the dumbbell step; push-ups add reps', () => {
    const db = { ...item, exerciseId: 'dumbbell-bench-press', repMin: 8, repMax: 12 }
    expect(nextTarget(db, ex('dumbbell-bench-press'), [past([12, 12, 12], 24)], ctx).weightKg).toBe(26)
    expect(nextTarget({ ...item, repMin: 10, repMax: 25 }, ex('push-up'), [past([25, 25, 25], 0)], ctx)).toMatchObject({ weightKg: 0, reps: [26, 26, 26] })
  })
})

describe('stalls', () => {
  const run = (...reps: number[][]) => reps.map((r, i) => past(r, 60, { date: addDays(MONDAY, i * 7) }))
  test('counts sessions without progress', () => {
    expect(stalledFor(run([8, 8, 8], [8, 8, 8], [8, 8, 7]), MONDAY)).toBe(2)
    expect(stalledFor(run([8, 8, 8], [8, 8, 8], [8, 8, 7], [8, 8, 8]), MONDAY)).toBe(3)
    expect(stalledFor(run([8, 8, 8], [8, 8, 8], [8, 8, 7], [9, 8, 8]), MONDAY)).toBe(0)
  })
  test('an extra set is not progress, a heavier weight is', () => {
    expect(stalledFor(run([8, 8, 8], [8, 8, 8, 8]), MONDAY)).toBe(1)
    expect(stalledFor([...run([8, 8, 8]), past([6, 6, 6], 62.5, { date: addDays(MONDAY, 7) })], MONDAY)).toBe(0)
  })
  test('light weeks and older sessions are ignored', () => {
    const h = run([8, 8], [8, 8], [8, 8], [8, 8])
    expect(stalledFor(h.map((x, i) => ({ ...x, light: i === 2 })), MONDAY)).toBe(2)
    expect(stalledFor(h, addDays(MONDAY, 14))).toBe(1)
  })
  const block = make()
  const stallAll = (ids: string[]) => [0, 7, 14, 21].map((d) => ({ ...log(addDays(MONDAY, d), ids[0]!, [8, 8], 50), entries: ids.map((exerciseId) => ({ exerciseId, effort: null, sets: [{ weightKg: 50, reps: 8 }] })) }))
  const today = addDays(MONDAY, 22)
  test('main lifts change rep range, accessories get swapped, three at once means a light week', () => {
    const [main] = suggestFixes(block, stallAll(['bench-press']), profile, LIBRARY, today)
    expect(main).toMatchObject({ kind: 'range', repMin: 9, repMax: 14 })
    const accessory = block.days.flatMap((d) => d.items).find((i) => i.slot === 'side raise')!
    const [swap] = suggestFixes(block, stallAll([accessory.exerciseId]), profile, LIBRARY, today)
    expect(swap?.kind).toBe('swap')
    const ids = [...new Set(block.days.flatMap((d) => d.items.map((i) => i.exerciseId)))].slice(0, 3)
    const [light] = suggestFixes(block, stallAll(ids), profile, LIBRARY, today)
    expect(light).toMatchObject({ kind: 'light', week: 5 })
    const changed = applyFix(block, light!, today, LIBRARY)
    expect(changed.lightWeeks).toEqual([5, 8])
    expect(suggestFixes(changed, stallAll(ids), profile, LIBRARY, today)).toEqual([])
    const ranged = applyFix(block, main!, today, LIBRARY)
    expect(suggestFixes(ranged, stallAll(['bench-press']), profile, LIBRARY, today)).toEqual([])
  })
})

describe('plans', () => {
  test('split follows the available days', () => {
    const pick = (n: number) => recommendSplit({ ...profile, gym: { ...profile.gym, days: DAYS.slice(0, n) as Profile['gym']['days'] } }).split
    expect([2, 3, 4, 5, 6, 7].map(pick)).toEqual(['full', 'full', 'upper-lower', 'ppl-ul', 'ppl', 'ppl'])
  })
  test('days are spread out and prefer available ones', () => {
    expect(spreadDays(3, [0, 1, 2, 3, 4])).toEqual([0, 2, 4])
    expect(spreadDays(5, [0, 1, 2, 4, 5])).toEqual([0, 1, 2, 4, 5])
    expect(spreadDays(4, [0, 3])).toEqual(expect.arrayContaining([0, 3]))
  })
  test.each(SPLITS)('%s: valid, within time, and enough sets for every big muscle', (split) => {
    const block = make(split)
    expect(blockSchema.parse(block)).toEqual(block)
    expect(block.days).toHaveLength(SPLIT_INFO[split].days)
    for (let week = 1; week <= 8; week++) {
      const days = setsInWeek(block, week, LIBRARY)
      for (const d of days) expect(d.reduce((n, i) => n + i.sets, 0)).toBeLessThanOrEqual(20)
      const sets = muscleSets(days.flat(), LIBRARY)
      for (const [m, n] of Object.entries(sets)) expect(n, `${m} week ${week}`).toBeLessThanOrEqual(20)
      if (week < 8 && split !== 'full') for (const m of ['Chest', 'Back', 'Shoulders', 'Quads', 'Hamstrings', 'Biceps', 'Triceps'] as const) expect(sets[m], `${m} week ${week}`).toBeGreaterThanOrEqual(10)
      if (week < 8) expect(sets.Chest).toBeGreaterThanOrEqual(10)
    }
    const total = (w: number) => setsInWeek(block, w, LIBRARY).flat().reduce((n, i) => n + i.sets, 0)
    expect(total(7)).toBeGreaterThanOrEqual(total(1))
    for (let w = 2; w <= 7; w++) expect(total(w)).toBeGreaterThanOrEqual(total(w - 1))
    expect(total(8) / total(7)).toBeLessThan(0.7)
  })
  test('main lifts stay and accessories rotate between blocks', () => {
    const [a, b] = [make('ppl-ul'), make('ppl-ul', profile, 2)]
    const ids = (x: typeof a, main: boolean) => x.days.flatMap((d) => d.items.filter((i) => i.main === main).map((i) => i.exerciseId))
    expect(ids(a, true)).toEqual(ids(b, true))
    expect(ids(a, false)).not.toEqual(ids(b, false))
    expect(a.days[0]!.items[0]!.exerciseId).toBe('bench-press')
  })
  test('no equipment, an injury and an avoid list still give a usable plan', () => {
    const bare = make('full', { ...profile, gym: { ...profile.gym, equipment: ['Bands'] } })
    expect(bare.days.every((d) => d.items.length >= 4)).toBe(true)
    const hurt = { ...profile, injuries: { list: [{ area: 'Shoulder' as const, side: 'Left' as const, note: '' }], avoid: 'deadlifts, leg press' } }
    expect(choices('press', hurt, LIBRARY)[0]!.exercise.loads).not.toContain('Shoulder')
    const ids = make('ppl', hurt).days.flatMap((d) => d.items.map((i) => i.exerciseId))
    expect(ids).not.toContain('deadlift')
    expect(ids).not.toContain('leg-press')
    expect(ids).not.toContain('bench-press')
  })
  test('short sessions keep the main lifts', () => {
    const short = make('ppl-ul', { ...profile, gym: { ...profile.gym, minutes: 25 } })
    for (const d of short.days) {
      expect(d.items.reduce((n, i) => n + i.sets, 0)).toBeLessThanOrEqual(8)
      expect(d.items[0]!.main).toBe(true)
    }
  })
  test('priority muscles without a place get one', () => {
    const p = { ...profile, history: { ...profile.history, priorities: ['Forearms' as const, 'Glutes' as const] } }
    for (const split of SPLITS) expect(make(split, p).days.flatMap((d) => d.items).filter((i) => i.slot === 'forearms').length, split).toBeGreaterThanOrEqual(1)
  })
  test('moving onto a taken day swaps; swapping an exercise restarts its history', () => {
    const block = make('ppl-ul')
    const [a, b] = [block.days[0]!.weekday, block.days[1]!.weekday]
    const moved = moveDay(block, 0, b)
    expect([moved.days[0]!.weekday, moved.days[1]!.weekday]).toEqual([b, a])
    const swapped = swapExercise(block, 'bench-press', ex('machine-chest-press'), '2026-02-01')
    expect(swapped.days[0]!.items[0]).toMatchObject({ exerciseId: 'machine-chest-press', repMin: 8, since: '2026-02-01' })
  })
})

test('warm-up climbs and stays below the working weight', () => {
  expect(warmUp(100, bench, profile).map((s) => `${s.weightKg}x${s.reps}`)).toEqual(['20x10', '50x5', '70x3', '85x1'])
  expect(warmUp(20, bench, profile)).toEqual([])
  for (let kg = 22.5; kg < 200; kg += 2.5) {
    const w = warmUp(kg, bench, profile).map((s) => s.weightKg)
    expect(w).toEqual([...new Set(w)].sort((a, b) => a - b))
    expect(Math.max(...w)).toBeLessThan(kg)
  }
})

test('pain: active for two weeks, doctor when it lasts or is severe', () => {
  const p = (date: string, severity = 3) => ({ date, area: 'Knee' as const, side: 'Left' as const, severity, exerciseId: null })
  expect(painStatus([p(MONDAY)], addDays(MONDAY, 14))).toEqual([{ area: 'Knee', side: 'Left', seeDoctor: false }])
  expect(painStatus([p(MONDAY)], addDays(MONDAY, 15))).toEqual([])
  expect(painStatus([p(MONDAY, 7)], MONDAY)[0]!.seeDoctor).toBe(true)
  expect(painStatus([p(MONDAY), p(addDays(MONDAY, 13))], addDays(MONDAY, 13))[0]!.seeDoctor).toBe(false)
  expect(painStatus([p(MONDAY), p(addDays(MONDAY, 7)), p(addDays(MONDAY, 14))], addDays(MONDAY, 14))[0]!.seeDoctor).toBe(true)
  expect(painStatus([p(MONDAY), p(addDays(MONDAY, 60))], addDays(MONDAY, 60))[0]!.seeDoctor).toBe(false)
})

test('weights plan never falls, uses own data when there is enough', () => {
  const block = make()
  const t = training({ blocks: [block] })
  const rows = weightsPlan(block, [], profile, LIBRARY, MONDAY, currentTargets(block, MONDAY, t, profile))
  const row = rows.find((r) => r.exercise.id === 'bench-press')!
  expect(row.now).toBe(80)
  const path = [row.now!, ...row.weeks.map((w) => w.kg!), row.nextBlock!]
  expect(path).toEqual([...path].sort((a, b) => a - b))
  expect(row.light!).toBeLessThan(row.nextBlock!)
  expect(row.months3![0]).toBeLessThanOrEqual(row.months3![1])
  expect(rows.find((r) => r.exercise.id === 'lat-pulldown')).toMatchObject({ now: null, months3: null })
  const flat = Array.from({ length: 5 }, (_, i) => past([8, 8], 60, { date: addDays(MONDAY, i * 7) }))
  expect(weeklyRate(flat, 2, addDays(MONDAY, 30))).toEqual({ rate: 0, own: true })
  expect(weeklyRate(flat.slice(0, 3), 2, addDays(MONDAY, 30))).toEqual({ rate: 0.005, own: false })
})

test('next session: skips logged days, uses earlier logs only, stops when the block is over', () => {
  const block = make('ppl-ul')
  let t = training({ blocks: [block] })
  expect(nextSession(t, profile, MONDAY)).toMatchObject({ date: MONDAY, name: 'Push' })
  expect(nextSession(t, profile, MONDAY)!.warmUp!.sets.length).toBeGreaterThan(1)
  t = training({ blocks: [block], sessions: [log(MONDAY, 'bench-press', [10, 10, 10], 80)] })
  expect(nextSession(t, profile, MONDAY)).toMatchObject({ date: addDays(MONDAY, 1), name: 'Pull' })
  const target = (date: string) => dayRows(block, 0, date, t, profile)[0]!.target.weightKg
  expect([target(MONDAY), target(addDays(MONDAY, 7))]).toEqual([80, 82.5])
  expect(weekOf(block, addDays(MONDAY, 56))).toBe(9)
  expect(nextSession(t, profile, addDays(MONDAY, 56))).toBeNull()
  expect(historyOf('bench-press', t.sessions)).toHaveLength(1)
  expect(weekday(MONDAY)).toBe(0)
})

test('a rep range changed right after a session gives a new weight, not a "missed reps" message', () => {
  const block = make('ppl-ul')
  const sessions = [log(MONDAY, 'bench-press', [8, 8, 8], 80)]
  const from = changeStart(sessions, MONDAY)
  expect([from, changeStart(sessions, addDays(MONDAY, 3))]).toEqual([addDays(MONDAY, 1), addDays(MONDAY, 3)])
  const changed = applyFix(block, { kind: 'range', exerciseId: 'bench-press', repMin: 9, repMax: 14, what: '', why: '' }, from, LIBRARY)
  const target = dayRows(changed, 0, addDays(MONDAY, 7), training({ blocks: [changed], sessions }), profile)[0]!.target
  expect(target).toMatchObject({ action: 'start', weightKg: 72.5 })
})

test('the next block remembers stalls, and starts from the sets really done', () => {
  const first = make('ppl-ul')
  const later = addDays(MONDAY, 56)
  const next = buildBlock({ profile, split: 'ppl-ul', today: later, number: 2, startSets: 10, exercises: LIBRARY, id: 'b2', previous: first })
  const since = (id: string) => next.days.flatMap((d) => d.items).find((i) => i.exerciseId === id)!.since
  expect(since('bench-press')).toBe(MONDAY)
  const old = new Set(first.days.flatMap((d) => d.items.map((i) => i.exerciseId)))
  const added = next.days.flatMap((d) => d.items).find((i) => !old.has(i.exerciseId))!
  expect(added.since).toBe(later)
  const weeks = (n: number) => Array.from({ length: n }, (_, w) => setsInWeek(first, w + 1, LIBRARY).map((items, d) => ({
    ...log(addDays(MONDAY, w * 7 + d), 'x', [], 0), entries: items.map((i) => ({ exerciseId: i.exerciseId, effort: null, sets: Array.from({ length: i.sets }, () => ({ weightKg: 50, reps: 8 })) }))
  }))).flat()
  expect(startSetsFrom(first, weeks(2), LIBRARY)).toBeNull()
  expect(startSetsFrom(first, weeks(5), LIBRARY)).toBeGreaterThanOrEqual(10)
  expect(startSetsFrom(first, weeks(5), LIBRARY)).toBeLessThanOrEqual(13)
})

test('pain offers a swap that spares the area, and never two for one exercise', () => {
  const block = make('ppl-ul')
  const pains = [{ date: MONDAY, area: 'Shoulder' as const, side: 'Left' as const, severity: 4, exerciseId: null }]
  const fixes = planFixes(training({ blocks: [block], pains }), profile, MONDAY)
  const bench = fixes.find((f) => f.kind === 'swap' && f.exerciseId === 'bench-press')!
  expect(bench.kind === 'swap' && ex(bench.to).loads).not.toContain('Shoulder')
  const ids = fixes.map((f) => 'exerciseId' in f && f.exerciseId)
  expect(new Set(ids).size).toBe(ids.length)
  expect(planFixes(training({ blocks: [block], pains }), profile, addDays(MONDAY, 20))).toEqual([])
})

test('next time after saving: planned, unplanned and light-week exercises', () => {
  const block = make('ppl-ul')
  const session = { ...log(MONDAY, 'bench-press', [10, 10, 10], 80), entries: [
    { exerciseId: 'bench-press', effort: null, sets: [10, 10, 10].map((reps) => ({ weightKg: 80, reps })) },
    { exerciseId: 'goblet-squat', effort: null, sets: [{ weightKg: 20, reps: 12 }] }
  ] }
  const after = (s: Session) => afterSession(s, training({ blocks: [block], sessions: [s] }), profile, s.date).map((r) => [r.target.action, r.target.weightKg])
  expect(after(session)).toEqual([['up', 82.5], ['reps', 20]])
  expect(after({ ...session, date: addDays(MONDAY, 42) })[0]).toEqual(['light', 70])
  expect(after({ ...session, date: addDays(MONDAY, 49) })[0]![0]).toBe('up')
})
