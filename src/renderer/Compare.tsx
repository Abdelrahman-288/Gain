import { niceDate } from '../core/dates'
import { mapClass, mapSummary, type MapClass } from '../core/noise'
import { areaOf, SITES, type Area, type Comparison, type Scan } from '../shared/scan'
import { nameOf } from './Measurements'

export type Mode = 'places' | 'change' | 'fade'
const MODES: [Mode, string][] = [['places', 'Measuring places'], ['change', 'What changed'], ['fade', 'Fade']]

const CLASSES: Record<MapClass, { name: string; colour: string }> = {
  grew: { name: 'Grew', colour: '#c4ee4b' },
  little: { name: 'Grew a little', colour: '#6f9c1f' },
  same: { name: 'No real change', colour: '#a6aa9d' },
  smaller: { name: 'Smaller', colour: '#4f9dff' },
  none: { name: 'Not tracked', colour: '#454b3e' }
}
const ORDER = ['grew', 'little', 'same', 'smaller', 'none'] as const

/** The 3D view wants light values, not the sRGB numbers of a hex colour. */
const light = (hex: string) => [1, 3, 5].map((i) => {
  const v = parseInt(hex.slice(i, i + 2), 16) / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
})

export function coloursOf({ distance, site }: Comparison, floor: Record<Area, number>): Float32Array {
  const rgb = Object.fromEntries(ORDER.map((c) => [c, light(CLASSES[c].colour)])) as Record<MapClass, number[]>
  const out = new Float32Array(distance.length * 3)
  site.forEach((s, i) => {
    const name = SITES[s]
    out.set(rgb[name ? mapClass(distance[i]!, floor[areaOf(name)]) : 'none'], i * 3)
  })
  return out
}

export const Legend = () => (
  <ul className="legend" aria-label="Colours">
    {ORDER.map((c) => <li key={c}><i style={{ background: CLASSES[c].colour }} />{CLASSES[c].name}</li>)}
  </ul>
)

/** For everyone who can't tell the colours apart, and for black and white prints. */
export function MapWords({ result, floor }: { result: Comparison; floor: Record<Area, number> }) {
  const shown = ORDER.filter((c) => c !== 'none')
  const percent = (n: number) => (n > 0 && n < 0.01 ? '<1%' : `${Math.round(n * 100)}%`)
  return (
    <table className="measures">
      <thead><tr><th scope="col">Part</th>{shown.map((c) => <th key={c} scope="col">{CLASSES[c].name}</th>)}</tr></thead>
      <tbody>{mapSummary(result, floor).map((p) => <tr key={p.site}><th scope="row">{nameOf(p.site)}</th>{shown.map((c) => <td key={c} className="num">{percent(p[c])}</td>)}</tr>)}</tbody>
    </table>
  )
}

type Props = {
  mode: Mode; onMode: (m: Mode) => void; result: Comparison | null; floor: Record<Area, number>
  earlier: { scan: Scan; name: string }[]; against: Scan; onAgainst: (id: string) => void
  amount: number; onAmount: (n: number) => void; date: string
}
/** Everything above the 3D view that compares with an earlier scan. */
export function Changes({ mode, onMode, result, floor, earlier, against, onAgainst, amount, onAmount, date }: Props) {
  return (
    <div className="compare">
      <label>
        Compare with
        <select value={against.id} onChange={(e) => onAgainst(e.target.value)}>
          {earlier.map(({ scan, name }) => <option key={scan.id} value={scan.id}>{name}</option>)}
        </select>
      </label>
      <div className="buttons modes" role="group" aria-label="Show on the body">
        {MODES.map(([m, name]) => <button key={m} type="button" className="toggle" aria-pressed={mode === m} onClick={() => onMode(m)}>{name}</button>)}
      </div>
      {mode === 'change' && result && (
        <>
          <Legend />
          <p className="hint">Go by the measurements below. The map needs a larger change before it shows a colour, so it can be grey where a measurement did grow.</p>
          <details>
            <summary>The map in words</summary>
            <MapWords result={result} floor={floor} />
          </details>
        </>
      )}
      {mode === 'fade' && result && (
        <label>
          Fade between the two scans
          <input type="range" min={0} max={1} step={0.05} value={amount} aria-valuetext={`${Math.round(amount * 100)}% ${niceDate(date)}`} onChange={(e) => onAmount(Number(e.target.value))} />
          <span className="ends"><span>{niceDate(against.date)}</span><span>{niceDate(date)}</span></span>
        </label>
      )}
    </div>
  )
}
