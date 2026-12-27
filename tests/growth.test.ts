import { describe, expect, test } from 'vitest'
import { addDays } from '../src/core/dates'
import { LIBRARY } from '../src/core/exercises'
import { bodyState, growthText } from '../src/core/growth'
import { calorieAdvice } from '../src/core/nutrition'
import { buildBlock, moreSets, muscleSets, setsInWeek } from '../src/core/plan'
import { applyFix } from '../src/core/progression'
import { sampleData } from '../src/core/sample'
import { verdict } from '../src/core/verdict'
import { planFixes } from '../src/core/views'
import { areaOf, SITES, type Area, type Measured, type Scan, type Tape } from '../src/shared/scan'

const TODAY = '2026-03-25'
const BASE: Record<Area, number> = { neck: 38, shoulders: 115, chest: 95, waist: 82, hips: 96, upperArm: 34, forearm: 28, thigh: 55, calf: 37 }
type Changes = Partial<Record<Area, number>>
const girths = (add: Changes) => Object.fromEntries(SITES.map((s) => [s, BASE[areaOf(s)] + (add[areaOf(s)] ?? 0)]))
const scan = (ago: number, add: Changes = {}): Scan => ({
  id: crypto.randomUUID(), date: addDays(TODAY, -ago), name: '', turned: false,
  report: { unit: 'm', up: 'y', heightCm: 180, expectedCm: 180, triangles: 1, holePercent: 0, quality: 'good', issues: [] },
  measured: { rules: 1, height: 180, girths: girths(add), volumes: {}, slices: {}, places: {} } as unknown as Measured
})
const tape = (ago: number, add: Changes = {}): Tape => ({ date: addDays(TODAY, -ago), values: girths(add) })
const weight = (percent: number) => Array.from({ length: 140 }, (_, i) => ({ date: addDays(TODAY, i - 139), weightKg: 75 * (1 + (percent * i) / 13900), sleepH: 8, ateAll: false }))
const state = (o: Partial<Parameters<typeof bodyState>[0]>) => bodyState({ scans: [], tape: [], days: [], priorities: [], today: TODAY, ...o })

describe('lagging areas', () => {
  const three = (add: Changes, middle: Changes = {}) => [scan(90), scan(45, middle), scan(5, add)]
  test('arms grew, calves did not', () => {
    const { growth } = state({ scans: three({ upperArm: 1.5, chest: 2, thigh: 2, shoulders: 2 }) })
    expect(growth!.lagging).toEqual(['calf'])
    expect(growth!.muscles).toEqual([{ muscle: 'Calves', why: expect.stringMatching(/^Your calves didn't grow since .*, over 3 scan days, while your shoulders, chest, upper arms and thighs did\.$/) }])
    expect(growthText(growth!)).toMatch(/upper arms \+1\.5 cm.* No real growth: calves\.$/)
  })
  test('all three conditions are needed', () => {
    const add = { upperArm: 1.5 }
    expect(state({ scans: [scan(90), scan(5, add)] }).growth).toBeNull()
    expect(state({ scans: [scan(90), scan(90), scan(5, add)] }).growth).toBeNull()
    expect(state({ scans: [scan(88), scan(45), scan(5, add)] }).growth).toBeNull()
    expect(state({ scans: [scan(89), scan(45), scan(5, add)] }).growth).not.toBeNull()
    // Exactly at the floor counts as growth, just under it doesn't.
    expect(state({ scans: three({ upperArm: 1 }) }).growth!.grew).toEqual(['upperArm'])
    expect(state({ scans: three({ upperArm: 0.9 }) }).growth!.grew).toEqual([])
  })
  test('nothing grew: no extra sets, unless weight went up at least 1.5%', () => {
    const none = state({ scans: three({}), days: weight(1) }).growth!
    expect([none.lagging, none.muscles]).toEqual([[], []])
    expect(growthText(none)).toMatch(/food and sleep/)
    // A bigger waist is not muscle growth.
    expect(state({ scans: three({ waist: 4 }) }).growth!.lagging).toEqual([])
    const heavier = state({ scans: three({}), days: weight(4) }).growth!
    expect(heavier.lagging).toHaveLength(5)
    expect(heavier.muscles).toHaveLength(2)
    expect(heavier.muscles[0]!.why).toMatch(/while your weight went up/)
  })
  test('at most two muscles, priorities first', () => {
    expect(state({ scans: three({ forearm: 2 }), priorities: ['Hamstrings', 'Calves'] }).growth!.muscles.map((m) => m.muscle).sort()).not.toContain('Biceps')
    expect(state({ scans: three({ calf: 2, chest: 2, shoulders: 2, upperArm: 2 }), priorities: ['Hamstrings'] }).growth!.muscles.map((m) => m.muscle)).toEqual(['Hamstrings', 'Quads'])
  })
  test('only the latest 12 weeks, only fresh scans, and poor ones never', () => {
    const old = [scan(300), scan(90, { calf: 5 }), scan(45, { calf: 5 }), scan(5, { calf: 5, upperArm: 1.5 })]
    expect(state({ scans: old }).growth!.lagging).toContain('calf')
    expect(state({ scans: [scan(150), scan(100), scan(57, { upperArm: 2 })] }).growth).toBeNull()
    const poor = scan(5, { upperArm: 9 })
    expect(state({ scans: [scan(120), scan(90), scan(6), { ...poor, report: { ...poor.report, quality: 'poor' } }] }).growth?.grew ?? []).toEqual([])
  })
  test('tape gives the same advice, but is never mixed with scans', () => {
    const add = { upperArm: 1.5, chest: 2, thigh: 2, shoulders: 2 }
    const t = state({ tape: [tape(90), tape(45), tape(5, add)] }).growth!
    expect([t.source, t.lagging]).toEqual(['tape', ['calf']])
    expect(state({ scans: [scan(90), scan(45)], tape: [tape(5, add)] }).growth).toBeNull()
    expect(state({ scans: three({ calf: 3 }), tape: [tape(90), tape(45), tape(5, add)] }).growth!.source).toBe('scan')
    // Only an arm measured by tape: nothing is said about the rest.
    const arm = (ago: number, cm: number): Tape => ({ date: addDays(TODAY, -ago), values: { upperArmL: cm } })
    expect(state({ tape: [arm(90, 34), arm(45, 34), arm(5, 36)] }).growth!.lagging).toEqual([])
  })
})

describe('waist', () => {
  test('up without the limbs, over at least 6 weeks', () => {
    expect(state({ scans: [scan(47), scan(5, { waist: 2 })] }).waist).toEqual({ cm: 2, from: addDays(TODAY, -47), to: addDays(TODAY, -5) })
    expect(state({ scans: [scan(46), scan(5, { waist: 2 })] }).waist).toBeNull()
    expect(state({ scans: [scan(47), scan(5, { waist: 1.4 })] }).waist).toBeNull()
    expect(state({ scans: [scan(47), scan(5, { waist: 2, upperArm: 1 })] }).waist).toBeNull()
    expect(state({ tape: [tape(47), tape(5, { waist: 2 })] }).waist!.cm).toBe(2)
    expect(state({ tape: [{ date: addDays(TODAY, -47), values: { waist: 80 } }, { date: TODAY, values: { waist: 84 } }] }).waist).toBeNull()
  })
  const s = sampleData(TODAY)
  const food = (perWeek: number, targetAgo = 60) => ({ ...s.food, logs: [], days: Array.from({ length: 28 }, (_, i) => ({ date: addDays(TODAY, i - 27), weightKg: 75 + (75 * perWeek * i) / 700, sleepH: 8, ateAll: false })), targets: [{ date: addDays(TODAY, -targetAgo), kcal: 3100, reason: '' }] })
  const waist = { cm: 2, from: addDays(TODAY, -47), to: addDays(TODAY, -5) }
  const advice = (perWeek: number, w: typeof waist | null = waist, ago = 60) => calorieAdvice(food(perWeek, ago), s.profile, TODAY, w)
  test('lowers calories by 150, also when the weight looks fine', () => {
    expect(advice(0.4, null).kind).toBe('fine')
    expect(advice(0.4)).toMatchObject({ kind: 'change', to: 2950, text: expect.stringMatching(/^Your waist grew 2\.0 cm since .*150 kcal less/) })
    expect(advice(0.9)).toMatchObject({ kind: 'change', to: 2800 })
  })
  test('never adds food on top of it, never lowers twice for one scan, and never while losing weight', () => {
    expect(advice(0.05, null)).toMatchObject({ kind: 'change', to: 3400 })
    expect(advice(0.05).kind).toBe('hold')
    expect(advice(0.4, { ...waist, to: addDays(TODAY, -40) }, 30).kind).toBe('fine')
    expect(advice(-0.5).text).not.toMatch(/waist/)
  })
  test('the verdict says it', () => {
    const v = verdict({ ...s, food: food(0.4), today: TODAY, body: { growth: null, waist } })
    expect(v.links.find((l) => l.id === 'calories')).toMatchObject({ severity: 2, headline: "You're gaining around your waist, not in your arms and legs" })
  })
})

describe('extra sets', () => {
  const s = sampleData(TODAY)
  const block = s.training.blocks.at(-1)!
  const planned = (b: typeof block, week: number) => muscleSets(setsInWeek(b, week, LIBRARY).flat(), LIBRARY)
  const total = (b: typeof block, week: number) => setsInWeek(b, week, LIBRARY).map((d) => d.reduce((n, i) => n + i.sets, 0))
  test.each(['Calves', 'Biceps', 'Quads', 'Shoulders'] as const)('%s: two more in every normal week, and no session gets too long', (muscle) => {
    const more = moreSets(block, muscle, { priorities: ['Chest'], exercises: LIBRARY, sore: new Set(), from: TODAY })!
    expect(more.added).toBe(2)
    expect(more.block.extra).toEqual({ [muscle]: 2 })
    for (const week of [1, 4, 7]) {
      expect(planned(more.block, week)[muscle]! - planned(block, week)[muscle]!, `week ${week}`).toBeGreaterThanOrEqual(1)
      for (const n of total(more.block, week)) expect(n).toBeLessThanOrEqual(block.setsPerSession)
      for (const n of Object.values(planned(more.block, week))) expect(n).toBeLessThanOrEqual(20)
    }
    expect(planned(more.block, 1)[muscle]! - planned(block, 1)[muscle]!).toBeGreaterThanOrEqual(2)
    expect(planned(more.block, 1).Chest).toBeGreaterThanOrEqual(planned(block, 1).Chest!)
  })
  const growth = state({ scans: [scan(90), scan(45), scan(5, { upperArm: 1.5, chest: 2, thigh: 2, shoulders: 2 })] }).growth!
  const quiet = { ...s.training, sessions: s.training.sessions.filter((x) => x.date < block.startDate) }
  test('suggested once, with the reason, and gone after accepting', () => {
    const [fix, ...rest] = planFixes(quiet, s.profile, TODAY, false, growth)
    expect(rest).toEqual([])
    expect(fix).toMatchObject({ kind: 'extra', what: 'Give your calves 2 extra sets a week', why: expect.stringMatching(/didn't grow since/) })
    const changed = applyFix(block, fix!, TODAY, LIBRARY)
    expect(planFixes({ ...quiet, blocks: [changed] }, s.profile, TODAY, false, growth)).toEqual([])
  })
  test('not with poor sleep or pain in that area', () => {
    expect(planFixes(quiet, s.profile, TODAY, true, growth)).toEqual([])
    const areas = [...new Set(LIBRARY.filter((e) => e.muscle === 'Calves').flatMap((e) => e.loads))]
    const pains = areas.map((area) => ({ date: TODAY, area, side: 'Both' as const, severity: 4, exerciseId: null }))
    expect(planFixes({ ...quiet, pains }, s.profile, TODAY, false, growth).filter((f) => f.kind === 'extra')).toEqual([])
  })
  test('a new block has them from the start, and drops them once the muscle grows', () => {
    const make = (lagging: ('Calves' | 'Biceps')[]) => buildBlock({ profile: s.profile, split: 'ppl-ul', today: TODAY, number: 3, startSets: 10, exercises: LIBRARY, id: 'x', lagging })
    expect(make(['Calves']).targets.Calves! - make([]).targets.Calves!).toBe(2)
    expect(planned(make(['Calves']), 1).Calves!).toBeGreaterThan(planned(make([]), 1).Calves!)
    expect([make(['Calves']).extra, make([]).extra]).toEqual([{ Calves: 2 }, undefined])
  })
  test('the verdict names it when nothing is worse', () => {
    const good = { ...s, today: TODAY, food: { ...s.food, days: s.food.days.map((d, i) => ({ ...d, weightKg: 74 + i * 0.04, sleepH: 8 })), logs: s.food.logs.map((l) => ({ ...l, protein: 45 })) }, training: { ...s.training, sessions: s.training.sessions.filter((x) => x.status === 'trained') } }
    expect(verdict(good).worst).toBeNull()
    const v = verdict({ ...good, body: { growth, waist: null } })
    expect(v.headline).toBe('Your calves lag behind')
    expect(v.fix).toMatch(/didn't grow since.*Suggested changes/)
  })
})
