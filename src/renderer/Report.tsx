import { useEffect, useRef, useState } from 'react'
import { addDays, monthName, niceDate } from '../core/dates'
import { growthText, tapeDays } from '../core/growth'
import { scanDays, START_NOISE } from '../core/noise'
import { monthReport, reportMonths, usualMonth, type Lift, type MonthReport } from '../core/report'
import { weightText } from '../core/views'
import { HALF_TURN } from '../scan/measure'
import { transform, unpackMesh } from '../scan/mesh'
import type { AppState } from '../shared/api'
import type { Comparison } from '../shared/scan'
import type { SetLog } from '../shared/training'
import { toDisplay } from '../shared/units'
import { bodyPictures } from './bodyPictures'
import { coloursOf, Legend, MapWords } from './Compare'
import { floorOf, sides, Table } from './Measurements'
import { longDate } from './Photos'
import type { Scans } from './Scan'
import { SIDES } from './Viewer'
import { WeightChart } from './WeightChart'

type Map = { result: Comparison; pictures: string[] }

function Page({ report: r, month, state, map, note }: { report: MonthReport; month: string; state: AppState; map: Map | null; note: string | null }) {
  const { unit } = state.settings
  const show = (kg: number) => `${toDisplay(kg, unit).toFixed(1)} ${unit}`
  const setText = (s: SetLog, { exercise: e }: Lift) => (e.kind === 'reps' ? `${s.reps} reps` : `${weightText(s.weightKg, e, unit)} × ${s.reps}`)
  const floor = floorOf(state.scans)
  const [days, tape] = [scanDays(state.scans), tapeDays(state.tape)]
  const [now, before] = [r.scan?.now, r.scan?.before].map((s) => days.find((d) => d.date === s?.date))
  const uneven = now && sides(now.girths, floor)
  const [tapeNow, tapeBefore] = [r.tape?.now, r.tape?.before].map((t) => tape.find((d) => d.date === t?.date))
  const change = r.weight?.change
  return (
    <article className="paper print" aria-label={`Report for ${monthName(month)}`}>
      <h2>{monthName(month)}</h2>
      <p className="soft">Gain, monthly report. {r.finished ? `${longDate(r.from)} to ${longDate(r.to)}.` : `So far, up to ${longDate(r.to)}.`}</p>
      <dl className="figures-row">
        <div><dt>Sessions</dt><dd>{r.sessions.planned ? r.sessions.trained : '–'}<small>{r.sessions.planned ? `of ${r.sessions.planned} planned` : 'Nothing logged'}</small></dd></div>
        <div><dt>Weight</dt><dd>{r.weight ? show(r.weight.kg) : '–'}<small>{!r.weight ? 'No weigh-ins' : change == null ? 'Too few weigh-ins for a change' : `${change < 0 ? '−' : '+'}${show(Math.abs(change))}, first to last week`}</small></dd></div>
        <div><dt>Protein a day</dt><dd>{r.food ? `${Math.round(r.food.protein)} g` : '–'}<small>{r.food ? `target ${r.food.proteinTarget} g` : 'No full days logged'}</small></dd></div>
        <div><dt>Calories a day</dt><dd>{r.food ? Math.round(r.food.kcal) : '–'}<small>{r.food ? `target ${r.food.kcalTarget}, from ${r.food.days} ${r.food.days === 1 ? 'day' : 'days'}` : 'No full days logged'}</small></dd></div>
        <div><dt>Sleep</dt><dd>{r.sleep ? `${r.sleep.hours.toFixed(1)} h` : '–'}<small>{r.sleep ? `over ${r.sleep.nights} ${r.sleep.nights === 1 ? 'night' : 'nights'}` : 'Not logged'}</small></dd></div>
      </dl>

      <h3>Weekly verdicts</h3>
      {r.checkins.length ? (
        <table>
          <thead><tr><th scope="col">Week until</th><th scope="col">Weakest link</th></tr></thead>
          <tbody>{r.checkins.map((c) => <tr key={c.week}><th scope="row">{niceDate(addDays(c.week, 6))}</th><td>{c.headline}</td></tr>)}</tbody>
        </table>
      ) : <p>No weekly check-ins this month.</p>}

      <h3>Main lifts</h3>
      {r.lifts.length ? (
        <table>
          <thead><tr><th scope="col">Best set</th><th scope="col">Month before</th><th scope="col">This month</th></tr></thead>
          <tbody>{r.lifts.map((l) => <tr key={l.exercise.id}><th scope="row">{l.exercise.name}</th><td>{l.before ? setText(l.before, l) : '–'}</td><td>{setText(l.now, l)}{l.record && <strong className="up"> ▲ Record</strong>}</td></tr>)}</tbody>
        </table>
      ) : <p>No main lifts logged this month.</p>}
      {r.records.length > 0 && <p>Records in other exercises: {r.records.map((e) => e.name).join(', ')}.</p>}

      {r.weight && r.weight.count > 1 && <><h3>Weight, 8 weeks until {niceDate(r.to)}</h3><WeightChart days={state.food.days} today={r.to} unit={unit} /></>}

      <h3 className={now || tapeNow ? 'new-page' : ''}>Body</h3>
      <p className="soft">Accurate to roughly ±1 cm. Shows size and shape only, not muscle versus fat. Trust the trend over 2-3 scans.</p>
      {!now && !tapeNow && <p>No body scan or tape values this month.</p>}
      {r.growth && (now || tapeNow) && <p><strong>What this means:</strong> {growthText(r.growth)}</p>}
      {now && (
        <>
          <p>{before ? `Scan from ${longDate(now.date)}, compared with ${longDate(before.date)}.` : `Scan from ${longDate(now.date)}. There is no earlier scan to compare it with.`}</p>
          {map && (
            <>
              <div className="bodies">
                {SIDES.map(([name], i) => <figure key={name}><img src={map.pictures[i]} alt={`What changed, ${name.toLowerCase()}`} /><figcaption>{name}</figcaption></figure>)}
              </div>
              <Legend />
            </>
          )}
          {note && <p>{note}</p>}
          <h3>Measurements</h3>
          <Table day={now} before={before} floor={floor} caption={`Measurements from ${longDate(now.date)}`} missing="Couldn't measure" />
          <p className="soft">A smaller difference than "counts from" can come from scanning alone, so it isn't called a change.{uneven && ` ${uneven.text}`}</p>
          {map && <><h3>The map in words</h3><p className="soft">How much of each part has which colour. The map needs a larger change than the measurements before it shows one.</p><MapWords result={map.result} floor={floor} /></>}
        </>
      )}
      {tapeNow && (
        <>
          <h3>Tape measure</h3>
          <Table day={tapeNow} before={tapeBefore} floor={START_NOISE} caption={`Tape values from ${longDate(tapeNow.date)}`} missing="Not entered" />
        </>
      )}
    </article>
  )
}

export function MonthlyReport({ state, scans, today, onError }: { state: AppState; scans: Scans; today: string; onError: (e: unknown) => void }) {
  const months = reportMonths(state, today)
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<{ path: string; cloud: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  /** map null = it couldn't be made, or was stopped. */
  const [made, setMade] = useState<{ key: string; map: Map | null } | null>(null)
  const month = months.find((m) => m === picked) ?? usualMonth(months, today)
  const report = open && month ? monthReport(state, month, today) : null
  const [now, before] = [report?.scan?.now, report?.scan?.before]
  const locked = state.lock === 'locked'
  const key = now && before && !locked ? [now.id, now.turned, before.id, before.turned].join() : ''
  const { step, compare } = scans
  const wanted = useRef('')
  /** The comparison this report started. Others, like an import, are not stopped from here. */
  const asked = useRef('')
  wanted.current = key
  useEffect(() => {
    if (!key || step !== null || made?.key === key || asked.current === key) return
    asked.current = key
    void compare(now!.id, before!.id, (result) => {
      const finish = async () => {
        const bytes = result && (await window.gain.readScan(now!.id))
        if (!result || !bytes) return null
        const shape = unpackMesh(bytes)
        return { result, pictures: bodyPictures(now!.turned ? transform(shape, HALF_TURN) : shape, coloursOf(result, floorOf(state.scans)), now!.report.heightCm) }
      }
      void finish().catch((e) => (onError(e), null)).then((map) => wanted.current === key && setMade({ key, map }))
    })
  }, [key, step, made, compare])
  if (!month) return <><h2>Monthly report</h2><p className="hint">Your first report is ready once you've logged something.</p></>

  const map = made?.key === key ? made.map : null
  const waiting = key !== '' && made?.key !== key
  const note = locked && before ? 'The picture of what changed is left out, because photos and scans are locked.' : key && !waiting && !map ? 'The picture of what changed is left out, because these two scans were not compared.' : null
  const save = () => {
    setSaving(true)
    setSaved(null)
    window.gain.saveReport(month).then(setSaved).catch(onError).finally(() => setSaving(false))
  }
  return (
    <>
      <h2>Monthly report</h2>
      <p className="hint">Your month on a few pages, with body measurements and a picture of what changed. To save as a PDF.</p>
      <label className="field">
        Month
        <select value={month} onChange={(e) => (setPicked(e.target.value), setSaved(null))}>
          {months.map((m) => <option key={m} value={m}>{monthName(m)}{m === today.slice(0, 7) ? ', so far' : ''}</option>)}
        </select>
      </label>
      <div className="buttons">
        {!open ? <button type="button" onClick={() => setOpen(true)}>Show report</button> : (
          <>
            <button type="button" className="primary" disabled={waiting || saving} onClick={save}>{saving ? 'Saving…' : 'Save as PDF'}</button>
            <button type="button" className="quiet" onClick={() => (setOpen(false), setSaved(null))}>Close report</button>
          </>
        )}
      </div>
      {open && waiting && (
        <div className="notice">
          <span role="status">{step ?? 'Drawing the body'}… <small>Then you can save the report.</small></span>
          {step && asked.current === key && <button type="button" onClick={() => void window.gain.cancelScan()}>Leave the picture out</button>}
        </div>
      )}
      {report && locked && before && <p className="hint">Photos and scans are locked. Enter your password under Photos, below, to add the picture of what changed.</p>}
      {saved && <p role="status" className={saved.cloud ? 'warning' : ''}>✓ Saved in <span className="path">{saved.path}</span>{saved.cloud && '. ⚠ This folder syncs online.'}</p>}
      {report && !saved && <p className="hint">The PDF is an ordinary file, without a password. {map && 'It has a picture of your body, so choose a private folder.'}</p>}
      {report && <Page report={report} month={month} state={state} map={map} note={note} />}
    </>
  )
}
