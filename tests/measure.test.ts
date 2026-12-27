import { describe, expect, test } from 'vitest'
import { bodyParts, buildBody, type BodyShape } from '../src/scan/body'
import { girthAt, measure, swapSides, tapeAround } from '../src/scan/measure'
import { pick, transform, type Mesh, type Vec } from '../src/scan/mesh'
import { SITES, type Site } from '../src/shared/scan'

function dice(seed = 1) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
}
const noisy = (m: Mesh, cm: number, seed = 1): Mesh => {
  const roll = dice(seed)
  return { positions: m.positions.map((v) => v + (roll() + roll() + roll() - 1.5) * cm), indices: m.indices }
}
const without = (m: Mesh, gone: (x: number, y: number, z: number) => boolean) => pick(m, (t) => {
  const c = [0, 1, 2].map((a) => [0, 1, 2].reduce((s, k) => s + m.positions[m.indices[t * 3 + k]! * 3 + a]!, 0) / 3) as Vec
  return !gone(...c)
})
/** An upright tube, 40 cm long, from radius r1 at the bottom to r2 at the top. `flat` squeezes it. */
function tube(r1: number, r2: number, flat = 1, around = 120): Mesh {
  const positions: number[] = []
  const indices: number[] = []
  for (let j = 0; j <= 40; j++) for (let i = 0; i < around; i++) {
    const [r, a] = [r1 + ((r2 - r1) * j) / 40, (i / around) * 2 * Math.PI]
    positions.push(r * Math.cos(a), j - 20, r * flat * Math.sin(a))
  }
  for (let j = 0; j < 40; j++) for (let i = 0; i < around; i++) {
    const [a, b] = [j * around + i, j * around + ((i + 1) % around)]
    indices.push(a, b, b + around, a, b + around, a + around)
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) }
}
const UP: Vec = [0, 1, 0]
const level = (m: Mesh) => girthAt(m, { centre: [0, 0, 0], axis: UP })
const ellipse = (a: number, b: number) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))

describe('like a tape', () => {
  test('tubes, ovals and tapered limbs within 2 mm', () => {
    for (const [m, want] of [[tube(5, 5), 10 * Math.PI], [tube(15, 15), 30 * Math.PI], [tube(18, 18, 0.7), ellipse(18, 12.6)], [tube(6, 4), 10 * Math.PI]] as const) {
      expect(Math.abs(level(m)!.cm - want)).toBeLessThan(0.2)
    }
  })
  test('across the limb, not level, when it is tilted', () => {
    const [c, s] = [Math.cos(0.7), Math.sin(0.7)]
    const m = transform(tube(5, 5), [c, -s, 0, s, c, 0, 0, 0, 1], [30, 100, 5])
    expect(Math.abs(girthAt(m, { centre: [29, 100, 6], axis: [-s, c, 0] })!.cm - 10 * Math.PI)).toBeLessThan(0.2)
    expect(girthAt(m, { centre: [30, 100, 5], axis: UP })!.cm).toBeGreaterThan(34)
  })
  test('scan-like noise: within 5 mm', () => {
    for (const seed of [1, 2, 3]) for (const [r, want] of [[5, 10 * Math.PI], [15, 30 * Math.PI]] as const) {
      expect(Math.abs(level(noisy(tube(r, r), 0.6, seed))!.cm - want)).toBeLessThan(0.5)
    }
  })
  test('goes straight over hollows', () => {
    expect(tapeAround([[0, 0], [10, 0], [5, 1], [10, 10], [0, 10], [2, 5]])).toBeCloseTo(40)
  })
  test('small gaps are bridged, large ones are not guessed', () => {
    const gap = (deg: number) => without(tube(8, 8), (x, _y, z) => Math.abs(Math.atan2(z, x)) < (deg * Math.PI) / 360)
    expect(Math.abs(level(gap(25))!.cm - 16 * Math.PI)).toBeLessThan(0.4)
    expect(level(gap(70))).toBeNull()
    expect(girthAt(tube(5, 5), { centre: [0, 90, 0], axis: UP })).toBeNull()
  })
})

describe('a whole body', { timeout: 30_000 }, () => {
  const H = 180
  const at = (shape: BodyShape, places?: ReturnType<typeof measure>['places'], step = 1.25) => measure(buildBody(shape, step), H, false, places)
  const first = at({})
  const places = first.places
  const diff = (m: ReturnType<typeof measure>, s: Site) => m.girths[s]! - first.girths[s]!

  test('finds every place, and the sizes are right', () => {
    for (const s of SITES) expect(first.girths[s], s).not.toBeNull()
    // A finer mesh: a coarse one cuts corners, which makes it really smaller.
    const fine = at({}, undefined, 1)
    // The known radius of the made-up arm and leg at the middle of each slice.
    for (const s of ['upperArmL', 'upperArmR', 'forearmL', 'thighL', 'thighR', 'calfL'] as const) {
      const c = fine.slices[s]!.centre
      const near = bodyParts().map(({ a, b, ra, rb }) => {
        const d = [0, 1, 2].map((k) => b[k]! - a[k]!)
        const t = [0, 1, 2].reduce((sum, k) => sum + (c[k]! - a[k]!) * d[k]!, 0) / d.reduce((sum, v) => sum + v * v, 0)
        const off = Math.hypot(...[0, 1, 2].map((k) => a[k]! + d[k]! * t - c[k]!))
        return { off: t < 0 || t > 1 ? 99 : off, r: ra + (rb - ra) * t }
      }).sort((a, b) => a.off - b.off)[0]!
      expect(near.off, s).toBeLessThan(1)
      expect(Math.abs(fine.girths[s]! - 2 * Math.PI * near.r), s).toBeLessThan(0.4)
    }
    expect(places.waist).toBeGreaterThan(0.55)
    for (const v of Object.values(first.volumes)) expect(v).toBeGreaterThan(0.5)
  })
  test('growth shows where it happened, and only there', () => {
    // 0.3 cm more radius is about 1.9 cm around.
    const arms = at({ arms: 0.3 }, places)
    expect(diff(arms, 'upperArmL')).toBeGreaterThan(1.6)
    expect(diff(arms, 'upperArmL')).toBeLessThan(2.2)
    for (const s of ['neck', 'chest', 'waist', 'hips', 'thighL', 'calfR'] as const) expect(Math.abs(diff(arms, s)), s).toBeLessThan(0.3)
    expect(arms.volumes.upperArmL!).toBeGreaterThan(first.volumes.upperArmL! * 1.08)
    const legs = at({ thighs: 0.3, waist: 1 }, places)
    expect(diff(legs, 'thighR')).toBeGreaterThan(0.6)
    expect(diff(legs, 'waist')).toBeGreaterThan(3)
    expect(Math.abs(diff(legs, 'upperArmL'))).toBeLessThan(0.3)
  })
  test('arms at another angle are not growth', () => {
    for (const armAngle of [30, 34, 45]) {
      const m = at({ armAngle }, places)
      for (const s of ['upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'chest', 'waist'] as const) expect(Math.abs(diff(m, s)), `${s} at ${armAngle}`).toBeLessThan(0.5)
      expect(Math.abs(diff(m, 'shoulders')), `shoulders at ${armAngle}`).toBeLessThan(1.5)
    }
  })
  test('noise of a phone scan stays under half a centimetre', () => {
    const body = buildBody({}, 1.25)
    // Every point moved by itself, up to 6 mm. The last one, up to 9 mm, is rougher than a scan should be.
    for (const [cm, seed, limit] of [[0.4, 1, 0.5], [0.4, 2, 0.5], [0.4, 3, 0.5], [0.6, 4, 0.7]] as const) {
      const m = measure(noisy(body, cm, seed * 7919), H, false, places)
      for (const s of SITES) expect(Math.abs(diff(m, s)), `${s}, ${seed}`).toBeLessThan(limit)
    }
  })
  test('touching thighs, a missing arm and holes give no number', () => {
    const lost = measure(without(buildBody({}, 1.5), (x, y) => x > 25 && y < 130), H, false, places)
    expect([lost.girths.upperArmL, lost.girths.forearmL]).toEqual([null, null])
    expect(lost.girths.upperArmR).not.toBeNull()
    const hole = measure(without(buildBody({}, 1.5), (_x, y, z) => z > 1 && Math.abs(y - places.waist * H) < 5), H, false, places)
    expect(hole.girths.waist).toBeNull()
    expect(hole.girths.hips).not.toBeNull()
    const thick = at({ thighs: 12 }, places, 1.5)
    expect(thick.girths.thighL).toBeNull()
  })
  test('arms that touch the body are never measured as part of it', () => {
    for (const armAngle of [4, 10, 14, 18, 22, 26]) {
      const m = at({ armAngle }, places, 1.5)
      for (const s of ['chest', 'waist', 'hips'] as const) expect(m.girths[s] === null || Math.abs(diff(m, s)) < 1, `${s} at ${armAngle}: ${m.girths[s]}`).toBe(true)
      expect(m.volumes.torso === null || Math.abs(m.volumes.torso / first.volumes.torso! - 1) < 0.05, `torso at ${armAngle}`).toBe(true)
    }
    const down = at({ armAngle: 4 }, places, 1.5)
    expect([down.girths.chest, down.girths.waist, down.girths.hips, down.volumes.torso]).toEqual([null, null, null, null])
    expect(Math.abs(diff(down, 'neck'))).toBeLessThan(0.5)
    expect(Math.abs(diff(down, 'calfL'))).toBeLessThan(0.5)
    // Still measured in the pose from the guide, also when the hands are missing.
    for (const armAngle of [30, 38, 45]) expect(at({ armAngle }, places, 1.5).girths.hips, `hips at ${armAngle}`).not.toBeNull()
    expect(measure(without(buildBody({}, 1.5), (x, y) => Math.abs(x) > 25 && y < 100), H, false, places).girths.hips).not.toBeNull()
  })
  test('front and back swapped: left becomes right', () => {
    const one = without(buildBody({}, 1.5), (x, y) => x > 25 && y < 130)
    const [normal, turned] = [measure(one, H, false, places), measure(one, H, true, places)]
    expect([turned.girths.forearmR, turned.girths.forearmL === null]).toEqual([null, false])
    const swapped = swapSides(normal)
    for (const s of SITES) {
      if (turned.girths[s] === null) expect(swapped.girths[s]).toBeNull()
      else expect(swapped.girths[s]!).toBeCloseTo(turned.girths[s]!, 0)
    }
    expect(swapSides(swapped)).toEqual(normal)
    expect(swapped.slices.thighL!.centre[0]).toBeGreaterThan(0)
  })
  test('a large scan is measured in seconds, and splitting triangles changes nothing', () => {
    let m = buildBody({}, 1.25)
    const small = measure(m, H, false, places)
    for (let round = 0; round < 2; round++) {
      const p = Array.from(m.positions)
      const out: number[] = []
      const mid = (a: number, b: number) => p.push(...[0, 1, 2].map((k) => (p[a * 3 + k]! + p[b * 3 + k]!) / 2)) / 3 - 1
      for (let t = 0; t < m.indices.length; t += 3) {
        const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!]
        const [x, y, z] = [mid(a, b), mid(b, c), mid(c, a)]
        out.push(a, x, z, x, b, y, z, y, c, x, y, z)
      }
      m = { positions: new Float32Array(p), indices: new Uint32Array(out) }
    }
    expect(m.indices.length / 3).toBeGreaterThan(400_000)
    const started = performance.now()
    const large = measure(m, H, false, places)
    expect(performance.now() - started).toBeLessThan(8000)
    for (const s of SITES) expect(Math.abs(large.girths[s]! - small.girths[s]!), s).toBeLessThan(0.11)
  })
})
