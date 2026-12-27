import { useState } from 'react'
import { checkinDue, firstDay, nextScan } from '../core/checkin'
import { addDays, daysBetween, niceDate, toDate } from '../core/dates'
import { foodState, totals } from '../core/meals'
import { growthText } from '../core/growth'
import { calorieAdvice, weighIns } from '../core/nutrition'
import { blockOn, isOver } from '../core/plan'
import { verdict } from '../core/verdict'
import { nextSession } from '../core/views'
import type { AppState } from '../shared/api'
import { daySchema, type Day } from '../shared/food'
import { PACE } from '../shared/profile'
import { toDisplay } from '../shared/units'
import { NumberField } from './fields'
import { Fixes, PainNotice } from './Fixes'
import { bodyOf, eat, type Run } from './meals'
import { NextSession } from './NextSession'
import { SURE, Tiles } from './Verdict'
import { WeightChart } from './WeightChart'

/** More than this between two weigh-ins is more likely a typing mistake. */
const JUMP_KG = 3

/** Weight, sleep and usual meals for one day. */
export function QuickEntry({ state, today, run, start = today }: { state: AppState; today: string; run: Run; start?: string }) {
  const { food, settings: { unit } } = state
  const [date, setDate] = useState(start)
  const stored: Day = food.days.find((d) => d.date === date) ?? { date, weightKg: null, sleepH: null, ateAll: false }
  const [edit, setEdit] = useState<Partial<Day>>({})
  const [error, setError] = useState<{ field: string; text: string } | null>(null)
  const [saved, setSaved] = useState(false)
  const day = { ...stored, ...edit }
  const s = foodState(food, state.profile!, date)
  const usual = food.prefs.usual.flatMap((id) => s.meals.find((m) => m.id === id) ?? [])
  const change = (part: Partial<Day>) => {
    setEdit({ ...edit, ...part })
    setError(null)
    setSaved(false)
  }
  const save = () => {
    const result = daySchema.safeParse(day)
    if (!result.success) return setError({ field: String(result.error.issues[0]!.path[0]), text: result.error.issues[0]!.message })
    const near = weighIns(food.days, addDays(date, -14), addDays(date, 14)).filter((d) => d.date !== date)
      .sort((a, b) => Math.abs(daysBetween(a.date, date)) - Math.abs(daysBetween(b.date, date)))[0]
    if (near && day.weightKg !== null && day.weightKg !== stored.weightKg && Math.abs(day.weightKg - near.weightKg) > JUMP_KG && error?.field !== 'jump') {
      return setError({ field: 'jump', text: `You weighed ${toDisplay(near.weightKg, unit)} ${unit} on ${niceDate(near.date)}. If ${toDisplay(day.weightKg, unit)} is right, press Save again.` })
    }
    run(async () => {
      await window.gain.saveDay(result.data)
      setEdit({})
      setError(null)
      setSaved(true)
    })
  }
  return (
    <form className="quick-entry" aria-label="Quick entry" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
      <div className="entry-row">
        <label className="field">
          Day
          <input type="date" value={date} max={today} onChange={(e) => {
            const next = e.target.value
            // Typing a year passes through 0002, 0020 and 0202.
            if (next < '2000' || next > today) return
            setDate(next)
            setEdit({})
            setError(null)
            setSaved(false)
          }} />
        </label>
        {/* The key refills the boxes with what is stored for the chosen day. */}
        <NumberField key={`w${date}${unit}`} label="Weight" weightUnit={unit} value={stored.weightKg} onChange={(weightKg) => change({ weightKg })} error={error?.field === 'weightKg' || error?.field === 'jump' ? error.text : undefined} />
        <NumberField key={`s${date}`} label="Sleep" suffix="hours" value={stored.sleepH} onChange={(sleepH) => change({ sleepH })} error={error?.field === 'sleepH' ? error.text : undefined} />
        <button type="submit" className="primary" disabled={!Object.keys(edit).length}>Save</button>
      </div>
      <p role="status" className="hint">{saved ? '✓ Saved' : 'Weigh yourself in the morning, before eating. Skip anything you don\'t know.'}</p>
      {usual.length > 0 && (
        <div className="usual">
          <span>Ate one of your usual meals?</span>
          {usual.map((m) => (
            <button key={m.id} type="button" onClick={() => run(() => eat(state, m, 1, date, s.foods))}>+ {m.name} ({totals(m.items, s.foods).kcal} kcal)</button>
          ))}
        </div>
      )}
      <p>
        Eaten: <strong>{Math.round(s.eaten.kcal)}</strong> of {s.target.kcal} kcal, <strong>{Math.round(s.eaten.protein)}</strong> of {s.target.protein} g protein.
      </p>
    </form>
  )
}

export function Coach({ state, open, run, onError }: { state: AppState; open: (id: string) => void; run: Run; onError: (e: unknown) => void }) {
  const { training, food, settings: { unit } } = state
  const profile = state.profile!
  const { about, goal, gym, history } = profile
  const today = toDate(new Date())
  const block = blockOn(training.blocks, today)
  const next = nextSession(training, profile, today)
  const monthly = toDisplay((about.weightKg * PACE[goal.pace] * 4.35) / 100, unit).toFixed(1)

  if (!block) {
    return (
      <section>
        <h1>You're set up</h1>
        <p className="intro">Next, choose how to split your week. You get 8 weeks of training with exercises and weights.</p>
        <div className="buttons">
          <button type="button" className="primary" onClick={() => open('plan')}>Choose your plan</button>
        </div>
        <dl className="facts">
          <div><dt>Weight now</dt><dd>{toDisplay(about.weightKg, unit)} <small>{unit}</small></dd></div>
          <div><dt>Target gain</dt><dd>+{monthly} <small>{unit} a month</small></dd></div>
          <div><dt>Training days</dt><dd>{gym.days.length} <small>× {gym.minutes} min</small></dd></div>
        </dl>
        <p>{history.priorities.length ? `Priority muscles: ${history.priorities.join(', ')}.` : 'No priority muscles chosen yet. You can add up to 3 in My profile.'}</p>
        {goal.success && <blockquote>{goal.success}</blockquote>}
      </section>
    )
  }

  const body = bodyOf(state, today)
  const v = verdict({ training, food, profile, today, body })
  const advice = calorieAdvice(food, profile, today, body.waist)
  const scanDate = nextScan(state.scans)
  return (
    <section className="wide">
      {checkinDue(state.checkins, today, firstDay(state)) && (
        <p className="notice">
          <span>Your weekly check-in is ready. It takes about 5 minutes.</span>
          <button type="button" className="primary" onClick={() => open('checkin')}>Start check-in</button>
        </p>
      )}
      <h1>{v.worst ? "Why you're not growing this week" : 'Your week'}</h1>
      <div className={v.worst ? 'verdict off' : 'verdict'}>
        <h2>{v.headline}</h2>
        <p>{v.fix}</p>
        <div className="buttons">
          {v.worst?.id === 'calories' && advice.kind === 'change' && (
            <button type="button" className="primary" onClick={() => run(() => window.gain.addTarget({ date: today, kcal: advice.to, reason: advice.text }))}>
              Use {advice.to} kcal
            </button>
          )}
          {(v.worst?.id === 'protein' || (v.worst?.id === 'calories' && advice.kind !== 'change')) && <button type="button" onClick={() => open('food')}>See meals that fit</button>}
          {(v.worst?.id === 'showing-up' || v.worst?.id === 'sets') && <button type="button" onClick={() => open('plan')}>Open my plan</button>}
          {v.links.some((l) => l.severity !== null) && <span className="hint">{SURE[v.sure]}</span>}
        </div>
      </div>
      <PainNotice state={state} today={today} />
      <Fixes state={state} today={today} run={run} />

      <h2>Today in 20 seconds</h2>
      <QuickEntry state={state} today={today} run={run} />

      <h2>The six things growth needs</h2>
      <Tiles links={v.links} />
      {body.growth && <><h2>What your measurements say</h2><p>{growthText(body.growth)}</p></>}
      {scanDate !== null && (
        <p>
          {scanDate <= today ? 'Your next body scan is due.' : `Next body scan: ${niceDate(scanDate)}.`}{' '}
          <button type="button" className="quiet" onClick={() => open('scan')}>Open Body scan</button>
        </p>
      )}

      <h2>Your weight</h2>
      <WeightChart days={food.days} today={today} unit={unit} />

      {next ? (
        <>
          {training.sessions.some((x) => x.date === today) && <p className="up logged">✓ Today is logged.</p>}
          <NextSession next={next} unit={unit} onError={onError} label={next.date === today ? "Today's workout" : 'Next workout'} />
          <div className="buttons">
            <button type="button" className="primary" onClick={() => open('log')}>Log session</button>
          </div>
        </>
      ) : (
        <>
          <h2>Your 8 weeks are done</h2>
          <p>{isOver(block, today) ? 'Well done. Start the next block to get new targets.' : 'Rest until Monday. Then you can start your next block.'}</p>
          {isOver(block, today) && (
            <div className="buttons">
              <button type="button" className="primary" onClick={() => open('plan')}>Start your next block</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
