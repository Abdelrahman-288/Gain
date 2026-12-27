import { useState } from 'react'
import { addDays, daysBetween, niceDate } from '../core/dates'
import { weighIns, weightTrend } from '../core/nutrition'
import type { Day } from '../shared/food'
import { toDisplay, type Unit } from '../shared/units'

const [W, H, LEFT, RIGHT, TOP, BOTTOM] = [720, 220, 44, 96, 12, 26]
const DAYS_SHOWN = 56

/** Weigh-ins of the last 8 weeks as dots, with the 4-week trend as a line. */
export function WeightChart({ days, today, unit }: { days: Day[]; today: string; unit: Unit }) {
  const from = addDays(today, 1 - DAYS_SHOWN)
  const points = weighIns(days, from, today).map((d) => ({ date: d.date, value: toDisplay(d.weightKg, unit) }))
  const [near, setNear] = useState<(typeof points)[number] | null>(null)
  if (points.length < 2) return <p className="hint">Your weight chart starts after two weigh-ins.</p>

  const values = points.map((p) => p.value)
  const step = Math.max(...values) - Math.min(...values) > 6 ? 2 : 1
  const low = Math.floor(Math.min(...values) / step) * step
  const high = Math.max(low + step, Math.ceil(Math.max(...values) / step) * step)
  const x = (date: string) => LEFT + (daysBetween(from, date) / (DAYS_SHOWN - 1)) * (W - LEFT - RIGHT)
  const y = (value: number) => TOP + ((high - value) / (high - low)) * (H - TOP - BOTTOM)
  const trend = weightTrend(days, today)
  const line = trend && ([addDays(today, -27), today] as const).map((d) => ({ x: x(d), y: y(toDisplay(trend.line(d), unit)) }))
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step)
  return (
    <figure className="chart">
      <div className="plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Weight over the last 8 weeks, from ${values[0]} to ${values.at(-1)} ${unit}.${trend ? ` Trend: ${toDisplay(trend.kgPerWeek, unit)} ${unit} a week.` : ''}`}
          onPointerLeave={() => setNear(null)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const at = ((e.clientX - box.left) / box.width) * W
            setNear(points.reduce((a, b) => (Math.abs(x(b.date) - at) < Math.abs(x(a.date) - at) ? b : a)))
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={LEFT} x2={W - RIGHT} y1={y(t)} y2={y(t)} />
              <text x={LEFT - 8} y={y(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          {[0, 14, 28, 42, 55].map((n) => (
            <text key={n} x={x(addDays(from, n))} y={H - 6} textAnchor="middle">{niceDate(addDays(from, n)).slice(4).trim()}</text>
          ))}
          {points.map((p) => <circle key={p.date} className="dot" cx={x(p.date)} cy={y(p.value)} r={4} />)}
          {line && (
            <>
              <line className="trend" x1={line[0]!.x} y1={line[0]!.y} x2={line[1]!.x} y2={line[1]!.y} />
              <text className="label" x={line[1]!.x + 8} y={line[1]!.y + 4}>4-week trend</text>
            </>
          )}
          {near && (
            <>
              <line className="cross" x1={x(near.date)} x2={x(near.date)} y1={TOP} y2={H - BOTTOM} />
              <circle className="near" cx={x(near.date)} cy={y(near.value)} r={5} />
            </>
          )}
        </svg>
        {near && (
          <div className="tip" style={{ left: `${(x(near.date) / W) * 100}%` }}>
            <strong>{near.value} {unit}</strong> {niceDate(near.date)}
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th scope="col">Date</th><th scope="col">Weight ({unit})</th></tr></thead>
          <tbody>{points.toReversed().map((p) => <tr key={p.date}><th scope="row">{niceDate(p.date)}</th><td>{p.value}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}
