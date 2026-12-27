import { expect, test } from 'vitest'
import { LIBRARY } from '../src/core/exercises'
import { formatSets, matchExercise, parseNotes, parseSets } from '../src/core/notes'

const read = (text: string, bodyweight = false) => {
  const r = parseSets(text, 'kg', bodyweight)
  return r.problem ? `problem` : r.sets.map((s) => `${+s.weightKg.toFixed(2)}x${s.reps}`).join(' ')
}
const id = (name: string, likely: string[] = []) => matchExercise(name, LIBRARY, {}, likely)?.id

test.each([
  ['62.5x8 8 7', '62.5x8 62.5x8 62.5x7'],
  ['80x8, 85x6', '80x8 85x6'],
  ['80x8,85x6', '80x8 85x6'],
  ['60x8,75x6', '60x8 75x6'],
  ['60x8,8,7', '60x8 60x8 60x7'],
  ['60x8/8/7', '60x8 60x8 60x7'],
  ['62,5x8 8', '62.5x8 62.5x8'],
  ['62,5 8 8', '62.5x8 62.5x8'],
  ['3x10 50', '50x10 50x10 50x10'],
  ['3x10@50', '50x10 50x10 50x10'],
  ['3 x 10 @ 62,5kg', '62.5x10 62.5x10 62.5x10'],
  ['3 sets of 10 at 50kg', '50x10 50x10 50x10'],
  ['3x10x50', '50x10 50x10 50x10'],
  ['50x10x3', '50x10 50x10 50x10'],
  ['60kg 8 8 7', '60x8 60x8 60x7'],
  ['60 kg x 8, 8, 7 reps', '60x8 60x8 60x7'],
  ['8x12 12 10', '8x12 8x12 8x10'],
  ['135lb x 8', '61.23x8'],
  ['60×8 (easy)', '60x8'],
  ['100x5 rpe 8', '100x5'],
  ['3x10 50, 3x8 60', '50x10 50x10 50x10 60x8 60x8 60x8']
])('reads %s', (text, expected) => expect(read(text)).toBe(expected))

test('bodyweight sets', () => {
  expect(read('bw 10 8 6', true)).toBe('0x10 0x8 0x6')
  expect(read('10 8 6', true)).toBe('0x10 0x8 0x6')
  expect(read('3x10', true)).toBe('0x10 0x10 0x10')
  expect(read('bw+10 8 6', true)).toBe('10x8 10x6')
  expect(read('10x8 8', true)).toBe('10x8 10x8')
  expect(read('bwx12 10', true)).toBe('0x12 0x10')
})

test('refuses what it cannot read instead of guessing', () => {
  for (const bad of ['', 'abc', '60', '60x', '3x10', '60x8.5', '60x0', '60x500', '900x5', 'x8']) expect(read(bad), bad).toBe('problem')
})

test('marks guesses for checking', () => {
  expect(parseSets('62.5x8 8 7', 'kg').unsure).toBe(false)
  for (const guess of ['3x10 50', '8x12 12 10', '60 8 8', '60x8 felt weird']) expect(parseSets(guess, 'kg').unsure, guess).toBe(true)
})

test('what the app writes, it can read back', () => {
  const sets = [{ weightKg: 62.5, reps: 8 }, { weightKg: 62.5, reps: 7 }, { weightKg: 70, reps: 5 }]
  expect(formatSets(sets, 'kg')).toBe('62.5x8 7, 70x5')
  for (let kg = 0.5; kg < 200; kg += 0.5) {
    const s = [{ weightKg: kg, reps: 12 }, { weightKg: kg, reps: 12 }, { weightKg: kg, reps: 9 }]
    expect(parseSets(formatSets(s, 'kg'), 'kg').sets).toEqual(s)
    expect(parseSets(formatSets(s.slice(0, 1), 'kg'), 'kg')).toEqual({ sets: s.slice(0, 1), problem: null, unsure: false })
  }
  const bw = [{ weightKg: 0, reps: 10 }, { weightKg: 5, reps: 8 }]
  expect(parseSets(formatSets(bw, 'kg', true), 'kg', true).sets).toEqual(bw)
})

test.each([
  ['bench', 'bench-press'], ['Bench Pres', 'bench-press'], ['incline db press', 'incline-dumbbell-press'], ['OHP', 'overhead-press'], ['rdl', 'romanian-deadlift'],
  ['pull ups', 'pull-up'], ['pullups', 'pull-up'], ['lat pulldowns', 'lat-pulldown'], ['squats', 'back-squat'], ['tricep pushdowns', 'triceps-pushdown'],
  ['lateral raises', 'dumbbell-lateral-raise'], ['leg curls', 'lying-leg-curl'], ['db row', 'dumbbell-row'], ['face pulls', 'face-pull'], ['dips', 'dip'],
  ['calf raises', 'standing-calf-raise'], ['skullcrushers', 'skull-crusher'], ['seated cable rows', 'seated-cable-row'], ['deadlifts', 'deadlift']
])('knows %s', (name, expected) => expect(id(name)).toBe(expected))

test('every exercise and nickname finds itself', () => {
  expect(new Set(LIBRARY.map((e) => e.id)).size).toBe(LIBRARY.length)
  for (const e of LIBRARY) for (const n of [e.name, ...e.aliases]) expect(matchExercise(n, LIBRARY), n).toEqual({ id: e.id, sure: true })
})

test('unknown names stay unmatched, today wins ties, corrections are remembered', () => {
  expect(id('zercher carry thing')).toBeUndefined()
  expect(id('incline', ['incline-dumbbell-press'])).toBe('incline-dumbbell-press')
  expect(matchExercise('my press', LIBRARY, { 'my press': 'dip' })).toEqual({ id: 'dip', sure: true })
})

test('reads a whole note', () => {
  const { lines, skipped } = parseNotes(
    `Mon 21 Dec
Push day
1. bench 62.5x8 8 7
- Incline DB: 24x10, 10, 9
Lateral raise
8x15 15
10x12

pushups 20 18
felt tired today`,
    LIBRARY, {}, 'kg'
  )
  expect(lines.map((l) => [l.match?.id, l.parsed.sets.length])).toEqual([
    ['bench-press', 3], ['incline-dumbbell-press', 3], ['dumbbell-lateral-raise', 3], ['push-up', 2]
  ])
  expect(lines[2]!.parsed.sets[2]).toEqual({ weightKg: 10, reps: 12 })
  expect(skipped).toEqual(['Mon 21 Dec', 'Push day', 'felt tired today'])
})
