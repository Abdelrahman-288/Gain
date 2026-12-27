import type { BodyArea, Pain } from '../shared/training'

/** Seen from behind, so left is on the left. Positions are percentages of the drawing. */
const SPOTS: [BodyArea, Pain['side'], x: number, y: number][] = [
  ['Neck', 'Both', 50, 16],
  ['Shoulder', 'Left', 27, 23], ['Shoulder', 'Right', 73, 23],
  ['Upper back', 'Both', 50, 28],
  ['Elbow', 'Left', 18, 38], ['Elbow', 'Right', 82, 38],
  ['Lower back', 'Both', 50, 41],
  ['Wrist', 'Left', 11, 51], ['Wrist', 'Right', 89, 51],
  ['Hip', 'Left', 34, 51], ['Hip', 'Right', 66, 51],
  ['Knee', 'Left', 36, 73], ['Knee', 'Right', 64, 73],
  ['Ankle', 'Left', 37, 93], ['Ankle', 'Right', 63, 93]
]
const nameOf = (area: BodyArea, side: Pain['side']) => (side === 'Both' ? area : `${side} ${area.toLowerCase()}`)

export function BodyMap(p: { date: string; pains: Pain[]; onChange: (pains: Pain[]) => void; exercises: [id: string, name: string][] }) {
  const has = (area: BodyArea, side: Pain['side']) => p.pains.some((x) => x.area === area && x.side === side)
  const toggle = (area: BodyArea, side: Pain['side']) =>
    p.onChange(has(area, side) ? p.pains.filter((x) => x.area !== area || x.side !== side) : [...p.pains, { date: p.date, area, side, severity: 3, exerciseId: null }])
  const change = (i: number, part: Partial<Pain>) => p.onChange(p.pains.map((x, j) => (j === i ? { ...x, ...part } : x)))
  return (
    <div className="bodymap">
      <div>
        <div className="figure" role="group" aria-label="Where does it hurt? Body seen from behind">
          <svg viewBox="0 0 200 400" aria-hidden="true">
            <circle cx="100" cy="32" r="22" />
            <path d="M88 50h24v18l36 12q10 4 11 16l8 52 12 54q1 8-7 8-5 0-7-7l-14-52-11-42-4 50q8 24 6 52l-6 74 2 72q8 6 10 12h-34l-3-14-7-70-4-68h-4l-4 68-7 70-3 14H52q2-6 10-12l2-72-6-74q-2-28 6-52l-4-50-11 42-14 52q-2 7-7 7-8 0-7-8l12-54 8-52q1-12 11-16l36-12z" />
          </svg>
          {SPOTS.map(([area, side, x, y]) => (
            <button key={area + side} type="button" className="spot" style={{ left: `${x}%`, top: `${y}%` }} aria-pressed={has(area, side)} aria-label={nameOf(area, side)} title={nameOf(area, side)} onClick={() => toggle(area, side)} />
          ))}
        </div>
        <p className="hint">Seen from behind: your left is on the left.</p>
        <button type="button" className="toggle" aria-pressed={has('Other', 'Both')} onClick={() => toggle('Other', 'Both')}>
          Somewhere else
        </button>
      </div>
      <div className="pains">
        {!p.pains.length && <p className="hint">Click where it hurts. Skip this if nothing does.</p>}
        {p.pains.map((pain, i) => {
          const name = nameOf(pain.area, pain.side)
          return (
            <fieldset key={name}>
              <legend>{name}</legend>
              <label>
                How bad? <strong>{pain.severity} out of 10</strong>
                <input type="range" min={1} max={10} value={pain.severity} onChange={(e) => change(i, { severity: Number(e.target.value) })} />
              </label>
              <label>
                During
                <select value={pain.exerciseId ?? ''} onChange={(e) => change(i, { exerciseId: e.target.value || null })}>
                  <option value="">Not sure, or no exercise</option>
                  {p.exercises.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="quiet" onClick={() => toggle(pain.area, pain.side)}>
                Remove {name.toLowerCase()}
              </button>
              {pain.severity >= 7 && <p className="warning">That is a lot. Stop training it, and see a doctor or physiotherapist.</p>}
            </fieldset>
          )
        })}
      </div>
    </div>
  )
}
