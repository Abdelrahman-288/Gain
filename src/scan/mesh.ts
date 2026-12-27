/** Triangles only: three numbers per corner point, three corner numbers per triangle. */
export type Mesh = { positions: Float32Array; indices: Uint32Array }
export type Vec = [number, number, number]

export function bounds({ positions: p }: Mesh): { min: Vec; max: Vec } {
  const min: Vec = [Infinity, Infinity, Infinity]
  const max: Vec = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    const a = i % 3
    if (p[i]! < min[a]!) min[a] = p[i]!
    if (p[i]! > max[a]!) max[a] = p[i]!
  }
  return { min, max }
}

/** Applies a 3x3 matrix (rows) to every point, then a shift. */
export function transform({ positions: p, indices }: Mesh, m: number[], shift: Vec = [0, 0, 0]): Mesh {
  const out = new Float32Array(p.length)
  for (let i = 0; i < p.length; i += 3) {
    for (let r = 0; r < 3; r++) out[i + r] = m[r * 3]! * p[i]! + m[r * 3 + 1]! * p[i + 1]! + m[r * 3 + 2]! * p[i + 2]! + shift[r]!
  }
  return { positions: out, indices }
}

/** Keeps some triangles and drops points nobody uses any more. */
export function pick({ positions, indices }: Mesh, keep: (triangle: number) => boolean): Mesh {
  const map = new Int32Array(positions.length / 3).fill(-1)
  const out: Uint32Array = new Uint32Array(indices.length)
  let [n, points] = [0, 0]
  for (let t = 0; t < indices.length; t += 3) {
    if (!keep(t / 3)) continue
    for (let k = 0; k < 3; k++) {
      const v = indices[t + k]!
      if (map[v] === -1) map[v] = points++
      out[n++] = map[v]!
    }
  }
  const moved = new Float32Array(points * 3)
  for (let v = 0; v < map.length; v++) if (map[v] !== -1) for (let k = 0; k < 3; k++) moved[map[v]! * 3 + k] = positions[v * 3 + k]!
  return { positions: moved, indices: out.slice(0, n) }
}

/** Joins points at the same place. Files repeat points along the edges of a texture, which would look like cracks. */
export function weld(mesh: Mesh): Mesh {
  const { positions: p, indices } = mesh
  const { min, max } = bounds(mesh)
  const cell = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 1e5 || 1
  const count = p.length / 3
  const size = 2 ** Math.ceil(Math.log2(count * 2 + 1))
  const table = new Int32Array(size).fill(-1)
  const same = new Uint32Array(count)
  const at = (v: number, k: number) => Math.round((p[v * 3 + k]! - min[k]!) / cell)
  for (let v = 0; v < count; v++) {
    const [x, y, z] = [at(v, 0), at(v, 1), at(v, 2)]
    let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1)
    while (table[slot] !== -1 && !(at(table[slot]!, 0) === x && at(table[slot]!, 1) === y && at(table[slot]!, 2) === z)) slot = (slot + 1) & (size - 1)
    if (table[slot] === -1) table[slot] = v
    same[v] = table[slot]!
  }
  const joined = { positions: p, indices: indices.map((v) => same[v]!) }
  return pick(joined, (t) => {
    const [a, b, c] = [joined.indices[t * 3], joined.indices[t * 3 + 1], joined.indices[t * 3 + 2]]
    return a !== b && b !== c && a !== c
  })
}

/** Groups things that are linked to each other. */
export function groups(count: number) {
  const parent = Uint32Array.from({ length: count }, (_, i) => i)
  const find = (v: number) => {
    while (parent[v] !== v) v = parent[v] = parent[parent[v]!]!
    return v
  }
  return { find, join: (a: number, b: number) => void (parent[find(a)] = find(b)) }
}

/** The connected pieces: a function that gives each point the number of its piece. */
export function pieces({ positions, indices }: Mesh): (point: number) => number {
  const g = groups(positions.length / 3)
  for (let t = 0; t < indices.length; t += 3) {
    g.join(indices[t]!, indices[t + 1]!)
    g.join(indices[t]!, indices[t + 2]!)
  }
  return g.find
}

/** Area of a triangle, and how much it faces up or down (0 to 1). */
export function facing({ positions: p, indices }: Mesh, t: number): { area: number; flat: number } {
  const [a, b, c] = [indices[t * 3]! * 3, indices[t * 3 + 1]! * 3, indices[t * 3 + 2]! * 3]
  const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
  const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
  const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  const size = Math.sqrt(nx * nx + ny * ny + nz * nz)
  return { area: size / 2, flat: size ? Math.abs(ny) / size : 0 }
}

export type Segment = [x1: number, z1: number, x2: number, z2: number]
/** Two directions that span the plane across an axis. For straight up these are x and z. */
export function across([nx, ny, nz]: Vec): [Vec, Vec] {
  // Starts from x, or from z if the axis itself runs along x.
  const start: Vec = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 0, 1]
  const d = start[0] * nx + start[2] * nz
  const u: Vec = [start[0] - d * nx, -d * ny, start[2] - d * nz]
  const l = Math.hypot(...u)
  const [ux, uy, uz] = [u[0] / l, u[1] / l, u[2] / l]
  return [[ux, uy, uz], [uy * nz - uz * ny, uz * nx - ux * nz, ux * ny - uy * nx]]
}

/** Where a plane through `centre`, across `axis`, cuts the surface. Seen from the centre. */
export function slice({ positions: p, indices }: Mesh, centre: Vec, axis: Vec): Segment[] {
  const [u, v] = across(axis)
  const [cx, cy, cz] = centre
  const dot = (i: number, n: Vec) => (p[i]! - cx) * n[0] + (p[i + 1]! - cy) * n[1] + (p[i + 2]! - cz) * n[2]
  const out: Segment[] = []
  for (let t = 0; t < indices.length; t += 3) {
    const c = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3] as const
    const h = [dot(c[0], axis), dot(c[1], axis), dot(c[2], axis)] as const
    if (h[0] > 0 === h[1] > 0 && h[1] > 0 === h[2] > 0) continue
    const s: number[] = []
    for (let k = 0; k < 3; k++) {
      const [a, b] = [k, (k + 1) % 3] as [0 | 1 | 2, 0 | 1 | 2]
      if (h[a] > 0 === h[b] > 0) continue
      const f = h[a] / (h[a] - h[b])
      s.push(dot(c[a], u) * (1 - f) + dot(c[b], u) * f, dot(c[a], v) * (1 - f) + dot(c[b], v) * f)
    }
    out.push(s as unknown as Segment)
  }
  return out
}
export const sliceLevel = (mesh: Mesh, y: number): Segment[] => slice(mesh, [0, y, 0], [0, 1, 0])

/** Stored as: number of points, points, corners. */
export function packMesh({ positions, indices }: Mesh): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(4 + positions.byteLength + indices.byteLength)
  new DataView(out.buffer).setUint32(0, positions.length, true)
  out.set(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength), 4)
  out.set(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength), 4 + positions.byteLength)
  return out
}
export function unpackMesh(bytes: Uint8Array): Mesh {
  const data = bytes.slice().buffer
  const n = new DataView(data).getUint32(0, true)
  return { positions: new Float32Array(data, 4, n), indices: new Uint32Array(data, 4 + n * 4) }
}
