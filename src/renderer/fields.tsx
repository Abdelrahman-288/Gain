import { useId, useState, type ReactNode } from 'react'
import { parseNumber, toDisplay, toKg, type Unit } from '../shared/units'

type Base = { label: string; hint?: string; error?: string }

function Shell({ id, label, hint, error, children }: Base & { id: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      {children}
      {error && <p className="error" id={`${id}-error`}>{error}</p>}
    </div>
  )
}

const aria = (id: string, { hint, error }: Base) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
})

/** With `weightUnit`, the value is kept in kg and shown in that unit. */
export function NumberField(p: Base & { value: number | null; onChange: (v: number | null) => void; suffix?: string; weightUnit?: Unit }) {
  const id = useId()
  const [text, setText] = useState(p.value === null ? '' : String(p.weightUnit ? toDisplay(p.value, p.weightUnit) : p.value))
  const suffix = p.weightUnit ?? p.suffix
  return (
    <Shell id={id} {...p}>
      <div className="with-suffix">
        <input
          {...aria(id, p)}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            const n = parseNumber(e.target.value)
            p.onChange(n !== null && p.weightUnit ? toKg(n, p.weightUnit) : n)
          }}
        />
        {suffix && <span>{suffix}</span>}
      </div>
    </Shell>
  )
}

export function TextField(p: Base & { value: string | null; onChange: (v: string) => void; type?: 'text' | 'date'; rows?: number; placeholder?: string }) {
  const id = useId()
  const shared = { ...aria(id, p), value: p.value ?? '', placeholder: p.placeholder }
  return (
    <Shell id={id} {...p}>
      {p.rows ? (
        <textarea {...shared} rows={p.rows} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input {...shared} type={p.type ?? 'text'} onChange={(e) => p.onChange(e.target.value)} />
      )}
    </Shell>
  )
}

export function SelectField(p: Base & { value: string | null; onChange: (v: string) => void; options: readonly (readonly [string, string])[] }) {
  const id = useId()
  return (
    <Shell id={id} {...p}>
      <select {...aria(id, p)} value={p.value ?? ''} onChange={(e) => p.onChange(e.target.value)}>
        <option value="" disabled>
          Choose…
        </option>
        {p.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </Shell>
  )
}

type Option<T> = { value: T; label: string; detail?: string }

function Group(p: Base & { children: ReactNode }) {
  const id = useId()
  return (
    <fieldset className="field" aria-describedby={aria(id, p)['aria-describedby']}>
      <legend>{p.label}</legend>
      {p.hint && <p className="hint" id={`${id}-hint`}>{p.hint}</p>}
      <div className="options">{p.children}</div>
      {p.error && <p className="error" id={`${id}-error`}>{p.error}</p>}
    </fieldset>
  )
}

function OptionBox(p: { type: 'radio' | 'checkbox'; name: string; checked: boolean; onChange: () => void; label: string; detail?: string; invalid: boolean }) {
  return (
    <label className="option">
      <input type={p.type} name={p.name} checked={p.checked} onChange={p.onChange} aria-invalid={p.invalid || undefined} />
      <span>
        {p.label}
        {p.detail && <small>{p.detail}</small>}
      </span>
    </label>
  )
}

export function RadioField<T extends string>(p: Base & { value: T | null; onChange: (v: T) => void; options: readonly Option<T>[] }) {
  const name = useId()
  return (
    <Group {...p}>
      {p.options.map((o) => (
        <OptionBox key={o.value} type="radio" name={name} checked={p.value === o.value} onChange={() => p.onChange(o.value)} label={o.label} detail={o.detail} invalid={!!p.error} />
      ))}
    </Group>
  )
}

export function CheckField<T extends string>(p: Base & { value: readonly T[] | null; onChange: (v: T[]) => void; options: readonly T[] }) {
  const name = useId()
  const chosen = p.value ?? []
  return (
    <Group {...p}>
      {p.options.map((o) => (
        <OptionBox
          key={o}
          type="checkbox"
          name={name}
          checked={chosen.includes(o)}
          // Filtering the full list keeps the order fixed (Monday before Tuesday).
          onChange={() => p.onChange(p.options.filter((x) => (x === o ? !chosen.includes(o) : chosen.includes(x))))}
          label={o}
          invalid={!!p.error}
        />
      ))}
    </Group>
  )
}
