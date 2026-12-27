import { useId, useState } from 'react'
import { mondayOf, niceDate, toDate, weekday } from '../core/dates'
import { allExercises, type Exercise } from '../core/exercises'
import { blockOn, buildBlock, changeStart, choices, dateOf, EXTRA_SETS, isOver, MAX_WEEKLY_SETS, moveDay, muscleSets, recommendSplit, setsInWeek, SPLIT_INFO, START_SETS, startSetsFrom, swapExercise, TARGET_ZONE, weekOf } from '../core/plan'
import { weightsPlan } from '../core/progression'
import { currentTargets, dayRows, targetText } from '../core/views'
import type { AppState } from '../shared/api'
import { DAYS, MUSCLES } from '../shared/profile'
import { BLOCK_WEEKS, SPLITS, type Block, type Split } from '../shared/training'
import { toDisplay } from '../shared/units'
import { RadioField } from './fields'
import { Fixes, PainNotice } from './Fixes'
import { bodyOf } from './meals'

type Save = (block: Block, what: string, why: string) => void

/** Chooses a split and builds a new 8-week block. */
function StartPlan({ state, current, today, save }: { state: AppState; current: Block | null; today: string; save: Save }) {
  const { training } = state
  const profile = state.profile!
  const exercises = allExercises(training.custom)
  const advice = recommendSplit(profile)
  const [split, setSplit] = useState<Split>(current?.split ?? advice.split)
  const [sets, setSets] = useState<keyof typeof START_SETS>('unsure')
  const logged = current ? startSetsFrom(current, training.sessions, exercises) : null
  // A block nobody trained yet is replaced, so changing your mind on day one doesn't use up a block number.
  const unused = current && !training.sessions.some((s) => s.blockId === current.id) ? current : null
  const number = unused?.number ?? (current?.number ?? 0) + 1
  const lagging = bodyOf(state, today).growth?.muscles.map((m) => m.muscle) ?? []
  const extraText = lagging.length ? ` Includes ${EXTRA_SETS} extra sets a week for ${lagging.join(' and ').toLowerCase()}.` : ''
  const start = () => {
    const previous = training.blocks.filter((b) => b.number < number).at(-1)
    const block = buildBlock({ profile, split, today, number, startSets: logged ?? START_SETS[sets], exercises, id: unused?.id ?? crypto.randomUUID(), previous, lagging })
    save(block, `Started block ${number}: ${SPLIT_INFO[split].name}`, `${split === advice.split ? advice.why : 'You chose this split.'}${extraText}`)
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        start()
      }}
    >
      <RadioField
        label="How do you want to split your week?"
        hint={`${advice.why} So ${SPLIT_INFO[advice.split].name} fits best.`}
        value={split}
        onChange={setSplit}
        options={SPLITS.map((s) => ({
          value: s,
          label: `${SPLIT_INFO[s].name}, ${SPLIT_INFO[s].days} days${s === advice.split ? ' (suggested)' : ''}`,
          detail: SPLIT_INFO[s].about
        }))}
      />
      {logged ? (
        <p className="hint">Starts at about {logged} sets per muscle a week, based on what you logged.</p>
      ) : (
        <RadioField
          label="How many hard sets does each big muscle get a week now?"
          hint="A guess is fine. The plan starts there and builds up slowly."
          value={sets}
          onChange={setSets}
          options={[
            { value: 'low', label: 'Under 10' },
            { value: 'middle', label: 'About 10 to 12' },
            { value: 'high', label: 'More than 12' },
            { value: 'unsure', label: 'Not sure' }
          ]}
        />
      )}
      {lagging.length > 0 && <p>{extraText.trim()} They didn't grow with the rest in your measurements.</p>}
      <p>Uses the equipment, days, time and injuries in My profile. {current && !unused && 'Everything you logged is kept.'}</p>
      <div className="buttons">
        <button type="submit" className="primary">
          {current && !unused ? `Start block ${number}` : 'Make my plan'}
        </button>
      </div>
    </form>
  )
}

/** A choice that only takes effect with the button, so browsing the list by keyboard changes nothing. */
function Pick({ label, hint, button, options, onPick }: { label: string; hint: string; button: string; options: (readonly [string, string])[]; onPick: (value: string) => void }) {
  const [value, setValue] = useState('')
  const id = useId()
  return (
    <span className="pick">
      <select id={id} aria-label={label} value={value} onChange={(e) => setValue(e.target.value)}>
        <option value="">{hint}…</option>
        {options.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!value}
        onClick={() => {
          onPick(value)
          setValue('')
        }}
      >
        {button}
      </button>
    </span>
  )
}

function Week({ state, block, today, save }: { state: AppState; block: Block; today: string; save: Save }) {
  const { training, settings } = state
  const profile = state.profile!
  const exercises = allExercises(training.custom)
  const week = Math.min(weekOf(block, today), BLOCK_WEEKS)
  const todays = block.days.findIndex((d) => d.weekday === weekday(today))
  const [open, setOpen] = useState(Math.max(todays, 0))
  const [dragged, setDragged] = useState<number | null>(null)
  const move = (day: number, to: number) => {
    setDragged(null)
    if (block.days[day]!.weekday !== to) save(moveDay(block, day, to), `Moved ${block.days[day]!.name} to ${DAYS[to]}`, 'You moved it.')
  }
  const day = block.days[open]!
  const date = dateOf(block, week, day.weekday)
  const from = changeStart(training.sessions, today)
  const rows = dayRows(block, open, date < from ? from : date, training, profile)

  const alternatives = (slot: string, now: Exercise) => {
    const inDay = new Set(day.items.map((i) => i.exerciseId))
    const listed = choices(slot, profile, exercises)
    const own = exercises.filter((e) => e.slot === 'custom' && e.muscle === now.muscle).map((exercise) => ({ exercise, risky: false }))
    return [...listed, ...own].filter((c) => !inDay.has(c.exercise.id)).map((c) => [c.exercise.id, c.risky ? `${c.exercise.name} (loads an injured area)` : c.exercise.name] as const)
  }
  return (
    <>
      <h2>Your week</h2>
      <p className="hint">Drag a workout to another day, or open it and use "Move to". If the day is taken, the two swap.</p>
      <ol className="calendar">
        {DAYS.map((name, w) => {
          const i = block.days.findIndex((d) => d.weekday === w)
          const cellDate = dateOf(block, week, w)
          const logged = training.sessions.find((s) => s.date === cellDate)
          return (
            <li
              key={name}
              aria-current={cellDate === today ? 'date' : undefined}
              onDragOver={(e) => dragged !== null && e.preventDefault()}
              onDrop={() => dragged !== null && move(dragged, w)}
            >
              <span className="day">
                {name.slice(0, 3)}
                {cellDate === today && <small>Today</small>}
              </span>
              {i >= 0 ? (
                <button type="button" draggable aria-pressed={i === open} aria-label={`${name}: ${block.days[i]!.name}`} onDragStart={() => setDragged(i)} onDragEnd={() => setDragged(null)} onClick={() => setOpen(i)}>
                  {block.days[i]!.name}
                </button>
              ) : (
                <span className="rest">Rest</span>
              )}
              {logged && <small>{logged.status === 'trained' ? '✓ Logged' : logged.status === 'rest' ? 'Rested' : 'Skipped'}</small>}
            </li>
          )
        })}
      </ol>

      <div className="between">
        <h3>
          {day.name}, {DAYS[day.weekday]}
        </h3>
        <Pick key={open} label="Move to" hint="Move to" button="Move" options={DAYS.flatMap((d, w) => (w === day.weekday ? [] : [[String(w), d] as const]))} onPick={(w) => move(open, Number(w))} />
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">Exercise</th>
            <th scope="col">Target now</th>
            <th scope="col">Change exercise</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, exercise, target }) => (
            <tr key={exercise.id}>
              <th scope="row">
                {exercise.name}
                <small>
                  {exercise.muscle}, {item.repMin}-{item.repMax} reps{item.main && ', main lift'}
                </small>
              </th>
              <td className="num">{targetText(target, exercise, settings.unit)}</td>
              <td>
                <Pick
                  label={`Swap ${exercise.name} for`}
                  hint="Swap for"
                  button="Swap"
                  options={alternatives(item.slot, exercise)}
                  onPick={(id) => {
                    const to = exercises.find((e) => e.id === id)!
                    save(swapExercise(block, exercise.id, to, from), `Swapped ${exercise.name} for ${to.name}`, 'You chose this.')
                  }}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function Weights({ state, block, today }: { state: AppState; block: Block; today: string }) {
  const { training, settings: { unit } } = state
  const rows = weightsPlan(block, training.sessions, state.profile!, allExercises(training.custom), today, currentTargets(block, today, training, state.profile!))
  const show = (kg: number | null) => (kg === null ? '–' : kg === 0 ? 'body' : toDisplay(kg, unit))
  return (
    <>
      <h2>Weights plan</h2>
      <p className="hint">
        Main lifts, in {unit}. Later weeks are estimates based on {rows.some((r) => r.basis === 'your own progress') ? 'your own progress where there is enough of it, otherwise on ' : ''}what's typical for your experience. A dash means the first weight isn't known yet: log the lift once.
      </p>
      <div className="scroll" tabIndex={0} role="region" aria-label="Weights plan table">
        <table className="figures">
          <thead>
            <tr>
              <th scope="col">Lift</th>
              <th scope="col">Now</th>
              {rows[0]?.weeks.map((w) => (
                <th scope="col" key={w.week}>
                  Week {w.week}
                </th>
              ))}
              <th scope="col">Light week</th>
              <th scope="col">Next block</th>
              <th scope="col">In 3 months (estimate)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.exercise.id}>
                <th scope="row">
                  {r.exercise.name}
                </th>
                <td className="now">{show(r.now)}</td>
                {r.weeks.map((w) => (
                  <td key={w.week}>{show(w.kg)}</td>
                ))}
                <td>{show(r.light)}</td>
                <td>{show(r.nextBlock)}</td>
                <td>{r.months3 ? [...new Set(r.months3.map(show))].join(' to ') : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

const Rules = () => (
  <details>
    <summary>How Gain decides</summary>
    <ul className="bullets">
      <li><strong>Weight:</strong> first more reps, then more weight. Once every set reaches the top of its rep range, the weight goes up by the smallest step your gym has. If you miss reps, it stays the same.</li>
      <li><strong>Stuck:</strong> after 3 sessions without progress, Gain suggests an extra set, a swap, other reps or a light week.</li>
      <li><strong>Sets:</strong> most people grow well on {TARGET_ZONE[0]} to {TARGET_ZONE[1]} hard sets per muscle a week. You start near what you do now and build up slowly. The last week of a block is light, so you recover.</li>
      <li><strong>Extra sets:</strong> a muscle that lags behind in your measurements gets 2 more a week, never above {MAX_WEEKLY_SETS}.</li>
      <li><strong>Food:</strong> the aim is 0.25 to 0.5% more bodyweight a week. Slower means more calories, faster means fewer, at most one change every 3 weeks.</li>
      <li><strong>Trends:</strong> one bad day changes nothing. Gain looks at weeks, and says so when there isn't enough data.</li>
    </ul>
  </details>
)

function SetsPerMuscle({ state, block, today }: { state: AppState; block: Block; today: string }) {
  const { training } = state
  const exercises = allExercises(training.custom)
  const planned = muscleSets(setsInWeek(block, Math.min(weekOf(block, today), BLOCK_WEEKS), exercises).flat(), exercises)
  const thisWeek = training.sessions.filter((s) => s.date >= mondayOf(today) && s.date <= today)
  const done = muscleSets(thisWeek.flatMap((s) => s.entries.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets.length }))), exercises)
  const [low, high] = TARGET_ZONE
  const at = (n: number) => `${(Math.min(n, MAX_WEEKLY_SETS + 4) / (MAX_WEEKLY_SETS + 4)) * 100}%`
  return (
    <>
      <h2>Sets per muscle this week</h2>
      <p className="hint">
        The outlined part is the {low}-{high} set target zone. A muscle that only helps in an exercise counts as half a set.
      </p>
      <table className="sets">
        <thead>
          <tr>
            <th scope="col">Muscle</th>
            <th scope="col">Done</th>
            <th scope="col">Planned</th>
            <th scope="col">
              <span className="hidden">Chart</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {MUSCLES.filter((m) => planned[m] || done[m]).map((m) => (
            <tr key={m}>
              <th scope="row">
                {m}
                {state.profile!.history.priorities.includes(m) && <small>Priority</small>}
              </th>
              <td>{done[m] ?? 0}</td>
              <td>{planned[m] ?? 0}</td>
              <td>
                <div className="bar" aria-hidden="true">
                  <span className="zone" style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})` }} />
                  <span className="planned" style={{ width: at(planned[m] ?? 0) }} />
                  <span className="done" style={{ width: at(done[m] ?? 0) }} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export function Plan({ state, refresh, onError }: { state: AppState; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
  const today = toDate(new Date())
  const { training } = state
  const block = blockOn(training.blocks, today)
  const [changing, setChanging] = useState(false)
  const run = (work: () => Promise<void>) => void work().then(refresh).catch(onError)
  const save: Save = (next, what, why) => {
    run(() => window.gain.saveBlock(next, { date: today, what, why }))
    setChanging(false)
  }

  if (!block) {
    return (
      <section>
        <h1>Plan & splits</h1>
        <p className="intro">Pick how to spread your training. You get 8 weeks with exercises and weights, and you can change anything later.</p>
        <StartPlan state={state} current={null} today={today} save={save} />
      </section>
    )
  }
  const week = weekOf(block, today)
  const over = isOver(block, today)
  return (
    <section className="wide">
      <h1>Plan & splits</h1>
      <p className="intro">
        Block {block.number}, {SPLIT_INFO[block.split].name}. {over ? 'The 8 weeks are done.' : `Week ${week} of ${BLOCK_WEEKS}${block.lightWeeks.includes(week) ? ', a light week' : ''}.`}
      </p>
      <ol className="weeks" aria-label="Weeks in this block">
        {Array.from({ length: BLOCK_WEEKS }, (_, i) => i + 1).map((w) => (
          <li key={w} className={w < week ? 'past' : ''} aria-current={w === week ? 'step' : undefined}>
            {w}
            {block.lightWeeks.includes(w) && <small>Light</small>}
          </li>
        ))}
      </ol>
      <PainNotice state={state} today={today} />
      {over ? (
        <>
          <h2>Start your next block</h2>
          <p>Your main lifts stay. The smaller exercises change, so your muscles get something new.</p>
          <StartPlan state={state} current={block} today={today} save={save} />
        </>
      ) : (
        <>
          <Fixes state={state} today={today} run={run} />
          <Week key={block.id + block.split} state={state} block={block} today={today} save={save} />
          <Weights state={state} block={block} today={today} />
          <SetsPerMuscle state={state} block={block} today={today} />
          <Rules />
          <h2>Change your split</h2>
          {changing ? (
            <StartPlan state={state} current={block} today={today} save={save} />
          ) : (
            <>
              <p>This makes a new plan that starts at week 1.</p>
              <div className="buttons">
                <button type="button" onClick={() => setChanging(true)}>
                  Change split
                </button>
              </div>
            </>
          )}
        </>
      )}
      {training.changes.length > 0 && (
        <>
          <h2>Recent changes</h2>
          <ul className="changes">
            {training.changes.slice(0, 8).map((c, i) => (
              <li key={i}>
                <span>
                  {c.what}
                  <small>{c.why}</small>
                </span>
                <small>{niceDate(c.date)}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
