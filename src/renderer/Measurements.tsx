import { useState } from 'react'
import { niceDate, toDate } from '../core/dates'
import { growthText, tapeDays, type Growth } from '../core/growth'
import { change, noiseFloor, scanDays, START_NOISE, usable, type Change, type Day } from '../core/noise'
import { AREAS, areaOf, LIMBS, PLACE_LIMITS, SITES, tapeSchema, VOLUMES, type Area, type Places, type Scan, type Site, type Tape, type Volume } from '../shared/scan'
import { NumberField, TextField } from './fields'
import type { Run } from './meals'
import { longDate } from './Photos'

const AREA_NAMES: Record<Area, string> = { neck: 'Neck', shoulders: 'Shoulders', chest: 'Chest', waist: 'Waist', hips: 'Hips', upperArm: 'Upper arm', forearm: 'Forearm', thigh: 'Thigh', calf: 'Calf' }
export const nameOf = (site: Site | Volume) => {
  const base = site.replace(/[LR]$/, '')
  const name = base === 'torso' ? 'Chest and belly' : AREA_NAMES[base as Area]
  return base === site ? name : `${name}, ${site.endsWith('L') ? 'left' : 'right'}`
}
const signed = (cm: number) => `${cm < 0 ? '−' : '+'}${Math.abs(cm).toFixed(1)} cm`

function Verdict({ change: c }: { change: Change | null }) {
  if (!c) return <span className="soft">–</span>
  if (!c.real) return <span className="soft">No real change</span>
  return <>{c.cm > 0 ? '▲' : '▼'} {signed(c.cm)}</>
}

type Row = Pick<Day, 'date' | 'girths'>
/** One day next to the one before it. Anything under the floor is not called a change. */
export function Table({ day, before, floor, caption, missing }: { day: Row; before: Row | undefined; floor: Record<Area, number>; caption: string; missing: string }) {
  const rows = SITES.filter((s) => day.girths[s] !== null || before?.girths[s] != null)
  return (
    <table className="measures">
      <caption className="hidden">{caption}</caption>
      <thead><tr><th scope="col">Around</th>{before && <th scope="col">{niceDate(before.date)}</th>}<th scope="col">{niceDate(day.date)}</th>{before && <><th scope="col">Change</th><th scope="col">Counts from</th></>}</tr></thead>
      <tbody>
        {rows.map((s) => {
          const [now, then] = [day.girths[s], before?.girths[s] ?? null]
          return (
            <tr key={s}>
              <th scope="row">{nameOf(s)}</th>
              {before && <td className="num">{then === null ? <span className="soft">{missing}</span> : `${then.toFixed(1)} cm`}</td>}
              <td className="num">{now === null ? <span className="soft">{missing}</span> : `${now.toFixed(1)} cm`}</td>
              {before && <><td className="num"><Verdict change={now === null || then === null ? null : change(then, now, floor[areaOf(s)])} /></td><td className="num soft">±{floor[areaOf(s)].toFixed(1)} cm</td></>}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export const floorOf = (scans: Scan[]) => {
  const noise = noiseFloor(scans)
  return Object.fromEntries(AREAS.map((a) => [a, noise[a].cm])) as Record<Area, number>
}

export function sides(girths: Day['girths'], floor: Record<Area, number>): { real: boolean; text: string } | null {
  const both = LIMBS.flatMap((a) => {
    const [l, r] = [girths[`${a}L`], girths[`${a}R`]]
    return l === null || r === null ? [] : [{ a, c: change(r, l, floor[a]) }]
  })
  if (!both.length) return null
  const real = both.filter(({ c }) => c.real).map(({ a, c }) => `your ${c.cm > 0 ? 'left' : 'right'} ${AREA_NAMES[a].toLowerCase()} is ${Math.abs(c.cm).toFixed(1)} cm larger`)
  return { real: real.length > 0, text: real.length ? `Left and right: ${real.join(', ')}.` : 'Left and right: no real difference.' }
}

/** `against` is the day to compare with, null for the first one. */
export function Measurements({ scans, date, against, growth }: { scans: Scan[]; date: string; against: string | null; growth: Growth | null }) {
  const days = scanDays(scans)
  const day = days.find((d) => d.date === date)
  if (!day) return null
  const before = days.find((d) => d.date === against)
  const uneven = sides(day.girths, floorOf(scans))
  const noise = noiseFloor(scans)
  const floor = floorOf(scans)
  const pairs = Math.max(...AREAS.map((a) => noise[a].pairs))
  const litres = (d: Day | undefined, v: Volume) => {
    const list = usable(scans).filter((s) => s.date === d?.date).flatMap((s) => s.measured.volumes[v] ?? [])
    return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null
  }
  const show = (n: number | null) => (n === null ? '–' : `${n.toFixed(n < 10 ? 2 : 1)} l`)
  return (
    <>
      <h2>Measurements</h2>
      <p>{longDate(day.date)}{day.scans > 1 && `, average of ${day.scans} scans`}{before ? `, compared with ${longDate(before.date)}.` : '. Changes show up here after your next scan day.'}</p>
      <Table day={day} before={before} floor={floor} caption={`Measurements from ${longDate(day.date)}`} missing="Couldn't measure" />
      {uneven && <p className={uneven.real ? 'warning' : ''}>{uneven.real && '◐ '}{uneven.text}</p>}
      <p className="hint">
        A smaller difference than "counts from" can come from scanning alone, so it isn't called a change. {pairs
          ? `Based on ${pairs === 1 ? 'one same-day comparison' : `${pairs} same-day comparisons`} of yours and careful starting values.`
          : 'These are careful starting values. Scan twice on the same day, and Gain learns how exact your own scans are.'}
      </p>
      <h3>What this means</h3>
      <p>{growth ? growthText(growth) : 'From your third scan day, at least 12 weeks after the first, Gain also says which areas grow and which lag behind.'}</p>
      <details>
        <summary>Volume</summary>
        <p className="hint">A second signal next to the sizes, for part of each area. Gain doesn't know yet how exact it is, so don't read much into small differences.</p>
        <table className="measures">
          <thead><tr><th scope="col">Part</th><th scope="col">{niceDate(day.date)}</th>{before && <th scope="col">{niceDate(before.date)}</th>}</tr></thead>
          <tbody>{VOLUMES.map((v) => <tr key={v}><th scope="row">{nameOf(v)}</th><td className="num">{show(litres(day, v))}</td>{before && <td className="num">{show(litres(before, v))}</td>}</tr>)}</tbody>
        </table>
      </details>
    </>
  )
}

/** The keyboard way to move the rings, next to dragging them. */
export function MovePlaces({ places, height, busy, count, onMove, onActive, onSave, onCancel }: {
  places: Places; height: number; busy: boolean; count: number
  onMove: (area: Area, share: number) => void; onActive: (area: Area) => void; onSave: (to: Places | 'auto') => void; onCancel: () => void
}) {
  return (
    <div>
      <h3>Move the measuring places</h3>
      <p>Drag the rings on the body, or use the sliders. Left and right move together. {count > 1 && `${count === 2 ? 'Both' : `All ${count}`} scans are measured again at the new places, so they stay comparable.`}</p>
      {AREAS.map((a) => {
        const arm = a === 'upperArm' || a === 'forearm'
        const where = `${(places[a] * height).toFixed(1)} cm ${arm ? 'down the arm' : 'above the floor'}`
        return (
          <label key={a} className="place">
            <span>{AREA_NAMES[a]}</span>
            <input type="range" min={PLACE_LIMITS[a][0]} max={PLACE_LIMITS[a][1]} step={0.001} value={places[a]} aria-valuetext={where} onFocus={() => onActive(a)} onChange={(e) => onMove(a, Number(e.target.value))} />
            <small>{where}</small>
          </label>
        )
      })}
      <div className="buttons">
        <button type="button" className="primary" disabled={busy} onClick={() => onSave(places)}>Save and measure</button>
        <button type="button" disabled={busy} onClick={() => onSave('auto')}>Find them automatically</button>
        <button type="button" className="quiet" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

function TapeForm({ tape, date: start, run, onDone }: { tape: Tape[]; date: string; run: Run; onDone: () => void }) {
  const today = toDate(new Date())
  const [date, setDate] = useState(start)
  const stored = (d: string) => tape.find((t) => t.date === d)?.values ?? {}
  const [values, setValues] = useState<Partial<Record<Site, number | null>>>(stored(start))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const save = () => {
    const entered = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined))
    const parsed = tapeSchema.safeParse({ date, values: entered })
    const wrong: Record<string, string> = {}
    for (const issue of parsed.error?.issues ?? []) wrong[String(issue.path.at(-1))] ??= issue.message
    if (date > today) wrong.date = 'This date is in the future.'
    if (!Object.keys(entered).length) wrong.all = 'Enter at least one value.'
    setErrors(wrong)
    if (parsed.success && !Object.keys(wrong).length) run(async () => (await window.gain.saveTape(parsed.data), onDone()))
  }
  return (
    <form onSubmit={(e) => (e.preventDefault(), save())}>
      <TextField label="Measured on" type="date" value={date} error={errors.date} onChange={(d) => {
        setDate(d)
        if (tape.some((t) => t.date === d)) setValues(stored(d))
      }} />
      {/* The key fills the fields again when another day is chosen. */}
      <div className="tape-fields" key={tape.some((t) => t.date === date) ? date : 'new'}>
        {SITES.map((s) => <NumberField key={s} label={nameOf(s)} suffix="cm" value={values[s] ?? null} error={errors[s]} onChange={(v) => setValues((now) => ({ ...now, [s]: v }))} />)}
      </div>
      {errors.all && <p className="error" role="alert">{errors.all}</p>}
      <div className="buttons">
        <button type="submit" className="primary">Save tape values</button>
        <button type="button" className="quiet" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

export function TapeValues({ tape, date, open, run }: { tape: Tape[]; date: string; open: boolean; run: Run }) {
  const [form, setForm] = useState<string | null>(open && !tape.some((t) => t.date === date) ? date : null)
  const [shown, setShown] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const i = shown === null ? tape.length - 1 : tape.findIndex((t) => t.date === shown)
  const day = tape[i] ?? tape.at(-1)
  const [shownDay, before] = [day, day && tape[tape.indexOf(day) - 1]].map((t) => t && tapeDays([t])[0])
  return (
    <>
      <h2>Tape measure</h2>
      <p>For when a scan isn't possible or came out poorly. Tape values are only compared with other tape values, because a tape and a scan never agree exactly.</p>
      {form !== null ? <TapeForm key={form} tape={tape} date={form} run={run} onDone={() => setForm(null)} /> : (
        <>
          {tape.length > 1 && (
            <label className="field">
              Day
              <select value={day!.date} onChange={(e) => (setShown(e.target.value), setSure(false))}>
                {tape.toReversed().map((t) => <option key={t.date} value={t.date}>{longDate(t.date)}</option>)}
              </select>
            </label>
          )}
          {day && <Table day={shownDay!} before={before} floor={START_NOISE} caption={`Tape values from ${longDate(day.date)}`} missing="Not entered" />}
          <div className="buttons">
            <button type="button" onClick={() => setForm(date)}>Enter tape values</button>
            {day && <button type="button" className="quiet" onClick={() => setForm(day.date)}>Change these</button>}
            {day && !sure && <button type="button" className="quiet" onClick={() => setSure(true)}>Delete these</button>}
          </div>
          {day && sure && (
            <div className="notice">
              <span role="status">Delete the tape values from {longDate(day.date)}? This can't be undone.</span>
              <button type="button" onClick={() => run(async () => (await window.gain.deleteTape(day.date), setShown(null), setSure(false)))}>Delete tape values</button>
              <button type="button" className="quiet" onClick={() => setSure(false)}>Keep them</button>
            </div>
          )}
        </>
      )}
    </>
  )
}
