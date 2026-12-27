import { describe, expect, test } from 'vitest'
import { addDays } from '../src/core/dates'
import { monthReport, reportMonths, usualMonth } from '../src/core/report'
import { sampleData } from '../src/core/sample'
import type { Scan, Tape } from '../src/shared/scan'

const TODAY = '2026-03-29'
const sample = { ...sampleData(TODAY), scans: [] as Scan[], tape: [] as Tape[] }
const none: typeof sample = { ...sample, checkins: [], training: { ...sample.training, blocks: [], sessions: [] }, food: { ...sample.food, days: [], logs: [], targets: [] } }
const scan = (date: string, quality: 'good' | 'poor' = 'good') => ({ id: date, date, name: '', turned: false, report: { quality }, measured: { girths: {}, volumes: {} } }) as unknown as Scan
const weights = (list: [string, number][]) => ({ ...none, food: { ...none.food, days: list.map(([date, weightKg]) => ({ date, weightKg, sleepH: null, ateAll: false })) } })

describe('months', () => {
  test('newest first, back to the first data, at most 12', () => {
    expect(reportMonths(sample, TODAY)).toEqual(['2026-03', '2026-02', '2026-01', '2025-12'])
    expect(reportMonths(none, TODAY)).toEqual([])
    expect(reportMonths({ ...none, scans: [scan('2026-02-28')] }, TODAY)).toEqual(['2026-03', '2026-02'])
    expect(reportMonths({ ...none, tape: [{ date: '2020-01-01', values: { waist: 80 } }] }, TODAY)).toHaveLength(12)
  })
  test('the finished month comes first during the first week', () => {
    const months = ['2026-03', '2026-02']
    expect(['2026-03-01', '2026-03-07', '2026-03-08'].map((d) => usualMonth(months, d))).toEqual(['2026-02', '2026-02', '2026-03'])
    expect(usualMonth(['2026-03'], '2026-03-02')).toBe('2026-03')
  })
})

describe('one month', () => {
  test('covers exactly that month, leap years too', () => {
    const range = (m: string, today = TODAY) => (({ from, to, finished }) => [from, to, finished])(monthReport(sample, m, today))
    expect(range('2026-02')).toEqual(['2026-02-01', '2026-02-28', true])
    expect(range('2028-02', '2028-03-01')).toEqual(['2028-02-01', '2028-02-29', true])
    expect(range('2025-12')).toEqual(['2025-12-01', '2025-12-31', true])
    expect(range('2026-03')).toEqual(['2026-03-01', TODAY, false])
    expect(range('2026-03', '2026-03-31')[2]).toBe(false)
  })
  test('adds up what was logged', () => {
    const r = monthReport(sample, '2026-02', TODAY)
    const inFebruary = sample.training.sessions.filter((s) => s.date.startsWith('2026-02'))
    expect(r.sessions).toEqual({ trained: inFebruary.filter((s) => s.status === 'trained').length, planned: 20 })
    const logged = sample.food.logs.filter((l) => l.date.startsWith('2026-02'))
    const days = new Set(logged.map((l) => l.date)).size
    expect(r.food!.days).toBe(days)
    expect(r.food!.kcal).toBeCloseTo(logged.reduce((s, l) => s + l.kcal, 0) / days)
    expect(r.checkins.map((c) => addDays(c.week, 6).slice(0, 7))).toEqual(r.checkins.map(() => '2026-02'))
    expect(r.checkins.length).toBeGreaterThan(1)
    expect(r.lifts.length).toBeGreaterThan(2)
    expect(r.lifts.every((l) => l.before)).toBe(true)
  })
  test('the last day of a finished month counts', () => {
    const log = (date: string) => Array.from({ length: 4 }, (_, i) => ({ id: `${date}${i}`, date, name: 'x', mealId: null, kcal: 500, protein: 40, cost: null }))
    const data = { ...none, food: { ...none.food, logs: ['2026-01-31', '2026-02-01', '2026-02-28', '2026-03-01'].flatMap(log) } }
    expect(monthReport(data, '2026-02', TODAY).food).toMatchObject({ days: 2, kcal: 2000, protein: 160 })
  })
  test('uses nothing from later', () => {
    const cut = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date <= '2026-02-28')
    const { training, food } = sample
    const then = { ...sample, training: { ...training, sessions: cut(training.sessions) }, food: { ...food, days: cut(food.days), logs: cut(food.logs) } }
    expect(monthReport(sample, '2026-02', TODAY)).toEqual(monthReport(then, '2026-02', TODAY))
  })
  test('weight: no change from too little', () => {
    const weight = (list: [string, number][], today = TODAY, month = '2026-02') => monthReport(weights(list), month, today).weight
    expect(weight([['2026-02-01', 75], ['2026-02-07', 76], ['2026-02-22', 76], ['2026-02-28', 77]])).toEqual({ kg: 76.5, change: 1, count: 4 })
    expect(weight([['2026-02-01', 75], ['2026-02-21', 76]])).toEqual({ kg: 75.5, change: null, count: 2 })
    expect(weight([['2026-03-01', 75], ['2026-03-20', 76]], '2026-03-20', '2026-03')!.change).toBeNull()
    expect(weight([['2026-03-01', 75], ['2026-03-21', 76]], '2026-03-21', '2026-03')!.change).toBe(1)
  })
  test('nothing logged gives no numbers', () => {
    expect(monthReport(none, '2026-02', TODAY)).toMatchObject({ sessions: { trained: 0, planned: 0 }, weight: null, food: null, sleep: null, checkins: [], lifts: [], records: [], scan: null, tape: null, growth: null })
  })
  test('scans: against the last one before the month, else an earlier one in it', () => {
    const pair = (...scans: Scan[]) => {
      const s = monthReport({ ...none, scans }, '2026-02', TODAY).scan
      return s && [s.now.date, s.before?.date ?? null]
    }
    expect(pair(scan('2026-01-01'), scan('2026-01-20'), scan('2026-02-03'), scan('2026-02-20'), scan('2026-03-10'))).toEqual(['2026-02-20', '2026-01-20'])
    expect(pair(scan('2026-02-03'), scan('2026-02-20'))).toEqual(['2026-02-20', '2026-02-03'])
    expect(pair(scan('2026-02-03'), scan('2026-02-03'))).toEqual(['2026-02-03', null])
    expect(pair(scan('2026-01-01'), scan('2026-02-20', 'poor'))).toBeNull()
  })
})
