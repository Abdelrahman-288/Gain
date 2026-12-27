import { gzipSync } from 'node:zlib'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { cleanScan } from '../scan/clean'
import { packMesh, pick, transform, unpackMesh } from '../scan/mesh'
import { readScan } from '../scan/read'
import { alignEitherWay } from '../scan/align'
import { HALF_TURN, measure, measuringHeight, swapSides } from '../scan/measure'
import type { Measured, Places, ReadAs, Report } from '../shared/scan'

const VIEW_TRIANGLES = 150_000
export type Processed = { report: Report; measured: Measured; /** Front and back were swapped to match the first scan. */ turned: boolean; files: { scan: Uint8Array; mesh: Uint8Array; view: Uint8Array } }

/** The shape every later scan is compared with, to notice swapped sides. */
export type FirstScan = { mesh: Uint8Array; turned: boolean }

/** From the scan file to everything Gain keeps. null = nobody of this height was found. */
export async function processScan(name: string, bytes: Uint8Array<ArrayBuffer>, heightCm: number, as?: ReadAs, step: (name: string) => void = () => {}, { places, first }: { places: Places | null; first: FirstScan | null } = { places: null, first: null }): Promise<Processed | null> {
  step('Reading the file')
  const cleaned = cleanScan(await readScan(name, bytes), heightCm, as, step)
  if (!cleaned) return null
  const { mesh, report } = cleaned
  step('Preparing the 3D view')
  await MeshoptSimplifier.ready
  const [indices] = MeshoptSimplifier.simplify(mesh.indices, mesh.positions, 3, Math.min(mesh.indices.length, VIEW_TRIANGLES * 3), 0.01)
  const view = pick({ positions: mesh.positions, indices }, () => true)
  step('Measuring')
  const height = measuringHeight(report.heightCm, heightCm)
  let turned = false
  if (first) {
    const shape = unpackMesh(first.mesh)
    turned = alignEitherWay(view, first.turned ? transform(shape, HALF_TURN) : shape, height, HALF_TURN).swapped
  }
  const measured = measure(mesh, height, false, places ?? undefined)
  step('Saving')
  return { report, turned, measured: turned ? swapSides(measured) : measured, files: { scan: gzipSync(bytes, { level: 6 }), mesh: packMesh(mesh), view: packMesh(view) } }
}
