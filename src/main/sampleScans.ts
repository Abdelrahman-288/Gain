import { addDays } from '../core/dates'
import { sampleData } from '../core/sample'
import { buildBody, merge, sheet, writeObj, type BodyShape } from '../scan/body'
import type { Scan } from '../shared/scan'
import { processScan, type Processed } from './processScan'

/** Three made-up scans over 12 weeks: arms and chest grow, thighs not enough to be sure, and calves and shoulders stay behind. */
export async function sampleScans(today: string): Promise<{ scan: Scan; files: Record<'scan' | 'mesh' | 'view', Uint8Array> }[]> {
  const { heightCm } = sampleData(today).profile.about
  const shapes: [number, BodyShape][] = [[-105, {}], [-84, { arms: 0.02 }], [-21, { arms: 0.3, chest: 0.4, thighs: 0.6, waist: 0.1 }]]
  const out: { scan: Scan; files: Processed['files'] }[] = []
  for (const [day, shape] of shapes) {
    const room = merge(buildBody({ ...shape, heightCm }, 1.5), sheet([-100, 0, -100], [200, 0, 0], [0, 0, 200]))
    const { report, files, measured } = (await processScan('sample.obj', writeObj(room), heightCm, undefined, undefined, { places: out[0]?.scan.measured?.places ?? null, first: null }))!
    out.push({ scan: { id: crypto.randomUUID(), date: addDays(today, day), name: 'Sample scan', turned: false, report, measured }, files })
  }
  return out
}
