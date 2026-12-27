import { useEffect, useId, useRef, useState } from 'react'
import { niceDate, toDate } from '../core/dates'
import { allExercises, isBodyweight, type Exercise } from '../core/exercises'
import { formatSets, normalizeName, parseNotes, parseSets, type NoteLine } from '../core/notes'
import { blockOn, isOver, weekOf } from '../core/plan'
import { afterSession, dayRows, nextSession, plannedDay, targetText, weightText } from '../core/views'
import type { AppState } from '../shared/api'
import { MUSCLES } from '../shared/profile'
import type { CustomExercise, EFFORTS, LogDraft, Muscle, Session, SetLog, Training } from '../shared/training'
import type { Unit } from '../shared/units'
import { BodyMap } from './BodyMap'
import { RadioField, TextField } from './fields'
import { Fixes, PainNotice } from './Fixes'
import type { Run } from './meals'
import { NextSession } from './NextSession'

type Line = LogDraft['rows'][number]
const EFFORT_NAMES: Record<(typeof EFFORTS)[number], string> = { easy: 'Easy', hard: 'Hard', failed: "Couldn't finish" }

const readBack = (sets: SetLog[], e: Exercise, unit: Unit) => {
  const groups: { kg: number; reps: number[] }[] = []
  for (const s of sets) {
    if (groups.at(-1)?.kg === s.weightKg) groups.at(-1)!.reps.push(s.reps)
    else groups.push({ kg: s.weightKg, reps: [s.reps] })
  }
  return groups.map((g) => `${weightText(g.kg, e, unit)} × ${g.reps.join(', ')}`).join(', then ')
}

/** The entry form for a date: what was logged, or the plan with empty rows. */
function formFor(date: string, state: AppState): LogDraft {
  const { training, settings: { unit } } = state
  const exercises = allExercises(training.custom)
  const saved = training.sessions.find((s) => s.date === date)
  const block = blockOn(training.blocks, date)
  const day = saved ? saved.day : plannedDay(block, date)
  const rows: Line[] = (saved?.entries ?? []).map((e) => {
    const exercise = exercises.find((x) => x.id === e.exerciseId)
    return { exerciseId: e.exerciseId, text: formatSets(e.sets, unit, !!exercise && isBodyweight(exercise)), effort: e.effort }
  })
  return {
    date, unit, day,
    status: saved?.status ?? (day === null && block && !isOver(block, date) ? 'rest' : 'trained'),
    rows: withPlanned(rows, date, day, state),
    pains: training.pains.filter((p) => p.date === date),
    aliases: {}
  }
}

/** Keeps rows with something in them and adds empty rows for the rest of that day's plan, in plan order. */
function withPlanned(rows: Line[], date: string, day: number | null, state: AppState): Line[] {
  const block = blockOn(state.training.blocks, date)
  const typed = rows.filter((r) => r.text.trim())
  const planned = block && day !== null && block.days[day] ? dayRows(block, day, date, state.training, state.profile!).map((r) => r.exercise.id) : []
  return [
    ...planned.map((id): Line => typed.find((r) => r.exerciseId === id) ?? { exerciseId: id, text: '', effort: null }),
    ...typed.filter((r) => !planned.includes(r.exerciseId))
  ]
}

/** Text typed in the other unit is rewritten, so 60 kg never turns into 60 lb. */
function inUnit(draft: LogDraft, unit: Unit, exercises: Exercise[]): LogDraft {
  if (draft.unit === unit) return draft
  return {
    ...draft, unit,
    rows: draft.rows.map((r) => {
      const e = exercises.find((x) => x.id === r.exerciseId)
      const body = !!e && isBodyweight(e)
      const { sets, problem } = parseSets(r.text, draft.unit, body)
      return { ...r, text: problem ? '' : formatSets(sets, unit, body) }
    })
  }
}

export function NewExercise({ name: suggested, onAdd, onCancel }: { name: string; onAdd: (e: CustomExercise) => void; onCancel?: () => void }) {
  const [name, setName] = useState(suggested)
  const [muscle, setMuscle] = useState<Muscle | ''>('')
  const [kind, setKind] = useState<CustomExercise['kind']>('machine')
  const id = useId()
  return (
    <fieldset className="new-exercise">
      <legend>New exercise</legend>
      <label htmlFor={`${id}n`}>Name</label>
      <input id={`${id}n`} type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <label htmlFor={`${id}m`}>Main muscle</label>
      <select id={`${id}m`} value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle)}>
        <option value="" disabled>
          Choose…
        </option>
        {MUSCLES.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
      <label htmlFor={`${id}k`}>Done with</label>
      <select id={`${id}k`} value={kind} onChange={(e) => setKind(e.target.value as CustomExercise['kind'])}>
        <option value="machine">Machine</option>
        <option value="cable">Cable</option>
        <option value="barbell">Barbell</option>
        <option value="dumbbell">Dumbbells</option>
        <option value="bodyweight">Bodyweight, weight can be added</option>
        <option value="reps">Bodyweight or band, reps only</option>
      </select>
      <div className="buttons">
        <button type="button" disabled={name.trim().length < 2 || !muscle} onClick={() => muscle && onAdd({ id: `custom-${crypto.randomUUID()}`, name: name.trim(), muscle, kind })}>
          Add exercise
        </button>
        {onCancel && (
          <button type="button" className="quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </fieldset>
  )
}

const NEW = 'new'
const SKIP = 'skip'
type Reviewed = { line: NoteLine; choice: string; text: string }

/** Pasted notes: read them, let the user check every line, then put them in the table. */
function Paste({ form, exercises, training, addExercise, onUse, onPending }: {
  form: LogDraft
  exercises: Exercise[]
  training: Training
  addExercise: (e: CustomExercise) => Promise<void>
  onUse: (rows: Line[], aliases: Record<string, string>) => void
  /** True while there are notes that aren't in the table yet. */
  onPending: (pending: boolean) => void
}) {
  const [text, setText] = useState('')
  const [review, setReview] = useState<{ lines: Reviewed[]; skipped: string[] } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    onPending(!!text.trim())
    return () => onPending(false)
  }, [text, onPending])
  const planned = form.rows.map((r) => r.exerciseId)
  const read = () => {
    const { lines, skipped } = parseNotes(text, exercises, { ...training.aliases, ...form.aliases }, form.unit, planned)
    setReview({ lines: lines.map((line) => ({ line, choice: line.match?.id ?? '', text: line.text })), skipped })
    requestAnimationFrame(() => heading.current?.focus())
  }
  if (!review) {
    return (
      <div className="paste">
        <TextField label="Paste your gym notes" hint="One exercise per line, for example: bench 62.5x8 8 7. You check it before anything is saved." rows={6} placeholder={'bench 62.5x8 8 7\nrow 3x10 50\npullups bw 10 8 6'} value={text} onChange={setText} />
        <button type="button" disabled={!text.trim()} onClick={read}>
          Read my notes
        </button>
      </div>
    )
  }
  const change = (i: number, part: Partial<Reviewed>) => setReview({ ...review, lines: review.lines.map((l, j) => (j === i ? { ...l, ...part } : l)) })
  const checked = review.lines.map((l) => {
    const exercise = exercises.find((e) => e.id === l.choice)
    return { ...l, exercise, parsed: parseSets(l.text, form.unit, !!exercise && isBodyweight(exercise)) }
  })
  const used = checked.filter((l) => l.choice !== SKIP)
  const open = used.filter((l) => !l.exercise || l.parsed.problem).length
  const use = () => {
    const rows = new Map<string, string[]>()
    const aliases: Record<string, string> = {}
    for (const l of used) {
      rows.set(l.choice, [...(rows.get(l.choice) ?? []), formatSets(l.parsed.sets, form.unit, isBodyweight(l.exercise!))])
      if (!(l.line.match?.sure && l.line.match.id === l.choice)) aliases[normalizeName(l.line.name)] = l.choice
    }
    onUse([...rows].map(([exerciseId, parts]) => ({ exerciseId, text: parts.join(', '), effort: null })), aliases)
    setReview(null)
    setText('')
  }
  const group = (list: Exercise[]) => list.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)
  return (
    <div className="paste review">
      <h2 ref={heading} tabIndex={-1}>
        Check what I read
      </h2>
      {!checked.length && <p className="warning">⚠ No exercises found. Each line needs a name and numbers, like bench 62.5x8 8 7.</p>}
      <ul>
        {checked.map((l, i) => {
          const guess = l.choice === l.line.match?.id && !l.line.match.sure
          const name = l.line.name
          return (
            <li key={i}>
              <p className="raw">{l.line.raw}</p>
              <div className="fix-line">
                <select aria-label={`Exercise for ${name}`} aria-invalid={!l.choice || undefined} value={l.choice} onChange={(e) => change(i, { choice: e.target.value })}>
                  <option value="" disabled>
                    Which exercise?
                  </option>
                  <option value={NEW}>Add as a new exercise</option>
                  <option value={SKIP}>Leave this line out</option>
                  <optgroup label="Today">{group(exercises.filter((e) => planned.includes(e.id)))}</optgroup>
                  <optgroup label="All exercises">{group(exercises.filter((e) => !planned.includes(e.id)))}</optgroup>
                </select>
                <input type="text" aria-label={`Sets for ${name}`} aria-invalid={(l.choice !== SKIP && !!l.parsed.problem) || undefined} disabled={l.choice === SKIP} value={l.text} onChange={(e) => change(i, { text: e.target.value })} />
              </div>
              {l.choice === NEW ? (
                <NewExercise name={name} onAdd={(e) => void addExercise(e).then(() => change(i, { choice: e.id }))} />
              ) : l.choice === SKIP ? (
                <p className="hint">Left out.</p>
              ) : !l.choice ? (
                <p className="error">I don't know "{name}". Choose the exercise and I'll remember it.</p>
              ) : l.parsed.problem ? (
                <p className="error">{l.parsed.problem}</p>
              ) : (
                <p className={guess || l.parsed.unsure ? 'warning' : 'hint'}>
                  {guess || l.parsed.unsure ? '⚠ Please check: ' : '✓ '}
                  {l.exercise!.name}, {readBack(l.parsed.sets, l.exercise!, form.unit)}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {review.skipped.length > 0 && <p className="hint">Not read as exercises: {review.skipped.join(' / ')}</p>}
      <div className="buttons">
        <button type="button" className="primary" disabled={!used.length || open > 0} onClick={use}>
          Put these in the table
        </button>
        <button type="button" onClick={() => setReview(null)}>
          Back to my notes
        </button>
        {open > 0 && <span className="hint">{open === 1 ? '1 line still needs' : `${open} lines still need`} your help.</span>}
      </div>
    </div>
  )
}

function Saved({ session, state, today, run, onEdit, onError }: { session: Session; state: AppState; today: string; run: Run; onEdit: () => void; onError: (e: unknown) => void }) {
  const { training, settings: { unit } } = state
  const rows = afterSession(session, training, state.profile!, today)
  const next = nextSession(training, state.profile!, today)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section>
      <h1 ref={heading} tabIndex={-1}>
        Saved
      </h1>
      <p className="intro">
        {niceDate(session.date)}: {session.status === 'trained' ? 'your targets are updated.' : session.status === 'rest' ? 'rest day.' : 'session skipped.'}
      </p>
      <PainNotice state={state} today={today} />
      {rows.length > 0 && (
        <>
          <h2>Next time</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Exercise</th>
                <th scope="col">Target</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ exercise, target }) => (
                <tr key={exercise.id}>
                  <th scope="row">{exercise.name}</th>
                  <td className={target.action === 'up' ? 'num up' : 'num'}>
                    {target.action === 'up' && '▲ '}
                    {targetText(target, exercise, unit)}
                  </td>
                  <td className="soft">{target.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <Fixes state={state} today={today} run={run} />
      <div className="buttons">
        <button type="button" onClick={onEdit}>
          Change this entry
        </button>
      </div>
      {next && (
        <>
          <h2>Your next session</h2>
          <NextSession next={next} unit={unit} onError={onError} />
        </>
      )}
    </section>
  )
}

export function Log({ state, refresh, onError }: { state: AppState; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
  const { training, settings: { unit } } = state
  const profile = state.profile!
  const today = toDate(new Date())
  const exercises = allExercises(training.custom)
  const [form, setForm] = useState<LogDraft>(() => (training.draft ? inUnit(training.draft, unit, exercises) : formFor(today, state)))
  const [resumed, setResumed] = useState(training.draft !== null)
  /** What the date box shows. It only reaches the form once it is a complete, possible date. */
  const [dateText, setDateText] = useState(form.date)
  const [showErrors, setShowErrors] = useState(false)
  const [saved, setSaved] = useState<Session | null>(null)
  const [busy, setBusy] = useState(false)
  const [pasted, setPasted] = useState(false)
  const [adding, setAdding] = useState('')
  const table = useRef<HTMLDivElement>(null)

  const run: Run = (work) => {
    setBusy(true)
    void work().then(refresh).catch(onError).finally(() => setBusy(false))
  }
  const update = (part: Partial<LogDraft>) => {
    const next = { ...form, ...part }
    setForm(next)
    window.gain.saveLogDraft(next).catch(onError)
  }
  /** Shows a date as it is stored, dropping anything unfinished. */
  const load = (date: string) => {
    setForm(formFor(date, state))
    setDateText(date)
    setResumed(false)
    setShowErrors(false)
    setSaved(null)
    window.gain.saveLogDraft(null).catch(onError)
  }

  if (saved) return <Saved session={saved} state={state} today={today} run={run} onEdit={() => load(saved.date)} onError={onError} />

  const { date, status, day, rows, pains } = form
  const validDate = dateText === date && date <= today
  const existing = training.sessions.find((s) => s.date === date)
  const block = validDate ? blockOn(training.blocks, date) : null
  const targets = new Map(block && day !== null && block.days[day] ? dayRows(block, day, date, training, profile).map((r) => [r.exercise.id, r.target]) : [])
  const checked = rows.flatMap((row) => {
    const exercise = exercises.find((e) => e.id === row.exerciseId)
    return exercise ? [{ row, exercise, target: targets.get(exercise.id), parsed: row.text.trim() ? parseSets(row.text, form.unit, isBodyweight(exercise)) : null }] : []
  })
  const typed = checked.filter((r) => r.parsed)
  const empty = checked.filter((r) => !r.parsed && r.target)
  const unknown = empty.filter((r) => r.target!.weightKg === null)
  const setRow = (id: string, part: Partial<Line>) => update({ rows: rows.map((r) => (r.exerciseId === id ? { ...r, ...part } : r)) })

  const changeDate = (next: string) => {
    setDateText(next)
    // Typing a year passes through 0002, 0020 and 0202.
    if (next < '2000' || next > today) return
    if (typed.length || pains.length) {
      // Typed sets stay: the date was probably just wrong.
      const nextDay = blockOn(training.blocks, next)?.id === block?.id ? day : null
      update({ date: next, day: nextDay, pains: pains.map((p) => ({ ...p, date: next })) })
    } else load(next)
  }

  const save = (asPlanned: boolean) => {
    if (!validDate || (status === 'trained' && (typed.some((r) => r.parsed!.problem) || (!asPlanned && !typed.length)))) {
      setShowErrors(true)
      requestAnimationFrame(() => (table.current?.querySelector<HTMLElement>('[aria-invalid]') ?? table.current?.querySelector('input'))?.focus())
      return
    }
    const session: Session = {
      date, status,
      blockId: block?.id ?? null,
      day: status === 'rest' ? null : day,
      light: block?.lightWeeks.includes(weekOf(block, date)) ?? false,
      entries: status !== 'trained' ? [] : checked.flatMap(({ row, target, parsed }) => {
        const sets = parsed ? parsed.sets : asPlanned && target ? target.reps.map((reps) => ({ weightKg: target.weightKg!, reps })) : []
        return sets.length ? [{ exerciseId: row.exerciseId, effort: row.effort, sets }] : []
      })
    }
    run(async () => {
      await window.gain.saveSession({ session, pains, aliases: form.aliases })
      // First the new data, so the targets shown already count this session.
      await refresh()
      setSaved(session)
    })
  }

  const dayOptions = block?.days.map((d, i) => [String(i), d.name] as const) ?? []
  const free = exercises.filter((e) => !rows.some((r) => r.exerciseId === e.id))
  const recent = training.sessions.toReversed().slice(0, 14)
  return (
    <section className="wide">
      <h1>Log session</h1>
      {resumed && (
        <p className="notice">
          <span>This is the entry you didn't finish.</span>
          <button type="button" onClick={() => load(today)}>
            Discard it
          </button>
        </p>
      )}
      {!block && validDate && <p className="hint">You have no plan for this date, so there are no targets. You can still log anything.</p>}
      <div className="log-head">
        <label>
          Date
          <input type="date" value={dateText} max={today} aria-invalid={!validDate || undefined} onChange={(e) => changeDate(e.target.value)} />
        </label>
        {dayOptions.length > 0 && status !== 'rest' && (
          <label>
            Workout
            <select value={day === null ? '' : String(day)} onChange={(e) => {
              const next = e.target.value === '' ? null : Number(e.target.value)
              update({ day: next, rows: withPlanned(rows, date, next, state) })
            }}>
              <option value="">Something else</option>
              {dayOptions.map(([v, name]) => (
                <option key={v} value={v}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!validDate && <p className="error">Choose today or an earlier date.</p>}
      {existing && (
        <p className="notice">
          <span>{niceDate(date)} is already logged. Saving replaces it.</span>
          <button type="button" disabled={busy} onClick={() => run(async () => {
            await window.gain.deleteSession(date)
            await window.gain.saveLogDraft(null)
            // Rebuilt without the deleted day, since this render still has it.
            setForm(formFor(date, { ...state, training: { ...training, sessions: training.sessions.filter((s) => s.date !== date), pains: training.pains.filter((p) => p.date !== date) } }))
            setResumed(false)
          })}>
            Delete this entry
          </button>
        </p>
      )}
      <RadioField
        label="What did you do?"
        value={status}
        onChange={(next) => update({ status: next })}
        options={[{ value: 'trained', label: 'Trained' }, { value: 'rest', label: 'Rest day' }, { value: 'skipped', label: 'Skipped' }]}
      />

      {status === 'trained' && validDate && (
        <>
          {targets.size > 0 && (
            <div className="quick">
              <button type="button" className="primary" disabled={busy || pasted || !empty.length || unknown.length > 0} onClick={() => save(true)}>
                {typed.length ? 'Save, and the rest as planned' : 'Did it exactly as planned'}
              </button>
              {unknown.length > 0 && (
                <p className="hint">
                  Not possible yet: {unknown.map((r) => r.exercise.name).join(', ')} {unknown.length === 1 ? 'has' : 'have'} no weight. Type what you used this once.
                </p>
              )}
            </div>
          )}
          <Paste
            form={form}
            onPending={setPasted}
            exercises={exercises}
            training={training}
            addExercise={async (e) => {
              await window.gain.addExercise(e).then(refresh).catch(onError)
            }}
            onUse={(read, aliases) =>
              update({
                aliases: { ...form.aliases, ...aliases },
                rows: [...rows.map((r) => ({ ...r, text: read.find((x) => x.exerciseId === r.exerciseId)?.text ?? r.text })), ...read.filter((x) => !rows.some((r) => r.exerciseId === x.exerciseId))]
              })
            }
          />

          <h2>Your sets</h2>
          <p className="hint">Type weight x reps, like 62.5x8 8 7. Leave a row empty if you didn't do it. Enter jumps to the next row.</p>
          {showErrors && !typed.length && <p className="error">Type at least one exercise, or choose Rest day or Skipped.</p>}
          <div ref={table} className="log-rows">
            {checked.map(({ row, exercise, target, parsed }) => {
              const problem = parsed?.problem
              return (
                <div className="log-row" key={exercise.id} role="group" aria-label={exercise.name}>
                  <div>
                    <strong>{exercise.name}</strong>
                    <small>{target ? targetText(target, exercise, unit) : 'Not in the plan'}</small>
                  </div>
                  <div>
                    <input
                      type="text"
                      autoComplete="off"
                      aria-label={`Sets of ${exercise.name}`}
                      aria-invalid={(showErrors && !!problem) || undefined}
                      placeholder={target && target.weightKg !== null ? formatSets(target.reps.map((reps) => ({ weightKg: target.weightKg!, reps })), unit, isBodyweight(exercise)) : isBodyweight(exercise) ? 'bw 10 8 6' : '40x10 10 9'}
                      value={row.text}
                      onChange={(e) => setRow(exercise.id, { text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return
                        const inputs = [...table.current!.querySelectorAll('input')]
                        inputs[inputs.indexOf(e.currentTarget) + 1]?.focus()
                      }}
                    />
                    {parsed && (
                      <p className={problem ? (showErrors ? 'error' : 'hint') : parsed.unsure ? 'warning' : 'hint'}>
                        {problem ?? `${parsed.unsure ? '⚠ Check: ' : '✓ '}${readBack(parsed.sets, exercise, unit)}`}
                      </p>
                    )}
                  </div>
                  <div className="effort" role="group" aria-label={`How was ${exercise.name}?`}>
                    {(Object.keys(EFFORT_NAMES) as (keyof typeof EFFORT_NAMES)[]).map((k) => (
                      <button key={k} type="button" className="toggle" aria-pressed={row.effort === k} onClick={() => setRow(exercise.id, { effort: row.effort === k ? null : k })}>
                        {EFFORT_NAMES[k]}
                      </button>
                    ))}
                  </div>
                  {target ? <span /> : (
                    <button type="button" className="quiet" aria-label={`Remove ${exercise.name}`} onClick={() => update({ rows: rows.filter((r) => r.exerciseId !== exercise.id) })}>
                      Remove
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <label className="add">
            Add another exercise
            <select value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">Choose…</option>
              <option value={NEW}>Not in the list, add it</option>
              {MUSCLES.map((m) => (
                <optgroup key={m} label={m}>
                  {free.filter((e) => e.muscle === m).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button type="button" disabled={!adding || adding === NEW} onClick={() => {
              update({ rows: [...rows, { exerciseId: adding, text: '', effort: null }] })
              setAdding('')
            }}>
              Add
            </button>
          </label>
          {adding === NEW && (
            <NewExercise
              name=""
              onCancel={() => setAdding('')}
              onAdd={(e) => run(async () => {
                await window.gain.addExercise(e)
                update({ rows: [...rows, { exerciseId: e.id, text: '', effort: null }] })
                setAdding('')
              })}
            />
          )}
        </>
      )}

      {validDate && (
        <details open={pains.length > 0 || undefined}>
          <summary>Something hurts</summary>
          <BodyMap date={date} pains={pains} onChange={(next) => update({ pains: next })} exercises={checked.map((r) => [r.exercise.id, r.exercise.name])} />
        </details>
      )}

      <div className="actions">
        <button type="button" className="primary" disabled={busy || pasted} onClick={() => save(false)}>
          {status === 'trained' ? 'Save session' : status === 'rest' ? 'Save rest day' : 'Save as skipped'}
        </button>
        <span className="hint">{pasted ? 'Put your pasted notes in the table first, or empty the box.' : 'What you type is kept until you save.'}</span>
      </div>

      {recent.length > 0 && (
        <>
          <h2>Logged before</h2>
          <ul className="changes">
            {recent.map((s) => (
              <li key={s.date}>
                <span>
                  {niceDate(s.date)}
                  <small>
                    {s.status === 'rest' ? 'Rest day' : s.status === 'skipped' ? 'Skipped' : s.entries.map((e) => exercises.find((x) => x.id === e.exerciseId)?.name ?? e.exerciseId).join(', ')}
                  </small>
                </span>
                <button type="button" aria-label={`Open ${niceDate(s.date)}`} onClick={() => load(s.date)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
