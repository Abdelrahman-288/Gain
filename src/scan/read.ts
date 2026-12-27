import { openZip } from '../core/unzip'
import type { Mesh } from './mesh'

type Bytes = Uint8Array<ArrayBuffer>
export const SCAN_FILE = /\.(obj|glb|gltf|ply|zip)$/i
const INNER = /\.(obj|glb|gltf|ply)$/i
const damaged = () => new Error('This scan file is damaged or incomplete. Export it again.')
const NO_SURFACE = 'This file only has points, no surface. In the scanning app, export a mesh as OBJ or GLB instead of a point cloud or splat.'

/** Reads the shape from a scan file. Colours and textures are ignored. */
export async function readScan(name: string, bytes: Bytes): Promise<Mesh> {
  const read = async (n: string, b: Bytes, find: (file: string) => Promise<Bytes | null>): Promise<Mesh> => {
    if (/\.obj$/i.test(n)) return readObj(b)
    if (/\.ply$/i.test(n)) return readPly(b)
    if (/\.gl(b|tf)$/i.test(n)) return readGltf(b, find)
    if (/\.usdz$/i.test(n)) throw new Error("Gain can't read USDZ files. In the scanning app, export as OBJ or GLB instead.")
    throw new Error('Gain can read OBJ, GLB, glTF and PLY files, and ZIPs with one of them inside.')
  }
  let mesh: Mesh
  try {
    if (/\.zip$/i.test(name)) {
      const zip = openZip(bytes)
      const inner = scanInZip(zip.names)
      if (!inner) throw new Error('There is no OBJ, GLB, glTF or PLY file in this ZIP.')
      const folder = inner.slice(0, inner.lastIndexOf('/') + 1)
      const get = async (n: string) => (await zip.read(n)) as Bytes | null
      mesh = await read(inner, (await get(inner))!, (file) => get(folder + file))
    } else mesh = await read(name, bytes, async () => null)
  } catch (e) {
    throw e instanceof RangeError ? damaged() : e
  }
  const points = mesh.positions.length / 3
  if (!mesh.indices.length) throw new Error(points ? NO_SURFACE : 'There is no 3D shape in this file.')
  if (mesh.indices.some((i) => i >= points) || mesh.positions.some((x) => !Number.isFinite(x))) throw damaged()
  return mesh
}

/** Macs add hidden "__MACOSX" copies to ZIPs, which aren't scans. */
export const scanInZip = (names: string[]) => names.find((n) => INNER.test(n) && !/(^|\/)(__MACOSX|\._)/.test(n)) ?? null

/** Grows as needed, because the size isn't known before reading. */
function list<T extends Float32Array | Uint32Array>(make: (n: number) => T) {
  let data = make(65536)
  let n = 0
  return {
    push: (v: number) => {
      if (n === data.length) {
        const bigger = make(n * 2)
        bigger.set(data)
        data = bigger
      }
      data[n++] = v
    },
    done: () => data.slice(0, n) as T,
    size: () => n
  }
}

function readObj(bytes: Bytes): Mesh {
  const positions = list((n) => new Float32Array(n))
  const indices = list((n) => new Uint32Array(n))
  const decoder = new TextDecoder()
  let rest = ''
  const line = (l: string) => {
    if (l.startsWith('v ')) {
      const p = l.split(/\s+/)
      for (let k = 1; k < 4; k++) positions.push(Number(p[k]))
    } else if (l.startsWith('f ')) {
      // "7/2/3" is point/texture/normal. Negative numbers count back from the latest point.
      const at = l.trim().split(/\s+/).slice(1).map((c) => {
        const i = parseInt(c, 10)
        return i < 0 ? positions.size() / 3 + i : i - 1
      })
      for (let k = 2; k < at.length; k++) for (const i of [at[0]!, at[k - 1]!, at[k]!]) indices.push(i)
    }
  }
  // In parts: one string of a whole big file is more than JavaScript allows.
  for (let i = 0; i < bytes.length; i += 8_000_000) {
    const lines = (rest + decoder.decode(bytes.subarray(i, i + 8_000_000), { stream: true })).split('\n')
    rest = lines.pop()!
    lines.forEach(line)
  }
  line(rest)
  return { positions: positions.done(), indices: indices.done() }
}

const PLY_TYPES: Record<string, [size: number, read: (v: DataView, at: number, little: boolean) => number]> = {
  char: [1, (v, at) => v.getInt8(at)], uchar: [1, (v, at) => v.getUint8(at)],
  short: [2, (v, at, l) => v.getInt16(at, l)], ushort: [2, (v, at, l) => v.getUint16(at, l)],
  int: [4, (v, at, l) => v.getInt32(at, l)], uint: [4, (v, at, l) => v.getUint32(at, l)],
  float: [4, (v, at, l) => v.getFloat32(at, l)], double: [8, (v, at, l) => v.getFloat64(at, l)]
}
for (const [a, b] of [['int8', 'char'], ['uint8', 'uchar'], ['int16', 'short'], ['uint16', 'ushort'], ['int32', 'int'], ['uint32', 'uint'], ['float32', 'float'], ['float64', 'double']] as const) PLY_TYPES[a] = PLY_TYPES[b]!

function readPly(bytes: Bytes): Mesh {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 65536))
  const end = /end_header\r?\n/.exec(start)
  if (!start.startsWith('ply') || !end) throw damaged()
  const elements: { name: string; count: number; props: { name: string; type: string; count?: string }[] }[] = []
  let format = ''
  for (const l of start.slice(0, end.index).split(/\r?\n/)) {
    const w = l.trim().split(/\s+/)
    if (w[0] === 'format') format = w[1]!
    else if (w[0] === 'element') elements.push({ name: w[1]!, count: Number(w[2]), props: [] })
    else if (w[0] === 'property') elements.at(-1)!.props.push(w[1] === 'list' ? { name: w[4]!, type: w[3]!, count: w[2]! } : { name: w[2]!, type: w[1]! })
  }
  if (!elements.some((e) => e.name === 'face' && e.count > 0)) throw new Error(NO_SURFACE)
  let at = end.index + end[0].length
  let next: (type: string) => number
  if (format === 'ascii') {
    const words = /\S+/g
    const text = new TextDecoder('latin1').decode(bytes.subarray(at))
    next = () => {
      const w = words.exec(text)
      if (!w) throw damaged()
      return Number(w[0])
    }
  } else {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const little = format === 'binary_little_endian'
    next = (type) => {
      const t = PLY_TYPES[type]
      if (!t) throw damaged()
      const value = t[1](view, at, little)
      at += t[0]
      return value
    }
  }
  const positions = list((n) => new Float32Array(n))
  const indices = list((n) => new Uint32Array(n))
  for (const e of elements) {
    for (let i = 0; i < e.count; i++) {
      const point = [NaN, NaN, NaN]
      for (const p of e.props) {
        if (p.count === undefined) {
          const value = next(p.type)
          const axis = 'xyz'.indexOf(p.name)
          if (axis >= 0 && p.name.length === 1) point[axis] = value
          continue
        }
        const n = next(p.count)
        const corners: number[] = []
        for (let k = 0; k < n; k++) corners.push(next(p.type))
        if (e.name === 'face' && /^vertex_ind(ex|ices)$/.test(p.name)) for (let k = 2; k < n; k++) for (const c of [corners[0]!, corners[k - 1]!, corners[k]!]) indices.push(c)
      }
      if (e.name === 'vertex') point.forEach(positions.push)
    }
  }
  return { positions: positions.done(), indices: indices.done() }
}

type Gltf = {
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[]
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; mode?: number; extensions?: Record<string, unknown> }[] }[]
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[]
  bufferViews?: { buffer: number; byteOffset?: number; byteStride?: number }[]
  buffers?: { uri?: string; byteLength: number }[]
  extensionsRequired?: string[]
}

async function readGltf(bytes: Bytes, find: (file: string) => Promise<Bytes | null>): Promise<Mesh> {
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let json: Gltf
  let inside: Bytes | null = null
  if (head.getUint32(0, true) === 0x46546c67) {
    const size = head.getUint32(12, true)
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + size))) as Gltf
    if (bytes.length > 28 + size) inside = bytes.subarray(28 + size, 28 + size + head.getUint32(20 + size, true))
  } else json = JSON.parse(new TextDecoder().decode(bytes)) as Gltf
  const packed = json.extensionsRequired?.find((e) => /draco|meshopt|quantization/i.test(e))
  if (packed) throw new Error('This file is compressed in a way Gain can\'t read. Export it as OBJ instead.')

  const buffers = await Promise.all((json.buffers ?? []).map(async ({ uri }) => {
    if (!uri) return inside
    if (uri.startsWith('data:')) return Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    const file = await find(decodeURIComponent(uri))
    if (!file) throw new Error('This glTF file needs its other files too. Export it as GLB, or put them all in one ZIP.')
    return file
  }))
  const column = (index: number, width: number, put: (v: number) => void) => {
    const a = json.accessors![index]!
    const v = json.bufferViews![a.bufferView!]!
    const b = buffers[v.buffer]
    if (!b) throw damaged()
    const type = { 5121: 'uchar', 5123: 'ushort', 5125: 'uint', 5126: 'float' }[a.componentType]
    if (!type) throw damaged()
    const [size, get] = PLY_TYPES[type]!
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const stride = v.byteStride ?? size * width
    for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) put(get(view, start + i * stride + k * size, true))
  }
  const positions = list((n) => new Float32Array(n))
  const indices = list((n) => new Uint32Array(n))
  const visit = (index: number, parent: number[], depth: number) => {
    const node = json.nodes![index]!
    if (depth > 50) throw damaged()
    const m = multiply(parent, node.matrix ?? matrixOf(node.translation, node.rotation, node.scale))
    for (const p of node.mesh === undefined ? [] : json.meshes![node.mesh]!.primitives) {
      // Mode 4 is separate triangles, which is what scanning apps write.
      if ((p.mode ?? 4) !== 4) continue
      const first = positions.size() / 3
      const point: number[] = []
      column(p.attributes.POSITION!, 3, (v) => {
        if (point.push(v) < 3) return
        const [x, y, z] = point as [number, number, number]
        for (let r = 0; r < 3; r++) positions.push(m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!)
        point.length = 0
      })
      if (p.indices === undefined) for (let i = first; i < positions.size() / 3; i++) indices.push(i)
      else column(p.indices, 1, (i) => indices.push(first + i))
    }
    node.children?.forEach((c) => visit(c, m, depth + 1))
  }
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? json.nodes?.map((_, i) => i) ?? []
  roots.forEach((r) => visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0))
  return { positions: positions.done(), indices: indices.done() }
}

/** 4x4 matrices, column by column, as glTF stores them. */
const multiply = (a: number[], b: number[]) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)]! * b[(i >> 2) * 4 + k]!, 0))
function matrixOf(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]): number[] {
  const [x, y, z, w] = q as [number, number, number, number]
  return [
    ...[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)].map((v) => v * s[0]!), 0,
    ...[2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)].map((v) => v * s[1]!), 0,
    ...[2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)].map((v) => v * s[2]!), 0,
    ...t, 1
  ]
}
