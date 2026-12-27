import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { parentPort } from 'node:worker_threads'
import { compareBodies } from '../scan/change'
import { HALF_TURN, measure } from '../scan/measure'
import { transform, unpackMesh } from '../scan/mesh'
import { processScan, type FirstScan } from './processScan'
import type { Job } from './scans'

const MAX_MB = 600

const shown = ({ mesh, turned }: FirstScan) => (turned ? transform(unpackMesh(mesh), HALF_TURN) : unpackMesh(mesh))

async function work(job: Job, step: (name: string) => void) {
  if (job.kind === 'measure') return measure(unpackMesh(job.mesh), job.height, job.turned, job.places ?? undefined)
  if (job.kind === 'compare') return compareBodies(shown(job.now), shown(job.before), job.height)
  if (statSync(job.path).size > MAX_MB * 1e6) throw new Error(`This file is larger than ${MAX_MB} MB. Export the scan with fewer details.`)
  return processScan(basename(job.path), new Uint8Array(readFileSync(job.path)), job.heightCm, job.as, step, job)
}

parentPort!.on('message', async (job: Job) => {
  try {
    parentPort!.postMessage({ done: await work(job, (step) => parentPort!.postMessage({ step })) })
  } catch (e) {
    parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
})
