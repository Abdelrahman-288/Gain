import { useState } from 'react'
import { niceDate } from '../core/dates'
import { sessionText, targetText, weightText, type Upcoming } from '../core/views'
import type { Unit } from '../shared/units'

/** The next workout with warm-ups, to copy to a phone or print. */
export function NextSession({ next, unit, onError, label }: { next: Upcoming; unit: Unit; onError: (e: unknown) => void; label?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    window.gain.copyText(sessionText(next, unit)).then(() => setCopied(true)).catch(onError)
  return (
    <div className="print">
      <h2>
        {label && `${label}: `}{next.name}, {niceDate(next.date)}
      </h2>
      {next.light && <p className="hint">Light week: fewer sets and less weight, so you recover.</p>}
      {next.warmUp && (
        <p>
          Warm up with {next.warmUp.exercise.name}: {next.warmUp.sets.map((s) => `${weightText(s.weightKg, next.warmUp!.exercise, unit)} × ${s.reps}`).join(', then ')}.
        </p>
      )}
      <table>
        <thead>
          <tr>
            <th scope="col">Exercise</th>
            <th scope="col">Do this</th>
            <th scope="col">Why</th>
          </tr>
        </thead>
        <tbody>
          {next.rows.map(({ exercise, target }) => (
            <tr key={exercise.id}>
              <th scope="row">{exercise.name}</th>
              <td className="num">{targetText(target, exercise, unit)}</td>
              <td className="soft">{target.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="buttons no-print">
        <button type="button" onClick={() => void copy()}>
          Copy for my phone
        </button>
        <button type="button" onClick={() => window.print()}>
          Print
        </button>
        <span role="status" className="hint">
          {copied ? '✓ Copied. Paste it into your notes.' : ''}
        </span>
      </div>
    </div>
  )
}
