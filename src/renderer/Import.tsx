import { useMemo, useRef, useState } from 'react'
import { toDate } from '../core/dates'
import { allExercises } from '../core/exercises'
import { buildSessions, decodeText, FIELDS, guessColumns, guessUnit, LEAVE_OUT, orderMatters, readCsv, readNotes, readTable, type Columns, type DateOrder, type Field } from '../core/importer'
import { matchExercise, normalizeName } from '../core/notes'
import { readXlsx, type Sheet } from '../core/xlsx'
import type { AppState } from '../shared/api'
import type { Unit } from '../shared/units'
import { RadioField, SelectField, TextField } from './fields'
import { NewExercise } from './Log'
import { longDate } from './Photos'

const FIELD_NAMES: Record<Field, string> = { date: 'Date', exercise: 'Exercise', weight: 'Weight', reps: 'Reps', sets: 'Number of sets', entry: 'Weight and reps together, like 60x8 8 7' }
const NEW = 'new'
type Table = { sheets: Sheet[]; sheet: number; columns: Columns }

/** Past training from notes, CSV or Excel. Everything is checked by the user before it is saved. */
export function Import({ state, refresh, onError }: { state: AppState; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
  const { training, settings } = state
  const today = toDate(new Date())
  const exercises = useMemo(() => allExercises(training.custom), [training.custom])
  const [text, setText] = useState('')
  const [table, setTable] = useState<Table | null>(null)
  const [reading, setReading] = useState(false)
  const [unit, setUnit] = useState<Unit>(settings.unit)
  const [order, setOrder] = useState<DateOrder | null>(null)
  const [choice, setChoice] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  const start = () => {
    setReading(true)
    setNotice('')
    setChoice({})
    setOrder(null)
    requestAnimationFrame(() => heading.current?.focus())
  }
  const stop = () => {
    setReading(false)
    setTable(null)
  }
  const useSheet = (sheets: Sheet[], sheet: number) => {
    const header = sheets[sheet]!.rows[0]!
    const columns = guessColumns(header)
    setTable({ sheets, sheet, columns })
    setUnit(guessUnit(columns.weight === null ? '' : header[columns.weight]!, settings.unit))
    setChoice({})
  }
  const openFile = async (file: File) => {
    if (file.size > 50_000_000) throw new Error('This file is too big. The limit is 50 MB.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (/\.xls$/i.test(file.name)) throw new Error('This is an old Excel file. Open it in Excel and save it as .xlsx or .csv.')
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) useSheet(await readXlsx(bytes), 0)
    else if (/\.(txt|md)$/i.test(file.name)) {
      setText(decodeText(bytes))
      setTable(null)
    } else {
      const rows = readCsv(decodeText(bytes))
      if (rows.length < 2 || rows[0]!.length < 2) throw new Error("This file doesn't have rows and columns Gain can read.")
      useSheet([{ name: file.name, rows }], 0)
    }
    start()
  }

  const rows = table?.sheets[table.sheet]!.rows
  const unclear = useMemo(() => {
    if (!reading) return false
    if (!table) return orderMatters(text.split('\n').map((l) => l.replace(/^[\s#*•-]+/, '')).filter((l) => !/^\d+[-.]\d+\s*(x|\*|kg|lb|reps?)/i.test(l)))
    const c = table.columns.date
    return c !== null && orderMatters(rows!.slice(1).map((r) => r[c] ?? ''))
  }, [reading, table, text, rows])
  const ready = reading && (!unclear || order !== null) && (!table || (table.columns.date !== null && table.columns.exercise !== null && (table.columns.reps !== null || table.columns.entry !== null)))
  const read = useMemo(() => {
    if (!ready) return null
    const by = order ?? 'day'
    return table ? readTable(rows!.slice(1), rows![0]!, table.columns, by, unit, today) : readNotes(text, by, unit, exercises, training.aliases, today)
  }, [ready, order, table, rows, unit, today, text, exercises, training.aliases])
  const names = useMemo(() => {
    const out = new Map<string, { count: number; example: string; guess: ReturnType<typeof matchExercise> }>()
    for (const l of read?.lines ?? []) {
      const n = out.get(l.name)
      if (n) n.count++
      else out.set(l.name, { count: 1, example: l.raw, guess: matchExercise(l.name, exercises, training.aliases) })
    }
    // What needs the user comes first.
    const rank = (g: ReturnType<typeof matchExercise>) => (!g ? 0 : g.sure ? 2 : 1)
    return [...out].sort(([, a], [, b]) => rank(a.guess) - rank(b.guess) || b.count - a.count)
  }, [read, exercises, training.aliases])
  const chosen = useMemo(() => Object.fromEntries(names.map(([n, x]) => [n, choice[n] ?? x.guess?.id ?? ''])), [names, choice])
  const logged = useMemo(() => new Set(training.sessions.map((s) => s.date)), [training.sessions])
  const result = useMemo(() => read && buildSessions(read.lines, chosen, exercises, unit, logged), [read, chosen, exercises, unit, logged])
  const open = names.filter(([n]) => !chosen[n] || chosen[n] === NEW).length

  const save = async () => {
    setBusy(true)
    try {
      const aliases = Object.fromEntries(names.flatMap(([n, x]) => {
        const key = normalizeName(n)
        const id = chosen[n]!
        return id === LEAVE_OUT || !key || (x.guess?.sure && x.guess.id === id) ? [] : [[key, id]]
      }))
      const added = await window.gain.importSessions(result!.sessions, aliases)
      await refresh()
      stop()
      setText('')
      setNotice(`✓ ${added} ${added === 1 ? 'session' : 'sessions'} imported.`)
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }

  if (!reading) {
    return (
      <div className="paste">
        <p>Your weights plan and records get better with history. Days you already logged are never changed.</p>
        <TextField label="Paste old notes" hint="Each day starts with a line that has its date, for example: 3 March." rows={6} placeholder={'3 March Push\nbench 60x8 8 7\nohp 40x8\n\n5 March Pull\nrow 50x10 10 9'} value={text} onChange={setText} />
        <div className="buttons">
          <button type="button" disabled={!text.trim()} onClick={start}>Read my notes</button>
          <label className="file">
            Choose an Excel or CSV file
            <input type="file" aria-label="Choose an Excel or CSV file" accept=".xlsx,.xlsm,.xls,.csv,.tsv,.txt,.md" onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void openFile(file).catch(onError)
            }} />
          </label>
        </div>
        <p role="status">{notice}</p>
      </div>
    )
  }
  const problems = [...(read?.problems ?? []), ...(result?.problems ?? [])]
  const header = rows?.[0] ?? []
  return (
    <div className="paste review">
      <h3 ref={heading} tabIndex={-1}>Check your old training</h3>
      {table && (
        <>
          {table.sheets.length > 1 && <SelectField label="Sheet" value={String(table.sheet)} onChange={(v) => useSheet(table.sheets, Number(v))} options={table.sheets.map((s, i) => [String(i), s.name] as const)} />}
          <p>Which column is which? I guessed from the first row.</p>
          <div className="pair">
            {FIELDS.map((f) => (
              <SelectField key={f} label={FIELD_NAMES[f]} value={table.columns[f] === null ? 'none' : String(table.columns[f])}
                onChange={(v) => setTable({ ...table, columns: { ...table.columns, [f]: v === 'none' ? null : Number(v) } })}
                options={[['none', 'Not in my file'], ...header.map((h, i) => [String(i), h.trim() || `Column ${i + 1}`] as const)]} />
            ))}
          </div>
        </>
      )}
      <RadioField label="Weights are in" value={unit} onChange={setUnit} options={[{ value: 'kg', label: 'Kilograms (kg)' }, { value: 'lb', label: 'Pounds (lb)' }]} />
      {unclear && <RadioField label="What does 3/4 mean in your dates?" value={order} onChange={setOrder} options={[{ value: 'day', label: '3 April' }, { value: 'month', label: 'March 4' }]} />}
      {!ready && <p className="warning">⚠ {unclear && !order ? 'Choose how your dates are written.' : 'Choose at least the date, the exercise, and the reps.'}</p>}
      {read && result && (
        <>
          {names.length > 0 && <h3>Match the exercises</h3>}
          <ul>
            {names.map(([name, x]) => (
              <li key={name}>
                <div className="fix-line">
                  <span><strong>{name}</strong> <small>{x.count}×</small><small className="example">{x.example}</small></span>
                  <select aria-label={`Exercise for ${name}`} aria-invalid={!chosen[name] || undefined} value={chosen[name]} onChange={(e) => setChoice({ ...choice, [name]: e.target.value })}>
                    <option value="" disabled>Which exercise?</option>
                    <option value={NEW}>Add as a new exercise</option>
                    <option value={LEAVE_OUT}>Leave it out</option>
                    {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                {chosen[name] === NEW && <NewExercise name={name} onAdd={(e) => void window.gain.addExercise(e).then(refresh).then(() => setChoice((c) => ({ ...c, [name]: e.id }))).catch(onError)} />}
                {x.guess && !x.guess.sure && chosen[name] === x.guess.id && <p className="warning">⚠ Please check this one.</p>}
              </li>
            ))}
          </ul>
          {result.check.length > 0 && (
            <details>
              <summary>⚠ {result.check.length} {result.check.length === 1 ? 'line' : 'lines'} to check</summary>
              <ul>{result.check.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </details>
          )}
          {problems.length > 0 && (
            <details open={problems.length <= 5}>
              <summary>⚠ {problems.length} {problems.length === 1 ? 'thing' : 'things'} I left out</summary>
              <ul>{problems.slice(0, 200).map((p, i) => <li key={i}>{p}</li>)}</ul>
            </details>
          )}
          <p role="status" className="found">
            {result.sessions.length ? `${result.sessions.length} ${result.sessions.length === 1 ? 'session' : 'sessions'}, ${longDate(result.sessions[0]!.date)} to ${longDate(result.sessions.at(-1)!.date)}.` : 'Nothing to import yet.'}
            {result.already > 0 && ` ${result.already} ${result.already === 1 ? 'day is' : 'days are'} already logged and will stay as ${result.already === 1 ? 'it is' : 'they are'}.`}
          </p>
        </>
      )}
      <div className="buttons">
        <button type="button" className="primary" disabled={busy || !result?.sessions.length || open > 0} onClick={() => void save()}>Import</button>
        <button type="button" onClick={stop}>Back</button>
        {open > 0 && <span className="hint">{open} {open === 1 ? 'exercise needs' : 'exercises need'} your help.</span>}
      </div>
    </div>
  )
}
