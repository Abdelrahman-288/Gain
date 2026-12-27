import { describe, expect, test } from 'vitest'
import { addDays } from '../src/core/dates'
import { armChange, change, noiseFloor, scanDays, START_NOISE } from '../src/core/noise'
import { align, alignEitherWay, largestMove } from '../src/scan/align'
import { processScan } from '../src/main/processScan'
import { buildBody, merge, sheet, writeObj } from '../src/scan/body'
import { HALF_TURN } from '../src/scan/measure'
import { transform, type Mesh, type Vec } from '../src/scan/mesh'
import { SITES, type Measured, type Scan } from '../src/shared/scan'

const H = 180
const body = buildBody({}, 1.5)
const turnBy = (y: number, x: number) => {
  const [c, s, d, t] = [Math.cos(y), Math.sin(y), Math.cos(x), Math.sin(x)]
  return [c, s * t, s * d, 0, d, -t, -s, c * t, c * d]
}
const moved = (m: Mesh, turn: number[], shift: Vec) => transform(m, turn, shift)
const apply = (turn: number[], shift: Vec) => ([x, y, z]: Vec): Vec => [0, 1, 2].map((r) => turn[r * 3]! * x + turn[r * 3 + 1]! * y + turn[r * 3 + 2]! * z + shift[r]!) as Vec

describe('alignment', { timeout: 20_000 }, () => {
  test('a turned, shifted copy comes back within 1 mm', () => {
    for (const [turn, shift] of [[turnBy(0.12, 0), [2, 0, -1]], [turnBy(-0.08, 0.03), [-1.5, 1, 2]]] as [number[], Vec][]) {
      const fit = align(moved(body, turn, shift), body, H)!
      expect(largestMove(body, fit, apply(turn, shift))).toBeLessThan(0.1)
      expect(fit.off).toBeLessThan(0.02)
    }
  })
  test('growth of arms and waist does not pull the body away, and nothing is stretched', () => {
    const [turn, shift] = [turnBy(0.1, 0), [1, 0.5, 1] as Vec]
    const fit = align(moved(buildBody({ arms: 0.6, waist: 1, armAngle: 32 }, 1.5), turn, shift), body, H)!
    expect(largestMove(body, fit, apply(turn, shift))).toBeLessThan(1)
    const [a, b, c] = [fit.turn.slice(0, 3), fit.turn.slice(3, 6), fit.turn.slice(6, 9)] as [Vec, Vec, Vec]
    for (const row of [a, b, c]) expect(Math.hypot(...row)).toBeCloseTo(1, 6)
    expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeCloseTo(0, 6)
  })
  test('notices when front and back are swapped', () => {
    // A belly, so that front and back differ.
    const front = (m: Mesh): Mesh => ({ ...m, positions: m.positions.map((v, i, p) => (i % 3 === 2 && v > 0 && Math.abs(p[i - 2]!) < 18 && p[i - 1]! > 85 && p[i - 1]! < 130 ? v * 1.35 : v)) })
    const target = front(body)
    expect(alignEitherWay(moved(target, turnBy(0.05, 0), [1, 0, 0]), target, H, HALF_TURN).swapped).toBe(false)
    const back = alignEitherWay(moved(target, HALF_TURN, [0, 0, 0]), target, H, HALF_TURN)
    expect([back.swapped, back.fit!.off < 0.05]).toEqual([true, true])
  })
  test('an import that is the wrong way around is turned to match the first scan', async () => {
    const belly = (m: Mesh): Mesh => ({ ...m, positions: m.positions.map((v, i, p) => (i % 3 === 2 && v > 0 && Math.abs(p[i - 2]!) < 18 && p[i - 1]! > 85 && p[i - 1]! < 130 ? v * 1.35 : v)) })
    const file = writeObj(merge(belly(body), sheet([-100, 0, -100], [200, 0, 0], [0, 0, 200])))
    const one = (await processScan('a.obj', file, H))!
    const again = (turned: boolean) => processScan('a.obj', file, H, undefined, undefined, { places: one.measured.places, first: { mesh: one.files.view, turned } })
    const [same, other] = [(await again(false))!, (await again(true))!]
    expect([same.turned, other.turned]).toEqual([false, true])
    expect(same.measured).toEqual(one.measured)
    expect(other.measured.girths.upperArmL).toBe(one.measured.girths.upperArmR)
  })
  test('gives up on something else', () => expect(align(transform(body, [0.2, 0, 0, 0, 0.2, 0, 0, 0, 0.2]), body, H)).toBeNull())
})

describe('noise floor', () => {
  const START = '2026-01-01'
  /** A scan where every place has the same value. */
  const scan = (day: number, cm: number | null, quality: Scan['report']['quality'] = 'good'): Scan => ({
    id: crypto.randomUUID(), date: addDays(START, day), name: '', turned: false,
    report: { unit: 'm', up: 'y', heightCm: H, expectedCm: H, triangles: 1, holePercent: 0, quality, issues: [] },
    measured: { rules: 1, height: H, girths: Object.fromEntries(SITES.map((s) => [s, cm])), volumes: {}, slices: {}, places: {} } as unknown as Measured
  })
  const arm = (...scans: Scan[]) => noiseFloor(scans).upperArm.cm

  test('starts at the design values', () => {
    for (const list of [[], [scan(0, 35)], [scan(0, 35), scan(28, 38)]]) {
      const now = noiseFloor(list)
      for (const [area, cm] of Object.entries(START_NOISE)) expect(now[area as 'neck']).toEqual({ cm, pairs: 0 })
    }
  })
  test('moves gradually with same-day pairs, never under 0.5', () => {
    expect(arm(scan(0, 35), scan(0, 35))).toBe(0.9)
    const same = Array.from({ length: 12 }, (_, i) => [scan(i, 35), scan(i, 35.05)]).flat()
    expect(arm(...same)).toBe(0.5)
    expect(noiseFloor([scan(0, 35), scan(0, 35)]).upperArm.pairs).toBe(1)
    expect(arm(scan(0, 35), scan(0, 37))).toBeGreaterThan(1.8)
    // Poor and unmeasured scans don't count.
    expect(arm(scan(0, 35), scan(0, 40, 'poor'))).toBe(1)
    expect(arm(scan(0, 35), scan(0, null))).toBe(1)
  })
  test('steady growth is not noise, jumping around is', () => {
    const over = (values: number[]) => arm(...values.map((v, i) => scan(i * 28, v)))
    expect(over([35, 36, 37])).toBe(1)
    expect(over([35, 36, 37, 38, 39, 40])).toBeLessThan(0.8)
    expect(over([35, 37, 35, 37, 35, 37])).toBeGreaterThan(1.8)
  })
  test('+0.5 cm is no real change, +2 cm is, and exactly the floor counts', () => {
    expect([change(35, 35.5, 1), change(35, 37, 1), change(35, 36, 1), change(36, 35.04, 1), change(35, 34, 1)]).toEqual([
      { cm: 0.5, real: false }, { cm: 2, real: true }, { cm: 1, real: true }, { cm: -1, real: true }, { cm: -1, real: true }
    ])
    expect(change(80, 81.4, START_NOISE.waist).real).toBe(false)
  })
  test('upper arm over 12 weeks needs scans far enough apart', () => {
    const now = addDays(START, 84)
    expect(armChange([scan(0, 35), scan(84, 36.5)], now)).toEqual({ cm: 1.5, real: true })
    expect(armChange([scan(40, 35), scan(84, 36.5)], now)).toBeNull()
    expect(armChange([scan(0, null), scan(84, 36.5)], now)).toBeNull()
    expect(armChange([], now)).toBeNull()
  })
  test('scans of one day are averaged', () => {
    expect(scanDays([scan(28, 36), scan(0, 35), scan(0, 35.4), scan(0, 50, 'poor')]).map((d) => [d.scans, d.girths.neck])).toEqual([[2, 35.2], [1, 36]])
  })
})
