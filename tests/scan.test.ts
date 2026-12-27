import { describe, expect, test } from 'vitest'
import { buildBody, merge, sheet, writeObj } from '../src/scan/body'
import { cleanScan, sections } from '../src/scan/clean'
import { bounds, packMesh, pick, sliceLevel, transform, unpackMesh, type Mesh, type Vec } from '../src/scan/mesh'
import { readScan } from '../src/scan/read'

const H = 180
const body = buildBody({}, 1.5)
const floor = sheet([-110, 0, -100], [220, 0, 0], [0, 0, 200])
const room = merge(body, floor)
/** Always the same "random" numbers. */
function dice(seed = 1) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
}
const noisy = (m: Mesh, cm: number): Mesh => {
  const roll = dice()
  return { positions: m.positions.map((v) => v + (roll() + roll() + roll() - 1.5) * cm), indices: m.indices }
}
const spin = (deg: number) => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  return [c, 0, s, 0, 1, 0, -s, 0, c]
}
/** The mesh without the triangles whose middle passes a test. */
const without = (m: Mesh, gone: (x: number, y: number, z: number) => boolean) => pick(m, (t) => {
  const c = [0, 1, 2].map((a) => [0, 1, 2].reduce((s, k) => s + m.positions[m.indices[t * 3 + k]! * 3 + a]!, 0) / 3) as Vec
  return !gone(...c)
})
const clean = (m: Mesh, h = H) => cleanScan(m, h)!

describe('cleaning a scan', () => {
  test('a clean body on a floor is good, and the floor is gone', () => {
    const { mesh, report } = clean(room)
    expect(report).toMatchObject({ unit: 'cm', up: 'y', quality: 'good', issues: [] })
    expect(Math.abs(report.heightCm - H)).toBeLessThan(0.7)
    const { min, max } = bounds(mesh)
    expect(max[0] - min[0]).toBeLessThan(135)
    expect(min[1]).toBeGreaterThan(1)
  })

  test('every unit and direction is found, with or without a floor', () => {
    // Undoes what each setting does, so the file really is in that unit and direction.
    const files = { y: [1, 0, 0, 0, 1, 0, 0, 0, 1], '-y': [1, 0, 0, 0, -1, 0, 0, 0, -1], z: [1, 0, 0, 0, 0, -1, 0, 1, 0], '-z': [1, 0, 0, 0, 0, 1, 0, -1, 0], x: [0, 1, 0, -1, 0, 0, 0, 0, 1], '-x': [0, -1, 0, 1, 0, 0, 0, 0, 1] }
    const small = buildBody({}, 2.5)
    for (const source of [merge(small, floor), small]) {
      for (const [up, m] of Object.entries(files)) {
        for (const [unit, size] of [['m', 0.01], ['cm', 1], ['mm', 10], ['in', 1 / 2.54]] as const) {
          const { report, mesh } = clean(transform(source, m.map((v) => v * size)))
          expect({ up: report.up, unit: report.unit }).toEqual({ up, unit })
          // Toes in front, and not mirrored: the made-up body is symmetric, so front and up are enough.
          expect(bounds(mesh).max[2]).toBeGreaterThan(10)
        }
      }
    }
  })

  test('faces forward from any angle, standing in the middle', () => {
    for (const angle of [0, 40, 90, 170, 260]) {
      const { mesh, report } = clean(transform(room, spin(angle), [300, 40, -70]))
      expect(report.issues).toEqual([])
      const { min, max } = bounds(mesh)
      expect(Math.abs(max[0] + min[0])).toBeLessThan(3)
      expect(max[0]).toBeGreaterThan(55)
      expect(max[2]).toBeGreaterThan(-min[2])
    }
  })

  test('left stays left', () => {
    const noLeftHand = merge(without(body, (x) => x > 48), floor)
    for (const angle of [0, 120, 200]) {
      const { min, max } = bounds(clean(transform(noLeftHand, spin(angle))).mesh)
      expect(max[0]).toBeLessThan(50)
      expect(min[0]).toBeLessThan(-55)
    }
  })

  test('scan-like noise, a tilted floor, walls and furniture', () => {
    const [c, s] = [Math.cos(0.05), Math.sin(0.05)]
    const wall = sheet([-110, 0, -100], [220, 0, 0], [0, 240, 0])
    const box = merge(sheet([70, 45, -60], [40, 0, 0], [0, 0, 40], 10), sheet([70, 0, -60], [40, 0, 0], [0, 45, 0], 10))
    const messy = transform(noisy(merge(body, floor, wall, box), 0.8), [1, 0, 0, 0, c, -s, 0, s, c])
    const { report, mesh } = clean(messy)
    expect(report.quality).toBe('good')
    expect(Math.abs(report.heightCm - H)).toBeLessThan(2)
    const { min, max } = bounds(mesh)
    expect(max[0] - min[0]).toBeLessThan(140)
  })

  test('says what is wrong', () => {
    const issues = (m: Mesh, h = H) => {
      const { report } = clean(merge(m, floor), h)
      return [report.quality, ...report.issues]
    }
    expect(issues(body, 175)).toEqual(['warnings', 'height'])
    expect(issues(body, 178)).toEqual(['good'])
    expect(issues(without(body, (x, y) => x > 28 && y < 140))).toEqual(['warnings', expect.stringMatching('holes|one-arm'), 'one-arm'].slice(0, 3).filter((v, i, a) => a.indexOf(v) === i))
    expect(issues(buildBody({ armAngle: 4 }, 1.5))).toEqual(['warnings', 'arms'])
    expect(issues(without(body, (x, y, z) => z > 5 && y > 100 && y < 135 && Math.abs(x) < 12))).toEqual(['warnings', 'holes'])
    expect(issues(without(body, (_x, y, z) => z > 2 && y > 60 && y < 140))[0]).toBe('poor')
    expect(issues(merge(body, transform(body, [1, 0, 0, 0, 1, 0, 0, 0, 1], [2.5, 0, 1.5])))).toContain('moved')
    expect(clean(body).report).toMatchObject({ quality: 'good', issues: ['no-floor'] })
  })

  test('asks when nobody of that height is there, and then does as told', () => {
    const child = merge(buildBody({ heightCm: 120 }, 2), floor)
    expect(cleanScan(child, H)).toBeNull()
    const { report } = cleanScan(child, H, { unit: 'cm', up: 'y' })!
    expect(report.quality).toBe('poor')
    expect(Math.abs(report.heightCm - 120)).toBeLessThan(1)
  })

  test('an arm cut off at the elbow by a small gap is kept', () => {
    const cut = without(body, (x, y) => x > 34 && y > 116 && y < 119)
    expect(bounds(clean(merge(cut, floor)).mesh).min[0]).toBeLessThan(-55)
    expect(bounds(clean(merge(cut, floor)).mesh).max[0]).toBeGreaterThan(55)
  })
  test('slices find arms, trunk and legs', () => {
    expect([0.25, 0.62, 0.95].map((f) => sections(sliceLevel(body, f * H)).length)).toEqual([2, 3, 1])
  })
})

describe('reading scan files', () => {
  const quad: Mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }
  const text = (s: string) => new TextEncoder().encode(s)
  const same = (m: Mesh) => expect([[...m.positions], [...m.indices]]).toEqual([[...quad.positions], [...quad.indices]])
  const glb = (json: object, bin: Uint8Array) => {
    let j = JSON.stringify(json)
    while (j.length % 4) j += ' '
    const out = new Uint8Array(28 + j.length + bin.length)
    const v = new DataView(out.buffer)
    ;[0x46546c67, 2, out.length, j.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true))
    out.set(text(j), 20)
    v.setUint32(20 + j.length, bin.length, true)
    v.setUint32(24 + j.length, 0x004e4942, true)
    out.set(bin, 28 + j.length)
    return out
  }
  const bin = new Uint8Array(48 + 12)
  bin.set(new Uint8Array(quad.positions.buffer), 0)
  bin.set(new Uint8Array(new Uint16Array(quad.indices).buffer), 48)
  const gltf = { scenes: [{ nodes: [0] }], nodes: [{ children: [1], scale: [2, 2, 2] }, { mesh: 0, translation: [1, 0, 0], rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' }], bufferViews: [{ buffer: 0 }, { buffer: 0, byteOffset: 48 }], buffers: [{ byteLength: 60 }] }

  test('OBJ with textures, four-sided faces and negative numbers', async () => {
    same(await readScan('a.OBJ', text('mtllib x.mtl\nv 0 0 0 1 1 1\r\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nf 1/1 2/1/1 3//1 4\n')))
    same(await readScan('a.obj', text('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4 -3 -2 -1')))
    const back = await readScan('b.obj', writeObj(body))
    expect(back.indices).toEqual(body.indices)
  })
  test('PLY as text and as binary, both byte orders', async () => {
    same(await readScan('a.ply', text('ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 9\n1 0 0 9\n1 1 0 9\n0 1 0 9\n4 0 1 2 3\n')))
    for (const little of [true, false]) {
      const head = text(`ply\nformat binary_${little ? 'little' : 'big'}_endian 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 2\nproperty list uchar uint vertex_index\nend_header\n`)
      const out = new Uint8Array(head.length + 48 + 26)
      out.set(head)
      const v = new DataView(out.buffer, head.length)
      quad.positions.forEach((n, i) => v.setFloat32(i * 4, n, little))
      quad.indices.forEach((n, i) => {
        v.setUint8(48 + Math.floor(i / 3) * 13, 3)
        v.setUint32(49 + Math.floor(i / 3) * 13 + (i % 3) * 4, n, little)
      })
      same(await readScan('a.ply', out))
    }
  })
  test('GLB and glTF, with parts moved, turned and scaled', async () => {
    const want = [2, 0, 0, 2, 2, 0, 0, 2, 0, 0, 0, 0]
    const near = (m: Mesh) => m.positions.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 5))
    near(await readScan('a.glb', glb(gltf, bin)))
    const inline = { ...gltf, buffers: [{ byteLength: 60, uri: `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}` }] }
    near(await readScan('a.gltf', text(JSON.stringify(inline))))
    await expect(readScan('a.gltf', text(JSON.stringify({ ...gltf, buffers: [{ uri: 'a.bin' }] })))).rejects.toThrow('Export it as GLB')
    await expect(readScan('a.glb', glb({ ...gltf, extensionsRequired: ['KHR_draco_mesh_compression'] }, bin))).rejects.toThrow('as OBJ')
  })
  test('wrong and damaged files say what to do', async () => {
    const splat = 'ply\nformat binary_little_endian 1.0\nelement vertex 4\nproperty float x\nproperty float f_dc_0\nend_header\n'
    await expect(readScan('a.ply', text(splat))).rejects.toThrow('export a mesh as OBJ or GLB')
    await expect(readScan('a.usdz', text('x'))).rejects.toThrow('USDZ')
    await expect(readScan('a.obj', text('v 0 0 0\nf 1 2 3'))).rejects.toThrow('damaged')
    await expect(readScan('a.obj', text('hello'))).rejects.toThrow('no 3D shape')
    await expect(readScan('a.glb', glb(gltf, bin).slice(0, -20))).rejects.toThrow('damaged')
    await expect(readScan('a.zip', text('x'.repeat(50)))).rejects.toThrow('ZIP')
  })
  test('stored shapes come back the same', () => same(unpackMesh(packMesh(quad))))
})
