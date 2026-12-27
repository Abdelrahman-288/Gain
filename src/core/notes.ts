import type { SetLog } from '../shared/training'
import { toDisplay, toKg, type Unit } from '../shared/units'
import { isBodyweight, type Exercise } from './exercises'

export type ParsedSets = {
  sets: SetLog[]
  /** Why it can't be used, or null. */
  problem: string | null
  /** Usable, but a guess or something was ignored: ask the user to look. */
  unsure: boolean
}
type Token = { t: 'num'; n: number; plus: boolean; unit?: Unit } | { t: 'x' | '@' | 'bw' }

const NUMBER = /^\+?\d+(\.\d+)?/

function tokenize(text: string): { tokens: Token[]; unknown: boolean } {
  let rest = text
    .toLowerCase()
    .replace(/[×*]/g, 'x')
    // "62,5" is a decimal, but "60x8,75x6" and "8,8,7" are lists.
    .replace(/(?<!x\s*)(?<![\d,.])(\d{1,3}),(5|25|75)(?=\s*(?:kgs?|lbs?|x|@|\s|$))/g, '$1.$2')
    .replace(/\brpe\s*\d+(\.\d)?/g, ' ')
    .replace(/\b(sets?|reps?|of|each|per|side|hand|for|at)\b/g, (w) => (w === 'at' ? '@' : w.startsWith('set') ? 'x' : ' '))
    .replace(/x\s*x/g, 'x')
  const tokens: Token[] = []
  let unknown = false
  while ((rest = rest.replace(/^[\s,;/()\-:.=]+/, ''))) {
    let m: RegExpExecArray | null
    if ((m = NUMBER.exec(rest))) tokens.push({ t: 'num', n: Number(m[0]), plus: m[0].startsWith('+') })
    else if ((m = /^(kgs?|lbs?|pounds?|kilos?)(?![a-wyz])/.exec(rest))) {
      const last = tokens.at(-1)
      if (last?.t === 'num') last.unit = /^[lp]/.test(m[0]) ? 'lb' : 'kg'
    } else if ((m = /^x(?![a-z])/.exec(rest))) tokens.push({ t: 'x' })
    else if ((m = /^@/.exec(rest))) tokens.push({ t: '@' })
    else if ((m = /^(bw|bodyweight|body weight)\b/.exec(rest))) tokens.push({ t: 'bw' })
    else {
      unknown = true
      m = /^([a-z']+|.)/s.exec(rest)!
    }
    rest = rest.slice(m[0].length)
  }
  return { tokens, unknown }
}

/** Reads "62.5x8 8 7", "80x8, 85x6", "3x10@50", "60kg 8 8 7" or "bw 10 8". Weights come back in kg. */
export function parseSets(text: string, unit: Unit, bodyweight = false): ParsedSets {
  const { tokens, unknown } = tokenize(text)
  const sets: SetLog[] = []
  let unsure = unknown
  const fail = (problem: string): ParsedSets => ({ sets: [], problem, unsure: true })
  const num = (i: number) => {
    const tok = tokens[i]
    return tok?.t === 'num' ? tok : null
  }
  const is = (i: number, t: Token['t']) => tokens[i]?.t === t
  const add = (weight: { n: number; unit?: Unit }, reps: number, times = 1) => {
    for (let k = 0; k < Math.min(times, 30); k++) sets.push({ weightKg: toKg(weight.n, weight.unit ?? unit), reps })
  }
  const BODY = { n: 0 }

  let i = 0
  /** Reads the plain numbers after a weight as reps. Stops before the next weight. */
  const moreReps = (weight: { n: number; unit?: Unit }) => {
    for (let next = num(i); next && !next.unit && !next.plus && !is(i + 1, 'x') && !is(i + 1, '@'); next = num(i)) {
      add(weight, next.n)
      i++
    }
  }

  if (!tokens.length) return fail('Enter sets like 62.5x8 8 7.')
  while (i < tokens.length) {
    const a = num(i)
    if (is(i, 'bw')) {
      i++
      const extra = num(i)
      const weight = extra?.plus ? extra : BODY
      if (extra?.plus) i++
      if (is(i, 'x')) i++
      const before = sets.length
      moreReps(weight)
      if (sets.length === before) return fail('Reps are missing after "bw".')
    } else if (a && is(i + 1, 'x')) {
      const b = num(i + 2)
      if (!b) return fail('Something is missing after "x".')
      const c = is(i + 3, 'x') ? num(i + 4) : null
      const plain = !a.unit && !a.plus && Number.isInteger(a.n)
      if (c) {
        // 3x10x50 or 50x10x3
        if (plain && a.n <= 10 && (c.unit || c.n > a.n)) add(c, b.n, a.n)
        else add(a, b.n, c.n)
        unsure ||= !a.unit && !c.unit && a.n <= 10 && c.n <= 10
        i += 5
      } else if (is(i + 3, '@') && num(i + 4)) {
        add(num(i + 4)!, b.n, a.n)
        i += 5
      } else {
        const after = num(i + 3)
        const single = !num(i + 4) || is(i + 5, 'x')
        if (plain && a.n <= 10 && after && !is(i + 4, 'x') && (after.unit || after.plus || (single && (a.n <= 5 || after.n >= b.n * 1.5)))) {
          // "3x10 50" is 3 sets of 10 at 50.
          add(after, b.n, a.n)
          unsure ||= !after.unit
          i += 4
        } else if (plain && a.n <= 5 && !after) {
          if (!bodyweight) return fail(`The weight is missing. Write it like ${a.n}x${b.n}@50.`)
          add(BODY, b.n, a.n)
          i += 3
        } else {
          i += 3
          add(a, b.n)
          unsure ||= plain && a.n <= 10 && !!after
          moreReps(a)
        }
      }
    } else if (a && bodyweight && !a.unit && !a.plus) {
      moreReps(BODY)
      if (num(i)) return fail("That doesn't look right. Try bw 10 8 6, or 10x8 for 10 added.")
    } else if (a && num(i + 1)) {
      // "60 8 8 7": weight first, then reps.
      i++
      const before = sets.length
      moreReps(a)
      if (sets.length === before) return fail('Reps are missing. Write sets like 62.5x8 8 7.')
      unsure ||= !a.unit
    } else return fail(a ? 'Reps are missing. Write sets like 62.5x8 8 7.' : "That doesn't look right. Write sets like 62.5x8 8 7.")
  }
  if (sets.length > 30) return fail('That is more than 30 sets. Check the numbers.')
  for (const s of sets) {
    if (!Number.isInteger(s.reps) || s.reps < 1 || s.reps > 100) return fail(`${s.reps} reps doesn't look right.`)
    if (s.weightKg > 600) return fail(`${toDisplay(s.weightKg, unit)} ${unit} doesn't look right.`)
  }
  return { sets, problem: null, unsure }
}

/** The reverse of parseSets: "62.5x8 8 7, 65x6". */
export function formatSets(sets: SetLog[], unit: Unit, bodyweight = false): string {
  const parts: string[] = []
  let last: number | null = null
  for (const s of sets) {
    const w = toDisplay(s.weightKg, unit)
    if (w === last) parts[parts.length - 1] += ` ${s.reps}`
    // Without its unit, "5x8" would read as 5 sets of 8.
    else parts.push(w === 0 && bodyweight ? `bw ${s.reps}` : `${w}${w <= 10 ? unit : ''}x${s.reps}`)
    last = w
  }
  return parts.join(', ')
}

const SHORT: Record<string, string> = {
  db: 'dumbbell', dbs: 'dumbbell', dumbell: 'dumbbell', bb: 'barbell', kb: 'kettlebell', inc: 'incline', incl: 'incline', ext: 'extension',
  tri: 'triceps', tris: 'triceps', tricep: 'triceps', bi: 'biceps', bis: 'biceps', bicep: 'biceps', ham: 'hamstring', lat: 'lat', mach: 'machine'
}
export const normalizeName = (name: string) =>
  name.toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => SHORT[w] ?? (w.length > 3 && /[^s]s$/.test(w) && w !== 'triceps' && w !== 'biceps' ? w.slice(0, -1) : w)).join(' ')

/** 1 = same word, 0 = nothing alike (edit distance). */
function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return 1 - row[b.length]! / Math.max(a.length, b.length)
}

function nameSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const [x, y] = [a.split(' '), b.split(' ')]
  const cover = (from: string[], to: string[]) => {
    let sum = 0
    for (const w of from) {
      const best = Math.max(...to.map((v) => wordSimilarity(w, v)))
      sum += best >= 0.6 ? best : 0
    }
    return sum / from.length
  }
  return Math.max(0.65 * cover(x, y) + 0.35 * cover(y, x), 0.95 * wordSimilarity(a.replaceAll(' ', ''), b.replaceAll(' ', '')))
}

export type Match = { id: string; sure: boolean }

/** `likely` holds today's planned exercises, which win when names are close. */
export function matchExercise(name: string, exercises: Exercise[], aliases: Record<string, string> = {}, likely: string[] = []): Match | null {
  const wanted = normalizeName(name)
  if (!wanted) return null
  const learned = aliases[wanted]
  if (learned && exercises.some((e) => e.id === learned)) return { id: learned, sure: true }
  const scored = exercises
    .map((e) => {
      const score = Math.max(...[e.name, ...e.aliases].map((n) => nameSimilarity(wanted, normalizeName(n))))
      return { id: e.id, score, rank: score + (score < 1 && likely.includes(e.id) ? 0.12 : 0) }
    })
    .sort((a, b) => b.rank - a.rank)
  const [best, second] = scored
  if (!best || best.score < 0.6) return null
  return { id: best.id, sure: best.score === 1 || (best.rank >= 0.85 && best.rank - (second?.rank ?? 0) >= 0.08) }
}

export type NoteLine = { raw: string; name: string; /** The part with the numbers. */ text: string; match: Match | null; parsed: ParsedSets }

const DATE_LINE = /^\W*((mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?\s*$|\d{4}-\d{2}-\d{2}|\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i
/** Where the exercise name ends and the numbers begin. */
const SETS_START = /(^|[\s:(\-–])(?=(\+?\d|bw\b|bodyweight\b))/i

export function parseNotes(text: string, exercises: Exercise[], aliases: Record<string, string>, unit: Unit, likely: string[] = []): { lines: NoteLine[]; skipped: string[] } {
  const found: { raw: string; name: string; sets: string }[] = []
  const skipped: string[] = []
  let heading: { name: string; used: boolean } | null = null
  const dropHeading = () => {
    if (heading && !heading.used) skipped.push(heading.name)
    heading = null
  }
  for (const full of text.split(/\r?\n/)) {
    const raw = full.trim()
    if (!raw) continue
    const line = raw.replace(/^(\d{1,2}[.)]\s+(?=\D)|[-•*]\s*(?=\D))/, '')
    const at = SETS_START.exec(line)
    if (DATE_LINE.test(line) && !/\dx\d/i.test(line)) {
      dropHeading()
      skipped.push(raw)
    } else if (!at) {
      dropHeading()
      heading = { name: line.replace(/[:\-–\s]+$/, ''), used: false }
    } else {
      const cut = at.index + at[1]!.length
      const name = line.slice(0, cut).replace(/[:\-–(\s]+$/, '')
      const sets = line.slice(cut)
      const open = heading as { name: string; used: boolean } | null
      if (/[a-z]/i.test(name)) {
        dropHeading()
        found.push({ raw, name, sets })
      } else if (open?.used) {
        const last = found.at(-1)!
        last.sets += `, ${sets}`
        last.raw += `\n${raw}`
      } else if (open) {
        open.used = true
        found.push({ raw: `${open.name}\n${raw}`, name: open.name, sets })
      } else skipped.push(raw)
    }
  }
  dropHeading()
  const lines = found.map(({ raw, name, sets }): NoteLine => {
    const match = matchExercise(name, exercises, aliases, likely)
    const exercise = exercises.find((e) => e.id === match?.id)
    return { raw, name, text: sets, match, parsed: parseSets(sets, unit, exercise ? isBodyweight(exercise) : false) }
  })
  return { lines, skipped }
}
