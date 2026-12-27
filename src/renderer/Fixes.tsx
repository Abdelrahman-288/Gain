import { allExercises } from '../core/exercises'
import { blockOn, changeStart } from '../core/plan'
import { applyFix, painStatus, type Fix } from '../core/progression'
import { sleepAverage } from '../core/verdict'
import { planFixes } from '../core/views'
import type { AppState } from '../shared/api'
import { bodyOf } from './meals'

/** Suggested plan changes for stalls and pain. Nothing changes until one is accepted. */
export function Fixes({ state, today, run }: { state: AppState; today: string; run: (work: () => Promise<void>) => void }) {
  const { training } = state
  const poorSleep = (sleepAverage(state.food, today)?.hours ?? 8) < 6
  const fixes = planFixes(training, state.profile!, today, poorSleep, bodyOf(state, today).growth)
  const block = blockOn(training.blocks, today)
  if (!fixes.length || !block) return null
  const accept = (fix: Fix) =>
    run(() => window.gain.saveBlock(applyFix(block, fix, changeStart(training.sessions, today), allExercises(training.custom)), { date: today, what: fix.what, why: fix.why }))
  return (
    <section className="fixes" aria-label="Suggested changes">
      <h2>Suggested changes</h2>
      <ul>
        {fixes.map((f) => (
          <li key={f.what}>
            <span>
              {f.what}
              <small>{f.why}</small>
            </span>
            <button type="button" aria-label={`Do it: ${f.what}`} onClick={() => accept(f)}>
              Do it
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function PainNotice({ state, today }: { state: AppState; today: string }) {
  const areas = painStatus(state.training.pains, today).filter((p) => p.seeDoctor)
  if (!areas.length) return null
  const names = areas.map((p) => (p.side === 'Both' ? p.area : `${p.side} ${p.area}`).toLowerCase()).join(', ')
  return (
    <p className="alert" role="note">
      Your pain ({names}) has lasted two weeks or was 7 or more out of 10. Please see a doctor or physiotherapist before training it again.
    </p>
  )
}
