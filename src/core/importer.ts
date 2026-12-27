import type { Entry, Session, SetLog } from '../shared/training'
import { toKg, type Unit } from '../shared/units'
import { addDays } from './dates'
import { isBodyweight, type Exercise } from './exercises'
import { formatSets, parseNotes, parseSets } from './notes'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_NAME = '(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\\b[\\s,.:]*)?'
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`
const PATTERNS = {
  iso: new RegExp(`^${DAY_NAME}(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})(?!\\d)`, 'i'),
  number: new RegExp(`^${DAY_NAME}(\\d{1,2})([/.-])(\\d{1,2})(?:\\2(\\d{4}|\\d{2}))?(?![\\d/])`, 'i'),
  dayMonth: new RegExp(`^${DAY_NAME}(\\d{1,2})(?:st|nd|rd|th)?[\\s.-]+${MONTH}(?:[\\s,.-]+(\\d{4}|\\d{2})(?![\\d:]))?`, 'i'),
  monthDay: new RegExp(`^${DAY_NAME}${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:[\\s,.]+(\\d{4})(?!\\d))?`, 'i')
}
export type DateOrder = 'day' | 'month'

function toIso(year: string | undefined, month: number, day: number, today: string): string | null {
  const make = (y: number) => {
    const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const time = Date.parse(`${iso}T00:00:00Z`)
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(iso) ? iso : null
  }
  if (year) return make(year.length === 2 ? 2000 + Number(year) : Number(year))
  // Without a year it is the latest one that isn't in the future. 29 February may need to go back 4 years.
  const now = Number(today.slice(0, 4))
  for (let y = now; y > now - 5; y--) {
    const iso = make(y)
    if (iso && iso <= today) return iso
  }
  return null
}

/** Reads a date at the start of a text. `rest` is what comes after it. */
export function readDate(text: string, order: DateOrder, today: string): { date: string | null; rest: string } | null {
  const t = text.trim()
  let m: RegExpExecArray | null
  const found = (date: string | null) => ({ date, rest: t.slice(m![0].length).replace(/^[\s,:–-]+/, '') })
  if ((m = PATTERNS.iso.exec(t))) return found(toIso(m[1], Number(m[2]), Number(m[3]), today))
  if ((m = PATTERNS.number.exec(t))) {
    const [a, b] = [Number(m[1]), Number(m[3])]
    // A number over 12 can only be the day.
    const dayFirst = a > 12 || (b <= 12 && order === 'day')
    return found(dayFirst ? toIso(m[4], b, a, today) : toIso(m[4], a, b, today))
  }
  if ((m = PATTERNS.dayMonth.exec(t))) return found(toIso(m[3], MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1]), today))
  if ((m = PATTERNS.monthDay.exec(t))) return found(toIso(m[3], MONTHS.indexOf(m[1]!.toLowerCase()) + 1, Number(m[2]), today))
  return null
}

/** True when some dates could be read either way, so the user has to say which. */
export const orderMatters = (texts: string[]) => texts.some((t) => {
  const m = PATTERNS.number.exec(t.trim())
  return m !== null && Number(m[1]) <= 12 && Number(m[3]) <= 12 && m[1] !== m[3]
})

/** One exercise on one day, before its name is matched. */
export type ImportLine = { date: string; name: string; raw: string } & ({ text: string } | { sets: SetLog[] })
export type Read = { lines: ImportLine[]; /** What couldn't be used, and why. */ problems: string[] }

/** Notes of many days. Every day starts with a line that has its date. */
export function readNotes(text: string, order: DateOrder, unit: Unit, exercises: Exercise[], aliases: Record<string, string>, today: string): Read {
  const days: { date: string; text: string[] }[] = []
  const problems: string[] = []
  let undated = false
  for (const line of text.split(/\r?\n/)) {
    const clean = line.replace(/^[\s#*•-]+/, '')
    const at = readDate(clean, order, today)
    // "10-8 reps" or "12.5 x 8" isn't a date: after one comes nothing, a word, or a time.
    if (at && !/^(x|\*|kg|lbs?|reps?|sets?|@|\d+\s*x)/i.test(at.rest)) {
      undated = !at.date || at.date > today
      if (undated) problems.push(`${line.trim()}: this date isn't possible, so its sets were left out.`)
      else days.push({ date: at.date!, text: [at.rest] })
    } else if (undated) continue
    else if (days.length) days.at(-1)!.text.push(line)
    else if (clean.trim()) {
      problems.push('The first lines have no date above them, so they were left out.')
      undated = true
    }
  }
  const lines = days.flatMap((d) =>
    parseNotes(d.text.join('\n'), exercises, aliases, unit).lines.map((l): ImportLine => ({ date: d.date, name: l.name, raw: l.raw, text: l.text }))
  )
  return { lines, problems }
}

export const FIELDS = ['date', 'exercise', 'weight', 'reps', 'sets', 'entry'] as const
export type Field = (typeof FIELDS)[number]
export type Columns = Record<Field, number | null>
const HEADERS: Record<Field, RegExp> = {
  date: /^(date|day|datum|fecha|start.?time|workout.?date|when)/i,
  exercise: /^(exercise|movement|lift|übung|ejercicio|exercice)(?!.*(notes?|order|type))/i,
  weight: /^(weight|load|kg|kgs|lbs?|gewicht|peso|poids)(?!.*unit)/i,
  reps: /^(reps?|repetitions|wiederholungen|répétitions|repeticiones)/i,
  sets: /^(sets|no\.? of sets|number of sets|sätze|series)$/i,
  entry: /^(sets? ?(x|and|&) ?reps|result|entry|log|performance)/i
}

/** A guess from the header row, which the user can correct. */
export function guessColumns(header: string[]): Columns {
  const used = new Set<number>()
  return Object.fromEntries(FIELDS.map((f) => {
    const i = header.findIndex((h, n) => !used.has(n) && HEADERS[f].test(h.trim()))
    if (i >= 0) used.add(i)
    return [f, i < 0 ? null : i]
  })) as Columns
}
export const guessUnit = (header: string, fallback: Unit): Unit => (/lbs?|pound/i.test(header) ? 'lb' : /kg|kilo/i.test(header) ? 'kg' : fallback)

const EXCEL_EPOCH = '1899-12-30'
const cellDate = (cell: string, order: DateOrder, today: string) => {
  const serial = /^\d{5}(\.\d+)?$/.test(cell.trim()) ? Math.floor(Number(cell)) : null
  return serial === null ? (readDate(cell, order, today)?.date ?? null) : addDays(EXCEL_EPOCH, serial)
}
const readWeight = (cell: string, unit: Unit): number | null => {
  const t = cell.trim().toLowerCase()
  if (!t || /^(bw|bodyweight|body weight|-|–)$/.test(t)) return 0
  const m = /^\+?(\d+(?:[.,]\d+)?)\s*(kgs?|lbs?)?$/.exec(t)
  return m ? toKg(Number(m[1]!.replace(',', '.')), m[2] ? (m[2][0] === 'l' ? 'lb' : 'kg') : unit) : null
}

/** Rows of a table (without the header). Empty dates and exercises mean "same as above", as people often type them. */
export function readTable(rows: string[][], header: string[], columns: Columns, order: DateOrder, unit: Unit, today: string): Read {
  const lines: ImportLine[] = []
  const problems: string[] = []
  const kind = header.findIndex((h) => /^(set.?type|set.?order)$/i.test(h.trim()))
  const get = (row: string[], f: Field) => (columns[f] === null ? '' : (row[columns[f]] ?? '').trim())
  let [date, name] = ['', '']
  let warmUps = 0
  rows.forEach((row, i) => {
    const at = `Row ${i + 2}`
    const dateCell = get(row, 'date')
    if (dateCell) {
      date = cellDate(dateCell, order, today) ?? ''
      name = ''
      if (!date || date > today) {
        problems.push(`${at}: "${dateCell}" isn't a possible date.`)
        date = ''
      }
    }
    name = get(row, 'exercise') || name
    if (!date || !name) return dateCell || !get(row, 'exercise') ? undefined : void problems.push(`${at}: no date.`)
    if (kind >= 0 && /^(w|warm.?up)$/i.test(row[kind] ?? '')) return void warmUps++
    const raw = row.filter((c) => c.trim()).join(' | ')
    const entry = get(row, 'entry')
    if (entry) return void lines.push({ date, name, raw, text: entry })
    const reps = get(row, 'reps').split(/[\s,;/+]+/).filter(Boolean).map(Number)
    // Exercise apps write rows for rest times and notes too.
    if (!reps.length || reps.every((r) => r === 0)) return
    const weightKg = readWeight(get(row, 'weight'), unit)
    const times = reps.length > 1 || !get(row, 'sets') ? 1 : Number(get(row, 'sets'))
    if (weightKg === null || weightKg > 600) return void problems.push(`${at}: "${get(row, 'weight')}" isn't a possible weight.`)
    if (reps.some((r) => !Number.isInteger(r) || r < 1 || r > 100)) return void problems.push(`${at}: "${get(row, 'reps')}" isn't a possible number of reps.`)
    if (!Number.isInteger(times) || times < 1 || times > 30) return void problems.push(`${at}: "${get(row, 'sets')}" isn't a possible number of sets.`)
    lines.push({ date, name, raw, sets: Array.from({ length: times }, () => reps.map((r) => ({ weightKg, reps: r }))).flat() })
  })
  if (warmUps) problems.push(`${warmUps} warm-up sets were left out.`)
  return { lines, problems }
}

/** Reads CSV with commas, semicolons or tabs, and quotes. */
export function readCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const first = clean.slice(0, clean.search(/\r?\n|$/)).replace(/"[^"]*"/g, '')
  const count = (c: string) => first.split(c).length
  const separator = [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a))
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i <= clean.length; i++) {
    const c = clean[i]
    if (quoted && c !== undefined) {
      if (c !== '"') cell += c
      else if (clean[i + 1] === '"') cell += clean[++i]
      else quoted = false
    } else if (c === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (c === separator) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === undefined) {
      row.push(cell.replace(/\r$/, ''))
      cell = ''
      if (row.some((x) => x.trim())) rows.push(row)
      row = []
    } else cell += c
  }
  return rows
}

/** Text files from Excel can be UTF-8, UTF-16 or the old Windows encoding. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes.includes(0)) throw new Error("This file isn't text. Use an Excel, CSV or text file.")
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export const LEAVE_OUT = 'skip'
/** Turns the lines into sessions. `choice` gives each name its exercise id, or LEAVE_OUT. */
export function buildSessions(lines: ImportLine[], choice: Record<string, string>, exercises: Exercise[], unit: Unit, logged: Set<string>): { sessions: Session[]; problems: string[]; /** Lines read with a guess, and how. */ check: string[]; already: number } {
  const days = new Map<string, Map<string, SetLog[]>>()
  const problems: string[] = []
  const check: string[] = []
  const skipped = new Set<string>()
  for (const l of lines) {
    const e = exercises.find((x) => x.id === choice[l.name])
    if (!e) continue
    // What is already in Gain was checked by the user, so it wins.
    if (logged.has(l.date)) {
      skipped.add(l.date)
      continue
    }
    const { sets, problem, unsure } = 'sets' in l ? { sets: l.sets, problem: null, unsure: false } : parseSets(l.text, unit, isBodyweight(e))
    if (problem) problems.push(`${l.date}, ${l.raw}: ${problem}`)
    else {
      if (unsure) check.push(`${l.date}, ${l.raw}: read as ${formatSets(sets, unit, isBodyweight(e))}`)
      const day = days.get(l.date) ?? new Map<string, SetLog[]>()
      day.set(e.id, [...(day.get(e.id) ?? []), ...sets])
      days.set(l.date, day)
    }
  }
  const sessions = [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]): Session => {
    const entries = [...day].map(([exerciseId, sets]): Entry => ({ exerciseId, effort: null, sets: sets.slice(0, 30) }))
    if (entries.length > 40 || [...day.values()].some((s) => s.length > 30)) problems.push(`${date}: more sets than one session can hold. The rest was left out.`)
    return { date, status: 'trained', blockId: null, day: null, light: false, entries: entries.slice(0, 40) }
  })
  return { sessions, problems, check, already: skipped.size }
}
