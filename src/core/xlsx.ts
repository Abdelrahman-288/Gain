import { openZip } from './unzip'

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? all)))
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
/** The text of a cell, which can be split into several styled pieces. Reading aids for Japanese are left out. */
const textOf = (xml: string) => [...xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unescape(m[1]!)).join('')
const columnOf = (ref: string) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

export type Sheet = { name: string; rows: string[][] }

/** All sheets as text. Dates stay Excel's day numbers, because only the user's choice of column says which numbers are dates. */
export async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<Sheet[]> {
  const zip = openZip(bytes)
  const text = async (name: string) => {
    const data = await zip.read(name)
    return data && new TextDecoder().decode(data)
  }
  const book = await text('xl/workbook.xml')
  if (!book) throw new Error("This doesn't look like an Excel file. Save it as .xlsx or .csv and try again.")
  const old1904 = /<(?:\w+:)?workbookPr[^>]*date1904="(1|true)"/.test(book)
  if (old1904) throw new Error('This Excel file uses an old Mac date system. Save it as .csv and try again.')
  const links = new Map([...((await text('xl/_rels/workbook.xml.rels')) ?? '').matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]))
  const shared = [...((await text('xl/sharedStrings.xml')) ?? '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textOf(m[1]!))
  const sheets: Sheet[] = []
  for (const [tag] of book.matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    const target = links.get(attr(tag, 'r:id'))
    const xml = target && (await text(target.startsWith('/') ? target.slice(1) : `xl/${target}`))
    if (!xml) continue
    const rows: string[][] = []
    for (const [, body] of xml.matchAll(/<(?:\w+:)?row(?:\s[^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const row: string[] = []
      for (const [, open, inner] of body!.matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const at = attr(open ?? '', 'r')
        const value = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner ?? '')?.[1]
        const type = attr(open ?? '', 't')
        const column = at ? columnOf(at) : row.length
        if (column > 500) continue
        while (row.length < column) row.push('')
        row[column] = type === 's' ? (shared[Number(value)] ?? '') : type === 'inlineStr' ? textOf(inner ?? '') : unescape(value ?? '')
      }
      if (row.some((c) => c.trim())) rows.push(row)
    }
    if (rows.length) sheets.push({ name: unescape(attr(tag, 'name') ?? 'Sheet'), rows })
  }
  if (!sheets.length) throw new Error('This Excel file is empty.')
  return sheets
}
