/** Dates are local "YYYY-MM-DD" strings. Weekday 0 = Monday. */
const pad = (n: number) => String(n).padStart(2, '0')
export const toDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)
export const addDays = (date: string, days: number) => new Date(utc(date) + days * 86_400_000).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000)
export const weekday = (date: string) => (new Date(utc(date)).getUTCDay() + 6) % 7
export const mondayOf = (date: string) => addDays(date, -weekday(date))
export const niceDate = (date: string) =>
  new Date(utc(date)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** "2026-12" */
export const monthOf = (date: string) => date.slice(0, 7)
/** "December 2026" */
export const monthName = (month: string) => new Date(utc(`${month}-01`)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
