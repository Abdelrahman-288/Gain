import { describe, expect, test } from 'vitest'
import { mapClass, mapSummary, START_NOISE } from '../src/core/noise'
import { move } from '../src/scan/align'
import { buildBody, type BodyShape } from '../src/scan/body'
import { compareBodies } from '../src/scan/change'
import { transform, type Mesh, type Vec } from '../src/scan/mesh'
import { SITES, type Site } from '../src/shared/scan'

const H = 180
const STEP = 1.25
const first = buildBody({}, STEP)
const body = (shape: BodyShape) => buildBody(shape, STEP)
const noisy = (m: Mesh, cm: number, seed: number): Mesh => {
  const roll = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  return { positions: m.positions.map((v) => v + (roll() + roll() + roll() - 1.5) * cm), indices: m.indices }
}
const of = (c: NonNullable<ReturnType<typeof compareBodies>>, site: Site) => {
  const list = [...c.distance].filter((_, i) => c.site[i] === SITES.indexOf(site))
  return { mean: list.reduce((a, b) => a + b, 0) / list.length, count: list.length }
}
const share = (c: NonNullable<ReturnType<typeof compareBodies>>, site: Site) => mapSummary(c, START_NOISE).find((s) => s.site === site)!

describe('change map', { timeout: 30_000 }, () => {
  test('the same body is grey everywhere, also turned and moved', () => {
    const [cos, sin] = [Math.cos(0.1), Math.sin(0.1)]
    const c = compareBodies(transform(first, [cos, 0, sin, 0, 1, 0, -sin, 0, cos], [1.5, 0, -1]), first, H)!
    for (const s of SITES) {
      expect(of(c, s).count, s).toBeGreaterThan(20)
      expect(Math.abs(of(c, s).mean), s).toBeLessThan(0.05)
      expect(share(c, s).same, s).toBeGreaterThan(0.99)
    }
    // Moves the earlier scan onto the later one.
    const p = move(c.turn, c.shift, [10, 120, 5])
    const want: Vec = [cos * 10 + sin * 5 + 1.5, 120, -sin * 10 + cos * 5 - 1]
    expect(Math.hypot(p[0] - want[0], p[1] - want[1], p[2] - want[2])).toBeLessThan(0.1)
  })
  test('growth shows where it is, as much as it is, and nowhere else', () => {
    const c = compareBodies(body({ arms: 0.5, thighs: -1 }), first, H)!
    for (const s of ['upperArmL', 'upperArmR'] as const) {
      expect(Math.abs(of(c, s).mean - 0.5), s).toBeLessThan(0.08)
      expect(share(c, s).grew + share(c, s).little, s).toBeGreaterThan(0.9)
    }
    expect(share(c, 'thighL').smaller).toBeGreaterThan(0.3)
    for (const s of ['neck', 'waist', 'chest'] as const) expect(share(c, s).same, s).toBeGreaterThan(0.95)
  })
  test('a chest that grew all around shows it on every side, and the rest stays', () => {
    const turn = [Math.cos(0.06), 0, Math.sin(0.06), 0, 1, 0, -Math.sin(0.06), 0, Math.cos(0.06)]
    for (const shape of [{ chest: 0.5 }, { chest: 0.5, arms: 0.3, thighs: 0.6, waist: 0.1 }]) for (const noise of [0, 0.4]) {
      const now = transform(noisy(body(shape), noise, 9), turn, [1, 0, -1])
      const c = compareBodies(now, noisy(first, noise, 31), H)!
      const mean = (site: Site, axis: 0 | 2, sign: number) => {
        const list = [...c.distance].filter((_, i) => c.site[i] === SITES.indexOf(site) && (now.positions[i * 3 + axis]! - (axis ? -1 : 1)) * sign > 0)
        return list.reduce((a, b) => a + b, 0) / list.length
      }
      for (const axis of [0, 2] as const) for (const site of ['waist', 'chest'] as const) {
        expect(Math.abs(mean(site, axis, 1) - mean(site, axis, -1)), `${site} ${axis ? 'front and back' : 'left and right'} ${JSON.stringify(shape)} ${noise}`).toBeLessThan(0.1)
      }
      expect(share(c, 'waist').same).toBeGreaterThan(0.95)
    }
  })
  test('arms held differently are not growth', () => {
    for (const armAngle of [32, 44]) {
      const c = compareBodies(body({ armAngle }), first, H)!
      for (const s of SITES) if (s !== 'shoulders') expect(share(c, s).same, `${s} at ${armAngle}`).toBeGreaterThan(0.93)
      const { grew, little, smaller } = share(c, 'shoulders')
      expect(grew + little + smaller, `shoulders at ${armAngle}`).toBeLessThan(0.1)
    }
  })
  test('noise of a phone scan stays grey, and growth still shows through it', () => {
    const c = compareBodies(noisy(first, 0.6, 5), noisy(first, 0.6, 77), H)!
    for (const s of SITES) expect(share(c, s).same, s).toBeGreaterThan(0.9)
    const grown = compareBodies(noisy(body({ arms: 0.6 }), 0.6, 5), noisy(first, 0.6, 77), H)!
    expect(share(grown, 'upperArmL').grew + share(grown, 'upperArmL').little).toBeGreaterThan(0.85)
  })
  test('hands, feet and head are not tracked, and neither are arms that touch the body', () => {
    const c = compareBodies(first, first, H)!
    for (let i = 0; i < c.site.length; i++) {
      const y = first.positions[i * 3 + 1]!
      if (y > 0.87 * H || y < 0.05 * H) expect(c.site[i]).toBe(255)
    }
    const down = compareBodies(body({ armAngle: 4 }), first, H)!
    expect(of(down, 'upperArmL').count).toBe(0)
    expect(of(down, 'calfL').count).toBeGreaterThan(20)
    for (const s of ['chest', 'waist', 'hips'] as const) expect(share(down, s)?.grew ?? 0, s).toBeLessThan(0.02)
  })
  test('something else gives up, and inside-out files work', () => {
    expect(compareBodies(transform(first, [0.2, 0, 0, 0, 0.2, 0, 0, 0, 0.2]), first, H)).toBeNull()
    const inside = (m: Mesh): Mesh => ({ positions: m.positions, indices: m.indices.map((_, i, all) => all[i - (i % 3) + [0, 2, 1][i % 3]!]!) })
    const c = compareBodies(inside(body({ arms: 0.5 })), inside(first), H)!
    expect(of(c, 'upperArmL').mean).toBeGreaterThan(0.4)
  })
  test('classes at their limits', () => {
    // 1 cm around is 0.159 cm outward, and the map asks for 1.5 times that.
    expect([0, 0.23, 0.24, 0.47, 0.48, -0.23, -0.24, NaN].map((d) => mapClass(d, 1))).toEqual(['same', 'same', 'little', 'little', 'grew', 'same', 'smaller', 'none'])
  })
})
