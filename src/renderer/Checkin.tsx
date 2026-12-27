import { useEffect, useRef, useState } from 'react'
import { checkinWeek, nextScan, toCheckin, weekVerdict, weekWeight } from '../core/checkin'
import { addDays, niceDate, toDate } from '../core/dates'
import { bodyOf } from './meals'
import { calorieAdvice } from '../core/nutrition'
import { blockOn, dateOf, isOver, weekOf } from '../core/plan'
import { dayRows, targetText } from '../core/views'
import type { AppState } from '../shared/api'
import { DAYS } from '../shared/profile'
import { BLOCK_WEEKS } from '../shared/training'
import { toDisplay } from '../shared/units'
import { QuickEntry } from './Coach'
import { Fixes, PainNotice } from './Fixes'
import { Unlock } from './Lock'
import type { Run } from './meals'
import { PhotoDay } from './Photos'
import { SURE, Tiles } from './Verdict'

const STEPS = ['Weight', 'Photos', 'Verdict', 'Next week']
type Props = { state: AppState; run: Run; open: (id: string) => void; onError: (e: unknown) => void }

function Weight({ state, run, week, today }: Pick<Props, 'state' | 'run'> & { week: string; today: string }) {
  const { food, settings: { unit } } = state
  const now = weekWeight(food.days, week)
  const before = weekWeight(food.days, addDays(week, -7))
  const change = now && before ? toDisplay(now.kg - before.kg, unit) : null
  const sunday = addDays(week, 6)
  return (
    <>
      {now ? (
        <dl className="facts">
          <div><dt>Average this week</dt><dd>{toDisplay(now.kg, unit).toFixed(1)} <small>{unit}, {now.count} {now.count === 1 ? 'weigh-in' : 'weigh-ins'}</small></dd></div>
          {change !== null && <div><dt>Compared to the week before</dt><dd>{change < 0 ? '−' : '+'}{Math.abs(change).toFixed(1)} <small>{unit}</small></dd></div>}
        </dl>
      ) : <p>No weight yet for this week. Add one below, or go on without it.</p>}
      {now && now.count < 3 && <p className="hint">Three or more weigh-ins make the average much more reliable.</p>}
      <ul className="week-days">
        {DAYS.map((d, i) => {
          const day = food.days.find((x) => x.date === addDays(week, i))
          return <li key={d}><span>{d.slice(0, 3)}</span>{day?.weightKg ? toDisplay(day.weightKg, unit) : '–'}</li>
        })}
      </ul>
      <h3>Add or change a day</h3>
      <QuickEntry state={state} today={today} start={today < sunday ? today : sunday} run={run} />
    </>
  )
}

function NextWeek({ state, run, open, week, today }: Pick<Props, 'state' | 'run' | 'open'> & { week: string; today: string }) {
  const { training, food, settings: { unit } } = state
  const profile = state.profile!
  const monday = addDays(week, 7)
  const block = blockOn(training.blocks, monday > today ? monday : today)
  const advice = calorieAdvice(food, profile, today, bodyOf(state, today).waist)
  if (!block || isOver(block, monday)) {
    // The Plan page offers the next block once this one's last week has ended.
    const wait = block && !isOver(block, today)
    return (
      <>
        <p>{!block ? "You don't have a training plan yet." : `Your 8 weeks are done, well done. ${wait ? `From ${niceDate(monday)} you can start your next block in Plan & splits. Your main lifts stay, the smaller exercises change.` : 'Start your next block to get new targets.'}`}</p>
        {!wait && <div className="buttons"><button type="button" onClick={() => open('plan')}>{block ? 'Start your next block' : 'Choose your plan'}</button></div>}
      </>
    )
  }
  const n = Math.max(weekOf(block, monday), 1)
  const light = block.lightWeeks.includes(n)
  const days = block.days.map((d, i) => ({ ...d, i, date: dateOf(block, n, d.weekday) })).sort((a, b) => a.weekday - b.weekday)
  return (
    <>
      <p>Week {n} of {BLOCK_WEEKS}, from {niceDate(monday)}. {light ? 'A light week: fewer sets and less weight, so you recover.' : 'Open a day to see its targets.'}</p>
      {advice.kind === 'change' && (
        <div className="notice">
          <span>{advice.text}</span>
          <button type="button" onClick={() => run(() => window.gain.addTarget({ date: today, kcal: advice.to, reason: advice.text }))}>Use {advice.to} kcal</button>
        </div>
      )}
      <Fixes state={state} today={today} run={run} />
      {days.map((d) => {
        const rows = dayRows(block, d.i, d.date < today ? today : d.date, training, profile)
        const up = rows.filter((r) => r.target.action === 'up').length
        return (
          <details key={d.i} className="plan-day">
            <summary>{DAYS[d.weekday]}: {d.name} <small>{rows.length} exercises{up > 0 && <span className="up">, ▲ {up} going up</span>}</small></summary>
            <table>
              <thead><tr><th scope="col">Exercise</th><th scope="col">Target</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.exercise.id}><th scope="row">{r.exercise.name}</th><td className={r.target.action === 'up' ? 'num up' : 'num'}>{r.target.action === 'up' && '▲ '}{targetText(r.target, r.exercise, unit)}</td></tr>)}</tbody>
            </table>
          </details>
        )
      })}
      <p className="hint">Want to move a day or swap an exercise? Do that in Plan & splits. Targets still adjust to what you log.</p>
    </>
  )
}

export function CheckinScreen({ state, run, open, onError }: Props) {
  const { training, food, checkins } = state
  const profile = state.profile!
  const today = toDate(new Date())
  const week = checkinWeek(today)
  const scanDate = nextScan(state.scans)
  const saved = checkins.find((c) => c.week === week)
  const [step, setStep] = useState(0)
  const [again, setAgain] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const go = (n: number) => {
    setStep(n)
    requestAnimationFrame(() => heading.current?.focus())
  }
  const top = useRef<HTMLHeadingElement>(null)
  const wasSaved = useRef(!!saved)
  useEffect(() => {
    if (saved && !wasSaved.current) top.current?.focus()
    wasSaved.current = !!saved
  }, [saved])

  const span = `${niceDate(week)} to ${niceDate(addDays(week, 6))}`
  const history = checkins.filter((c) => c !== saved).toReversed()
  const earlier = history.length > 0 && (
    <>
      <h2>Earlier check-ins</h2>
      {history.map((c) => (
        <details key={c.week} className="plan-day">
          <summary>{niceDate(c.week)} to {niceDate(addDays(c.week, 6))} <small>{c.headline}</small></summary>
          <p>{c.fix}</p>
          {c.weightKg !== null && <p>Average weight: {toDisplay(c.weightKg, state.settings.unit).toFixed(1)} {state.settings.unit}</p>}
          <Tiles links={c.links} />
        </details>
      ))}
    </>
  )

  if (saved && !again) {
    return (
      <section className="wide">
        <h1 ref={top} tabIndex={-1}>Check-in done</h1>
        <p className="intro">✓ {span}, saved {niceDate(saved.savedOn)}. The next one is on {niceDate(addDays(week, 13))}.</p>
        <div className={saved.links.some((l) => (l.severity ?? 0) >= 2) ? 'verdict off' : 'verdict'}><h2>{saved.headline}</h2><p>{saved.fix}</p></div>
        <div className="buttons">
          <button type="button" className="primary" onClick={() => open('coach')}>Go to Coach</button>
          <button type="button" onClick={() => { setAgain(true); setStep(0) }}>Do it again</button>
        </div>
        {earlier}
      </section>
    )
  }

  const v = weekVerdict({ training, food, profile, today, scans: state.scans, tape: state.tape }, week)
  const last = step === STEPS.length - 1
  return (
    <section className="wide">
      <h1 ref={top} tabIndex={-1}>Weekly check-in</h1>
      <p className="intro">{span}. About 5 minutes. You can skip any step.</p>
      <PainNotice state={state} today={today} />
      <ol className="weeks flow" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? 'past' : ''} aria-current={i === step ? 'step' : undefined}>
            <button type="button" onClick={() => go(i)}>{i + 1}. {s}</button>
          </li>
        ))}
      </ol>
      <h2 ref={heading} tabIndex={-1}>{['Your weight', 'Progress photos', 'How the week went', 'Next week'][step]}</h2>
      {step === 0 && <Weight state={state} run={run} week={week} today={today} />}
      {step === 1 && (
        <>
          <p>Every week or two is plenty. Same place, same light, relaxed. Photos never leave this laptop, except to your own backup folder.</p>
          {state.lock === 'locked' ? <Unlock run={run} /> : <PhotoDay photos={state.photos} date={today} run={run} onError={onError} />}
          {scanDate !== null && scanDate <= addDays(today, 6) && (
            <p className="notice">
              <span>{scanDate <= today ? 'Your next body scan is due.' : `Your next body scan is due on ${niceDate(scanDate)}.`} Best in the morning, before eating.</span>
              <button type="button" onClick={() => open('scan')}>Open Body scan</button>
            </p>
          )}
        </>
      )}
      {step === 2 && (
        <>
          <div className={v.worst ? 'verdict off' : 'verdict'}><h2>{v.headline}</h2><p>{v.fix}</p><p className="hint">{SURE[v.sure]}</p></div>
          <Tiles links={v.links} />
        </>
      )}
      {step === 3 && <NextWeek state={state} run={run} open={open} week={week} today={today} />}
      <div className="buttons actions">
        {step > 0 && <button type="button" onClick={() => go(step - 1)}>Back</button>}
        {last ? (
          <button type="button" className="primary" onClick={() => run(async () => (await window.gain.saveCheckin(toCheckin(v, week, today, food.days)), setAgain(false)))}>Approve and finish</button>
        ) : (
          <button type="button" className="primary" onClick={() => go(step + 1)}>Next</button>
        )}
      </div>
      {earlier}
    </section>
  )
}
