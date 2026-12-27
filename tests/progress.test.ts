import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { checkinDue, checkinWeek, weekWeight, nextScan } from '../src/core/checkin'
import { addDays } from '../src/core/dates'
import { LIBRARY } from '../src/core/exercises'
import { buildSessions, decodeText, guessColumns, guessUnit, LEAVE_OUT, orderMatters, readCsv, readDate, readNotes, readTable, type ImportLine } from '../src/core/importer'
import { calendar, expectedPace, personalBests, strengthChange } from '../src/core/records'
import { dueReminders } from '../src/core/reminders'
import { sampleData } from '../src/core/sample'
import { openZip } from '../src/core/unzip'
import { readXlsx } from '../src/core/xlsx'
import { DEFAULT_REMINDERS, remindersSchema, type Checkin } from '../src/shared/progress'
import type { Session, Training } from '../src/shared/training'

const TODAY = '2026-03-29' // a Sunday
const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`))
const bytes = (text: string) => new TextEncoder().encode(text)
const session = (date: string, exerciseId: string, sets: [number, number][], more: Partial<Session> = {}): Session => ({
  date, status: 'trained', blockId: null, day: null, light: false, entries: [{ exerciseId, effort: null, sets: sets.map(([weightKg, reps]) => ({ weightKg, reps })) }], ...more
})
const training = (sessions: Session[]): Training => ({ blocks: [], sessions, pains: [], custom: [], aliases: {}, changes: [], draft: null })
const checkin = (week: string): Checkin => ({ week, savedOn: week, weightKg: null, headline: '', fix: '', sure: '', links: [] })

describe('check-in', () => {
  test('from Friday it is about this week, before that the last one', () => {
    expect(['2026-03-26', '2026-03-27', TODAY, '2026-03-30'].map(checkinWeek)).toEqual(['2026-03-16', '2026-03-23', '2026-03-23', '2026-03-23'])
  })
  test('due from Sunday to Thursday, once', () => {
    const due = (today: string, done: Checkin[] = []) => checkinDue(done, today, '2026-01-01')
    expect(['2026-03-27', '2026-03-28', TODAY, '2026-04-02', '2026-04-03'].map((d) => due(d))).toEqual([false, false, true, true, false])
    expect(due(TODAY, [checkin('2026-03-23')])).toBe(false)
    expect(due(TODAY, [checkin('2026-03-16')])).toBe(true)
    // Not in the days after installing on a Monday.
    expect(checkinDue([], '2026-03-31', '2026-03-30')).toBe(false)
    expect(checkinDue([], TODAY, undefined)).toBe(false)
  })
  test('the week average uses Monday to Sunday only', () => {
    const day = (date: string, weightKg: number | null) => ({ date, weightKg, sleepH: null, ateAll: false })
    expect(weekWeight([day('2026-03-22', 90), day('2026-03-23', 80), day('2026-03-25', null), day(TODAY, 81), day('2026-03-30', 90)], '2026-03-23')).toEqual({ kg: 80.5, count: 2 })
    expect(weekWeight([], '2026-03-23')).toBeNull()
  })
})

describe('reminders', () => {
  const s = sampleData(TODAY)
  const on = { ...DEFAULT_REMINDERS, session: true, checkin: true }
  const at = (today: string, time: string, more: object = {}) => dueReminders({ settings: on, training: s.training, checkins: [], scans: [], today, time, shown: {}, ...more }).map((r) => r.kind)
  test('session: on a training day, after the time, unless logged or already shown', () => {
    const monday = addDays(TODAY, 1)
    expect(at(monday, '19:59')).toEqual([])
    const block = { ...s.training.blocks.at(-1)!, startDate: monday, createdOn: monday }
    const fresh = { blocks: [block], sessions: [] as Session[] }
    expect(at(monday, '20:00', { training: fresh })).toEqual(['session'])
    // The laptop slept through 20:00.
    expect(at(monday, '23:10', { training: fresh })).toEqual(['session'])
    expect(at(monday, '20:00', { training: fresh, shown: { session: monday } })).toEqual([])
    expect(at(monday, '20:00', { training: fresh, shown: { session: TODAY } })).toEqual(['session'])
    expect(at(monday, '20:00', { training: { ...fresh, sessions: [{ ...session(monday, 'squat', []), status: 'skipped', entries: [] }] } })).toEqual([])
    expect(at(addDays(monday, 3), '20:00', { training: fresh })).toEqual([])
    expect(at(monday, '20:00', { training: { blocks: [], sessions: [] } })).toEqual([])
  })
  test('check-in: Sundays only, unless done or off', () => {
    expect(at(TODAY, '18:00')).toEqual(['checkin'])
    expect(at(TODAY, '17:59')).toEqual([])
    expect(at(TODAY, '18:00', { checkins: [checkin('2026-03-23')] })).toEqual([])
    expect(at(TODAY, '18:00', { settings: DEFAULT_REMINDERS })).toEqual([])
    expect(at(addDays(TODAY, -1), '18:00', { training: { blocks: [], sessions: [] } })).toEqual([])
  })
  test('body scan: once, four weeks after the last one', () => {
    const scans = [{ date: '2026-03-01' }, { date: '2026-02-01' }]
    const scan = (today: string, more: object = {}) => at(today, '18:00', { training: { blocks: [], sessions: [] }, settings: { ...DEFAULT_REMINDERS, scan: true }, scans, ...more })
    expect(nextScan(scans)).toBe('2026-03-29')
    expect(nextScan([])).toBeNull()
    expect(scan('2026-03-28')).toEqual([])
    expect(scan('2026-03-31')).toEqual(['scan'])
    expect(scan('2026-03-31', { shown: { scan: '2026-03-30' } })).toEqual([])
    expect(scan('2026-03-31', { shown: { scan: '2026-03-01' } })).toEqual(['scan'])
    expect(scan('2026-03-31', { scans: [] })).toEqual([])
  })
  test('settings saved before scans existed keep their reminders', () => {
    const { scan: _, ...old } = { ...DEFAULT_REMINDERS, session: true }
    expect(remindersSchema.parse(old)).toEqual({ ...old, scan: false })
  })
})

describe('progress', () => {
  test('personal bests: more reps can beat more weight, ties keep the first date', () => {
    const [best] = personalBests(training([session('2026-01-01', 'bench-press', [[80, 5], [70, 5]]), session('2026-01-08', 'bench-press', [[77.5, 8]]), session('2026-01-15', 'bench-press', [[77.5, 8], [80, 5]])]))
    expect(best).toMatchObject({ date: '2026-01-08', set: { weightKg: 77.5, reps: 8 }, before: { weightKg: 80, reps: 5 } })
  })
  test('bodyweight exercises count reps, and any added weight beats none', () => {
    const list = (sets: [number, number][][]) => personalBests(training(sets.map((x, i) => session(`2026-01-0${i + 1}`, 'pull-up', x))))[0]!.set
    expect(list([[[0, 8]], [[0, 11]], [[0, 9]]])).toEqual({ weightKg: 0, reps: 11 })
    expect(list([[[0, 12]], [[5, 6]]])).toEqual({ weightKg: 5, reps: 6 })
  })
  test('the calendar shows trained, missed, skipped and rest days', () => {
    const s = sampleData(TODAY)
    s.training.sessions.at(-3)!.status = 'skipped'
    const weeks = calendar(s.training, TODAY, 12)
    expect(weeks).toHaveLength(12)
    expect(weeks.at(-1)!.at(-1)!.date).toBe(TODAY)
    const states = new Set(weeks.flat().map((d) => d.state))
    expect(states).toContain('trained')
    expect(states).toContain('skipped')
    expect(states).toContain('rest')
    const none = calendar({ ...s.training, sessions: [] }, TODAY, 12).flat()
    expect(none.filter((d) => d.state === 'missed').length).toBeGreaterThan(50)
    expect(calendar(s.training, '2026-03-24', 1)[0]!.map((d) => d.state).slice(2)).toEqual(Array(5).fill('future'))
  })
  test('expected pace is lower with more years, and shows the last 12 weeks', () => {
    const s = sampleData(TODAY)
    const pace = (years: number) => expectedPace({ ...s.profile, history: { ...s.profile.history, years } }, s.training, s.food.days, TODAY, (kg) => `${kg.toFixed(1)} kg`)
    expect(pace(0.5)[1]!.expected).toBe('+1.5 kg to 3.0 kg')
    expect([1, 3].map((y) => pace(y)[2]!.expected)).toEqual(['+0.5 to 1 cm', '+0.25 to 0.5 cm'])
    expect(pace(2)[0]!.soFar).toMatch(/^\+[12]\.\d kg$/)
    expect(strengthChange(s.training, TODAY)).toBeGreaterThan(0)
    expect(strengthChange(training([]), TODAY)).toBeNull()
  })
})

describe('dates in old logs', () => {
  const read = (t: string, order: 'day' | 'month' = 'day') => readDate(t, order, TODAY)
  test.each([
    ['2025-11-03', '2025-11-03'], ['2025-11-03 18:20:11', '2025-11-03'], ['3/11/2025', '2025-11-03'], ['3.11.25', '2025-11-03'], ['Mon 3/11', '2025-11-03'], ['28/3', '2026-03-28'], ['30/3', '2025-03-30'],
    ['11/28/2025', '2025-11-28'], ['3 Nov 2025, 18:04', '2025-11-03'], ['3rd November', '2025-11-03'], ['Nov 3, 2025', '2025-11-03'], ['Monday, 3 March', '2026-03-03'], ['12 Mar 18:30', '2026-03-12'], ['29 Feb', '2024-02-29'], ['31/2/2025', null]
  ])('%s', (text, date) => expect(read(text)?.date).toBe(date))
  test('month first when asked, and the rest of the line is kept', () => {
    expect(read('3/11/2025', 'month')?.date).toBe('2025-03-11')
    expect(read('3/11 - Push day')).toEqual({ date: '2025-11-03', rest: 'Push day' })
    expect(read('Monday')).toBeNull()
    expect(read('bench 80x8')).toBeNull()
    expect([orderMatters(['3/11/2025']), orderMatters(['3/3', '28/3', '2025-03-04'])]).toEqual([true, false])
  })
})

describe('importing', () => {
  const names = (lines: ImportLine[]) => lines.map((l) => [l.date, l.name])
  test('notes of several days', () => {
    const notes = '# 2/3 Push\nbench 62.5x8 8 7\n- ohp 40x8\n\n4 Mar\nsquat 80x8\n85x6\n10 x 8 leg curl\n12-3-2027\nbench 100x5\n6/3/2026: bench 65x6'
    const { lines, problems } = readNotes(notes, 'day', 'kg', LIBRARY, {}, TODAY)
    expect(names(lines).filter(([, n]) => /bench|ohp|squat/.test(n!))).toEqual([['2026-03-02', 'bench'], ['2026-03-02', 'ohp'], ['2026-03-04', 'squat'], ['2026-03-06', 'bench']])
    expect(problems).toHaveLength(1)
    const none = readNotes('bench 80x8\nrow 50x8', 'day', 'kg', LIBRARY, {}, TODAY)
    expect([none.lines.length, none.problems.length]).toEqual([0, 1])
  })
  test('an exercise app export, with warm-ups, rest rows and pounds', () => {
    const csv = 'Date,Workout Name,Exercise Name,Set Order,Weight (lbs),Reps,Notes\n2026-03-02 18:01:00,"Push, A",Bench Press (Barbell),W,45,10,\n2026-03-02 18:01:00,"Push, A",Bench Press (Barbell),1,135,8,"said ""ok"""\n2026-03-02 18:01:00,"Push, A",Bench Press (Barbell),Rest Timer,0,0,\n2026-03-02 18:01:00,"Push, A",Bench Press (Barbell),2,135,7,\n'
    const [header, ...rows] = readCsv(csv) as [string[], ...string[][]]
    const columns = guessColumns(header)
    expect(columns).toEqual({ date: 0, exercise: 2, weight: 4, reps: 5, sets: null, entry: null })
    expect(guessUnit(header[4]!, 'kg')).toBe('lb')
    const { lines, problems } = readTable(rows, header, columns, 'day', 'lb', TODAY)
    expect(lines).toHaveLength(2)
    expect(problems).toEqual(['1 warm-up sets were left out.'])
    const { sessions } = buildSessions(lines, { 'Bench Press (Barbell)': 'bench-press' }, LIBRARY, 'lb', new Set())
    expect(sessions).toHaveLength(1)
    expect(sessions[0]!.entries[0]!.sets.map((s) => [Math.round(s.weightKg * 100) / 100, s.reps])).toEqual([[61.23, 8], [61.23, 7]])
  })
  test('semicolons, decimal commas, tabs and old encodings', () => {
    expect(readCsv('Datum;Übung;Gewicht;Wiederholungen\r\n2.3.2026;Bankdrücken;62,5;8\r\n')).toEqual([['Datum', 'Übung', 'Gewicht', 'Wiederholungen'], ['2.3.2026', 'Bankdrücken', '62,5', '8']])
    expect(readCsv('a\tb\n1\t"x\ny"')).toEqual([['a', 'b'], ['1', 'x\ny']])
    expect(decodeText(new Uint8Array([0xdc, 0x62]))).toBe('Üb')
    expect(() => decodeText(new Uint8Array([97, 0, 98]))).toThrow("isn't text")
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toBe('a')
    expect(guessColumns(['Datum', 'Übung', 'Gewicht', 'Wiederholungen'])).toMatchObject({ date: 0, exercise: 1, weight: 2, reps: 3 })
    const { lines } = readTable([['2.3.2026', 'x', '62,5', '8']], [], { date: 0, exercise: 1, weight: 2, reps: 3, sets: null, entry: null }, 'day', 'kg', TODAY)
    expect(lines[0]).toMatchObject({ sets: [{ weightKg: 62.5, reps: 8 }] })
  })
  test('a real Excel file', async () => {
    const sheets = await readXlsx(fixture('log.xlsx'))
    expect(sheets.map((s) => s.name)).toEqual(['Log & more', 'Second'])
    const [header, ...rows] = sheets[0]!.rows as [string[], ...string[][]]
    expect(rows[0]![5]).toBe('felt <good>')
    const { lines, problems } = readTable(rows, header, guessColumns(header), 'day', 'kg', TODAY)
    expect(problems).toEqual([])
    expect(lines.map((l) => [l.date, l.name, 'sets' in l && l.sets.map((s) => `${s.weightKg}x${s.reps}`).join(' ')])).toEqual([
      ['2026-03-02', 'Bench press', '62.5x8 62.5x8 62.5x8'], ['2026-03-02', 'Pull ups', '0x10 0x10'], ['2026-03-04', 'Squat', '80x8 80x8 80x7']
    ])
  })
  test('impossible rows are reported, not guessed', () => {
    const { lines, problems } = readTable([['2/3/2026', 'a', '9000', '8'], ['', 'b', '50', '8.5'], ['', 'c', 'heavy', '8'], ['31/2/2026', 'd', '50', '8'], ['', 'e', '50', '8'], ['1/1/2027', 'f', '1', '1']], [], { date: 0, exercise: 1, weight: 2, reps: 3, sets: null, entry: null }, 'day', 'kg', TODAY)
    expect(lines).toEqual([])
    expect(problems).toHaveLength(6)
  })
  test('logged days are never replaced, and left-out names stay out', () => {
    const lines: ImportLine[] = [
      { date: '2026-03-02', name: 'bench', raw: 'a', text: '60x8' }, { date: '2026-03-02', name: 'bench 2', raw: 'b', text: '70x5' }, { date: '2026-03-02', name: 'yoga', raw: 'c', text: '1x1' },
      { date: '2026-03-03', name: 'bench', raw: 'd', text: '60x8' }, { date: '2026-03-04', name: 'bench', raw: 'e', text: '60x' }
    ]
    const r = buildSessions(lines, { bench: 'bench-press', 'bench 2': 'bench-press', yoga: LEAVE_OUT }, LIBRARY, 'kg', new Set(['2026-03-03']))
    expect(r.sessions).toEqual([session('2026-03-02', 'bench-press', [[60, 8], [70, 5]])])
    expect([r.already, r.problems.length]).toEqual([1, 1])
  })
  test('damaged and wrong files give a readable error', async () => {
    const good = fixture('log.xlsx')
    await expect(readXlsx(bytes('hello'))).rejects.toThrow('not a ZIP')
    await expect(readXlsx(good.slice(0, good.length - 40))).rejects.toThrow('not a ZIP')
    const cut = good.slice()
    // The start of every file stays, only what is packed inside breaks.
    const at = new TextDecoder('latin1').decode(good).indexOf('xl/workbook.xml')
    cut.fill(0xff, at + 20, at + 120)
    await expect(readXlsx(cut)).rejects.toThrow('damaged')
    expect(openZip(good).names).toContain('xl/workbook.xml')
  })
})
