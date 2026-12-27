export type Unit = 'kg' | 'lb'
const KG_PER_LB = 0.45359237

/** Reads "72.5" or "72,5". Returns null for anything that isn't a plain number. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(',', '.')
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null
}

export const toKg = (value: number, unit: Unit) => (unit === 'lb' ? value * KG_PER_LB : value)

export const toDisplay = (kg: number, unit: Unit) =>
  Math.round((unit === 'lb' ? kg / KG_PER_LB : kg) * 100) / 100
