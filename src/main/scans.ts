import type { Worker } from 'node:worker_threads'
import type { Comparison, Measured, Places, ReadAs } from '../shared/scan'
import type { FirstScan, Processed } from './processScan'
import createWorker from './scan.worker?nodeWorker'

type ImportJob = { kind: 'import'; path: string; heightCm: number; as: ReadAs | undefined; places: Places | null; first: FirstScan | null }
type MeasureJob = { kind: 'measure'; mesh: Uint8Array; height: number; turned: boolean; places: Places | null }
type CompareJob = { kind: 'compare'; now: FirstScan; before: FirstScan; height: number }
export type Job = ImportJob | MeasureJob | CompareJob
type Result = Processed | Measured | Comparison | null
let running: { worker: Worker; stop: () => void } | null = null

/** Does the heavy work on a scan in its own thread. 'cancelled' = the user stopped it. */
export function runJob(job: ImportJob, step: (name: string) => void): Promise<Processed | null | 'cancelled'>
export function runJob(job: MeasureJob, step: (name: string) => void): Promise<Measured | 'cancelled'>
export function runJob(job: CompareJob, step: (name: string) => void): Promise<Comparison | null | 'cancelled'>
export function runJob(job: Job, step: (name: string) => void): Promise<Result | 'cancelled'> {
  if (running) throw new Error('Gain is still working on another scan.')
  return new Promise<Result | 'cancelled'>((resolve, reject) => {
    const worker = createWorker({})
    running = { worker, stop: () => resolve('cancelled') }
    worker.on('message', (m: { step: string } | { done: Result } | { error: string }) => {
      if ('step' in m) step(m.step)
      else if ('done' in m) resolve(m.done)
      else reject(new Error(m.error))
    })
    worker.once('error', () => reject(new Error("This scan couldn't be processed. It may be too large. Export it with fewer details.")))
    worker.postMessage(job)
  }).finally(() => {
    void running?.worker.terminate()
    running = null
  })
}
export const cancelScan = () => running?.stop()
