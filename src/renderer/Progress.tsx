import { addDays, daysBetween, niceDate, toDate } from '../core/dates'
import { armChange } from '../core/noise'
import { calendar, expectedPace, personalBests, type CalendarDay } from '../core/records'
import { weightText } from '../core/views'
import type { AppState } from '../shared/api'
import { DAYS } from '../shared/profile'
import type { SetLog } from '../shared/training'
import { toDisplay } from '../shared/units'
import type { Exercise } from '../core/exercises'
import { Unlock } from './Lock'
import type { Run } from './meals'
import { MonthlyReport } from './Report'
import type { Scans } from './Scan'
import { AddPhotos, Compare, longDate } from './Photos'

const WEEKS = 12
const MARK: Record<CalendarDay['state'], [mark: string, name: string]> = { trained: ['✓', 'Trained'], missed: ['✗', 'Missed'], skipped: ['–', 'Skipped'], rest: ['·', 'Rest day'], future: ['', ''] }

function Consistency({ state, today }: { state: AppState; today: string }) {
  const weeks = calendar(state.training, today, WEEKS)
  const all = weeks.flat()
  const count = (s: CalendarDay['state']) => all.filter((d) => d.state === s).length
  const trained = count('trained')
  const planned = trained + count('missed') + count('skipped')
  return (
    <>
      <h2>Consistency</h2>
      {planned === 0 ? null : <p><strong>{trained}</strong> sessions in the last {WEEKS} weeks. {planned > trained && `${planned - trained} planned ones didn't happen.`}</p>}
      {planned === 0 ? <p className="hint">Your calendar fills up as you log sessions.</p> : <><div className="scroll" tabIndex={0} role="region" aria-label="Consistency calendar">
        <table className="consistency">
          <thead>
            <tr><td />{weeks.map((w, i) => <th scope="col" key={w[0]!.date}><span className={i % 2 ? 'hidden' : ''}>{niceDate(w[0]!.date).slice(4)}</span></th>)}</tr>
          </thead>
          <tbody>
            {DAYS.map((name, d) => (
              <tr key={name}>
                <th scope="row">{name.slice(0, 3)}</th>
                {weeks.map((w) => {
                  const day = w[d]!
                  const [mark, label] = MARK[day.state]
                  return <td key={day.date} className={day.state} title={label && `${niceDate(day.date)}: ${label}`}><span aria-hidden="true">{mark}</span><span className="hidden">{label}</span></td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">{(['trained', 'missed', 'skipped', 'rest'] as const).map((s) => `${MARK[s][0]} ${MARK[s][1]}`).join(', ')}</p></>}
    </>
  )
}

function Records({ state, today }: { state: AppState; today: string }) {
  const { unit } = state.settings
  const list = personalBests(state.training)
  const show = (s: SetLog, e: Exercise) => (e.kind === 'reps' ? `${s.reps} reps` : `${weightText(s.weightKg, e, unit)} × ${s.reps}`)
  if (!list.length) return <><h2>Personal records</h2><p className="hint">Log a session and your best sets show up here.</p></>
  return (
    <>
      <h2>Personal records</h2>
      <p className="hint">The best set of each exercise, counting weight and reps together. Newest first.</p>
      <ul className="tiles">
        {list.filter((r) => r.before).slice(0, 6).map((r) => (
          <li key={r.exercise.id} className={daysBetween(r.date, today) < 14 ? 'ok' : ''}>
            <span className="name">{r.exercise.name}</span>
            <span className="value">{show(r.set, r.exercise)}</span>
            {daysBetween(r.date, today) < 14 && <span className="status">▲ New</span>}
            <small>{niceDate(r.date)}. Before: {show(r.before!, r.exercise)}</small>
          </li>
        ))}
      </ul>
      <details>
        <summary>All {list.length} exercises</summary>
        <table>
          <thead><tr><th scope="col">Exercise</th><th scope="col">Best set</th><th scope="col">Date</th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.exercise.id}><th scope="row">{r.exercise.name}</th><td className="num">{show(r.set, r.exercise)}</td><td>{longDate(r.date)}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  )
}

export function Progress({ state, scans, run, onError }: { state: AppState; scans: Scans; run: Run; onError: (e: unknown) => void }) {
  const today = toDate(new Date())
  const { training, food, photos, settings: { unit } } = state
  const pace = expectedPace(state.profile!, training, food.days, today, (kg) => `${toDisplay(kg, unit).toFixed(1)} ${unit}`, armChange(state.scans, today))
  return (
    <section className="wide">
      <h1>Progress</h1>
      <h2>What to expect in 3 months</h2>
      <p className="hint">An estimate for your training years, on the careful side. Not a promise. Sleep, food and genes make a big difference.</p>
      <table>
        <thead><tr><th scope="col">What</th><th scope="col">Expected</th><th scope="col">Your last 12 weeks</th></tr></thead>
        <tbody>
          {pace.map((p) => <tr key={p.name}><th scope="row">{p.name}</th><td>{p.expected}</td><td className={p.soFar ? 'num' : 'soft'}>{p.soFar ?? (p.name === 'Muscle' ? "Can't be measured at home" : p.name === 'Upper arm' ? 'Needs two scans, 8 weeks apart' : `Needs data back to ${niceDate(addDays(today, -84))}`)}</td></tr>)}
        </tbody>
      </table>
      <Consistency state={state} today={today} />
      <Records state={state} today={today} />
      <MonthlyReport state={state} scans={scans} today={today} onError={onError} />
      <h2>Photos</h2>
      {state.lock === 'locked' ? <Unlock run={run} /> : <>{photos.length > 0 ? <Compare photos={photos} run={run} /> : <p className="hint">Add front, side and back photos now, and you can compare them later.</p>}
      <AddPhotos photos={photos} run={run} onError={onError} /></>}
    </section>
  )
}
