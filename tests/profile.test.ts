import { expect, test } from 'vitest'
import { ageOn, draftSchema, emptyDraft, stepErrors } from '../src/shared/profile'
import { parseNumber, toDisplay, toKg } from '../src/shared/units'

test('numbers accept a comma or a point, and nothing else', () => {
  expect(parseNumber('72,5')).toBe(72.5)
  expect(parseNumber(' 72.5 ')).toBe(72.5)
  for (const bad of ['', '.', 'abc', '1,000.5', '-5', '1e3', '7 2']) expect(parseNumber(bad)).toBeNull()
})

test('pounds do not drift after saving', () => {
  for (let lb = 1; lb <= 500; lb += 0.5) expect(toDisplay(toKg(lb, 'lb'), 'lb')).toBe(lb)
  expect(toKg(135, 'lb')).toBeCloseTo(61.235, 3)
})

test('age counts the birthday itself', () => {
  expect(ageOn('2000-06-15', new Date(2026, 5, 14))).toBe(25)
  expect(ageOn('2000-06-15', new Date(2026, 5, 15))).toBe(26)
})

test('steps report readable problems by field', () => {
  const about = { birthDate: '1998-03-02', sex: 'male', heightCm: 180, weightKg: 78 }
  expect(stepErrors('about', about)).toEqual({})
  expect(stepErrors('about', { ...about, heightCm: 1.8 }).heightCm).toContain('at least 120 cm')
  expect(Object.keys(stepErrors('about', emptyDraft().data.about))).toEqual(['birthDate', 'sex', 'heightCm', 'weightKg'])
  expect(stepErrors('gym', emptyDraft().data.gym)).toHaveProperty('days')
  const history = { ...emptyDraft().data.history, years: 2, lifts: [{ name: 'Bench', weightKg: 60, reps: null }] }
  expect(stepErrors('history', history)).toEqual({ 'lifts.0.reps': 'Enter the reps as a number.' })
})

test('an unfinished draft can be stored', () => {
  expect(draftSchema.parse(emptyDraft())).toEqual(emptyDraft())
  expect(() => draftSchema.parse({ ...emptyDraft(), step: 9 })).toThrow()
})
