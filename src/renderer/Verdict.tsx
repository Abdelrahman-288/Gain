import type { Checkin } from '../shared/progress'

const STATUS = [['ok', '✓ On track'], ['watch', '• Watch'], ['off', '▲ Off'], ['off', '▲ Badly off']] as const

export const SURE = { Sure: 'Sure: based on enough of your data.', 'Fairly sure': 'Fairly sure: some data is still missing.', 'Early guess': 'Early guess: more data will make this better.' }

/** The six things growth needs. */
export function Tiles({ links }: { links: Checkin['links'] }) {
  return (
    <ul className="tiles">
      {links.map((l) => {
        const [kind, label] = l.severity === null ? (['none', 'Not enough data'] as const) : STATUS[l.severity]!
        return (
          <li key={l.id} className={kind}>
            <span className="name">{l.name}</span>
            <span className="value">{l.value}</span>
            <span className="status">{label}</span>
            <small>{l.detail}</small>
          </li>
        )
      })}
    </ul>
  )
}
