import { describe, expect, test } from 'vitest'
import { addDays } from '../src/core/dates'
import { sampleData } from '../src/core/sample'
import { verdict, type Link } from '../src/core/verdict'
import { planFixes } from '../src/core/views'

/** A Wednesday and a Sunday, so the rules don't depend on the weekday. */
// Every day of the week: the sample is made up around today.
const DAYS = ['2026-03-25', '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31']
const TODAY = DAYS[0]!
const base = sampleData(TODAY)
type Input = Parameters<typeof verdict>[0]
const good = (): Input => {
  const s = structuredClone(base)
  // Turn the sample into a perfect month: weight rising 0.37% a week, 8 hours of sleep, all sessions, high protein.
  s.food.days = s.food.days.map((d, i) => ({ ...d, weightKg: 74 + i * 0.04, sleepH: 8 }))
  s.food.logs = s.food.logs.map((l) => ({ ...l, protein: 45 }))
  s.training.sessions = s.training.sessions.filter((x) => x.status === 'trained')
  return { ...s, today: TODAY }
}
const link = (input: Input, id: Link['id']) => verdict(input).links.find((l) => l.id === id)!

describe('verdict', () => {
  test.each(DAYS)('the sample story on %s: lifts rise, weight is flat, so eat more', (today) => {
    const v = verdict({ ...sampleData(today), today })
    expect(v.headline).toBe('Your lifts are rising, but your weight is flat')
    expect(v.fix).toMatch(/Eat about 300 kcal more a day/)
    expect(v.sure).toBe('Sure')
    expect(v.links.filter((l) => l.severity === null)).toEqual([])
  })
  test('a good month', () => {
    const v = verdict(good())
    expect(v.worst).toBeNull()
    expect(v.headline).toBe('Everything is on track')
  })
  test('nothing logged: says so instead of guessing', () => {
    const v = verdict({ ...good(), training: { ...base.training, blocks: [], sessions: [] }, food: { ...base.food, days: [], logs: [], targets: [] } })
    expect(v).toMatchObject({ worst: null, headline: 'Not enough data yet', sure: 'Early guess' })
    expect(v.links.every((l) => l.severity === null)).toBe(true)
  })
  test('without weigh-ins it never says all is well', () => {
    const g = good()
    g.food.days = g.food.days.map((d) => ({ ...d, weightKg: null }))
    expect(verdict(g).headline).toMatch(/too early/)
  })
  test.each([[8, 0], [7.2, 1], [7, 1], [6.9, 2], [6, 2], [5.9, 3]])('%f hours of sleep is severity %i', (hours, severity) => {
    const g = good()
    g.food.days = g.food.days.map((d) => ({ ...d, sleepH: hours }))
    expect(link(g, 'sleep').severity).toBe(severity)
  })
  test.each([[1, 0], [0.86, 1], [0.84, 2], [0.71, 2], [0.68, 3]])('protein at %f of the target is severity %i', (part, severity) => {
    const g = good()
    const target = Number(/target is (\d+)/.exec(link(g, 'protein').detail)![1])
    g.food.logs = g.food.logs.map((l) => ({ ...l, protein: (target * part) / 4 }))
    expect(link(g, 'protein').severity).toBe(severity)
  })
  test('missed sessions win ties, because they cause the rest', () => {
    const g = good()
    const from = addDays(TODAY, -28)
    g.training.sessions = g.training.sessions.filter((s) => s.date < from || s.day === 0 || s.day === 1)
    expect(link(g, 'showing-up').severity).toBe(3)
    expect(link(g, 'sets').severity).toBe(3)
    expect(verdict(g).worst!.id).toBe('showing-up')
  })
  test('a priority muscle that is skipped is named', () => {
    const g = good()
    const from = addDays(TODAY, -28)
    g.training.sessions = g.training.sessions.map((s) => (s.date < from ? s : { ...s, entries: s.entries.map((e) => (/bench|fly|deck/.test(e.exerciseId) ? { ...e, sets: e.sets.slice(0, 2) } : e)) }))
    const v = verdict(g)
    expect(v.worst?.id).toBe('sets')
    expect(v.headline).toContain('chest')
  })
  test('stalled lifts: only the main problem when the rest is fine, and bad sleep asks for a light week', () => {
    const g = good()
    const block = g.training.blocks.at(-1)!
    g.training.sessions = g.training.sessions.map((s) => (s.date < block.startDate ? s : { ...s, entries: s.entries.map((e) => ({ ...e, effort: null, sets: e.sets.map(() => ({ weightKg: 40, reps: 8 })) })) }))
    const v = verdict(g)
    expect(v.worst).toMatchObject({ id: 'progression', severity: 3 })
    const early = structuredClone(g.training)
    // Leave a single stalled exercise, three weeks before the light week.
    early.blocks.at(-1)!.startDate = addDays(block.startDate, 14)
    early.sessions = early.sessions.map((s) => ({ ...s, entries: s.entries.filter((e) => e.exerciseId === 'bench-press') })).filter((s) => s.entries.length)
    expect(planFixes(early, g.profile, TODAY).map((f) => f.kind)).toEqual(['range'])
    expect(planFixes(early, g.profile, TODAY, true).map((f) => f.kind)).toEqual(['light'])
  })
  test('right after a calorie change it asks for patience', () => {
    const s = { ...structuredClone(base), today: TODAY }
    s.food.targets = [{ date: addDays(TODAY, -5), kcal: 3200, reason: '' }]
    expect(link(s, 'calories')).toMatchObject({ severity: 1, value: 'Waiting' })
  })
})
