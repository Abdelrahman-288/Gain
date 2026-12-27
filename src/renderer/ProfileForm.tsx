import { useRef, useState } from 'react'
import type { AppState } from '../shared/api'
import { BODY_AREAS, DAYS, emptyDraft, EQUIPMENT, MUSCLES, PACE, STEP_KEYS, stepErrors, type Draft, type DraftData, type Profile, type StepKey } from '../shared/profile'
import { toDisplay, type Unit } from '../shared/units'
import { CheckField, NumberField, RadioField, SelectField, TextField } from './fields'

const TITLES: Record<StepKey, [short: string, title: string, intro: string]> = {
  about: ['About me', 'About you', 'Used to work out your calories and to check the size of your body scans.'],
  goal: ['Goal', 'Your goal: get bigger', 'Slower gain means less fat with it. Faster gain leaves less room to miss meals.'],
  history: ['Training', 'Your training so far', 'Your plan starts from what you do now, then builds up.'],
  gym: ['Gym & schedule', 'Your gym and your week', 'So every weight and exercise in your plan is one you can actually do.'],
  injuries: ['Injuries', 'Injuries and pain', 'Leave this empty if nothing hurts. For pain that lasts, see a doctor or physiotherapist.'],
  food: ['Food', 'Food and budget', 'Meal ideas will use foods you like and stay inside your budget.']
}

const currencyNames = new Intl.DisplayNames('en', { type: 'currency' })
const CURRENCIES = Intl.supportedValuesOf('currency').map((c) => [c, `${c} – ${currencyNames.of(c)}`] as const)

type StepProps<K extends StepKey> = {
  data: DraftData[K]
  set: (change: Partial<DraftData[K]>) => void
  errors: Record<string, string>
  unit: Unit
}

function About({ data, set, errors, unit }: StepProps<'about'>) {
  return (
    <>
      <TextField label="Date of birth" type="date" value={data.birthDate} onChange={(v) => set({ birthDate: v || null })} error={errors.birthDate} />
      <RadioField
        label="Sex"
        hint="Only used in the calorie formula."
        value={data.sex}
        onChange={(sex) => set({ sex })}
        options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]}
        error={errors.sex}
      />
      <NumberField label="Height" hint="Measure without shoes. Your scans are checked against this." suffix="cm" value={data.heightCm} onChange={(heightCm) => set({ heightCm })} error={errors.heightCm} />
      <NumberField label="Weight now" weightUnit={unit} value={data.weightKg} onChange={(weightKg) => set({ weightKg })} error={errors.weightKg} />
    </>
  )
}

function Goal({ data, set, errors, unit, weightKg }: StepProps<'goal'> & { weightKg: number | null }) {
  const perMonth = (pace: keyof typeof PACE) =>
    weightKg ? `about ${toDisplay((weightKg * PACE[pace] * 4.35) / 100, unit).toFixed(1)} ${unit} a month` : `${PACE[pace]}% of your weight a week`
  return (
    <>
      <RadioField
        label="How fast do you want to gain weight?"
        value={data.pace}
        onChange={(pace) => set({ pace })}
        options={[
          { value: 'slow', label: 'Slow and lean', detail: perMonth('slow') },
          { value: 'middle', label: 'Balanced (suggested)', detail: perMonth('middle') },
          { value: 'fast', label: 'Faster', detail: perMonth('fast') }
        ]}
        error={errors.pace}
      />
      <TextField label="What would success look like? (optional)" rows={3} placeholder="For example: fill out my T-shirts by summer" value={data.success} onChange={(success) => set({ success })} error={errors.success} />
    </>
  )
}

function History({ data, set, errors, unit }: StepProps<'history'>) {
  const lifts = data.lifts ?? []
  const change = (i: number, part: object) => set({ lifts: lifts.map((l, j) => (j === i ? { ...l, ...part } : l)) })
  return (
    <>
      <NumberField label="Years of training" hint="Roughly. 0.5 is fine." suffix="years" value={data.years} onChange={(years) => set({ years })} error={errors.years} />
      <fieldset className="field">
        <legend>Current best lifts</legend>
        <p className="hint">Your best recent set, for example Bench press, 60, 8 reps. Add as many as you like.</p>
        {lifts.map((lift, i) => (
          <div className="row" key={`${lifts.length}-${i}`}>
            <TextField label="Lift" value={lift.name} onChange={(name) => change(i, { name })} error={errors[`lifts.${i}.name`]} />
            <NumberField label="Weight" weightUnit={unit} value={lift.weightKg} onChange={(weightKg) => change(i, { weightKg })} error={errors[`lifts.${i}.weightKg`]} />
            <NumberField label="Reps" value={lift.reps} onChange={(reps) => change(i, { reps })} error={errors[`lifts.${i}.reps`]} />
            <button type="button" className="quiet" aria-label={`Remove ${lift.name || 'this lift'}`} onClick={() => set({ lifts: lifts.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        {/* null stands for "not typed yet"; the check before saving turns it into an error message. */}
        <button type="button" onClick={() => set({ lifts: [...lifts, { name: '', weightKg: null, reps: null } as unknown as Profile['history']['lifts'][number]] })}>
          Add a lift
        </button>
      </fieldset>
      <TextField label="Your current routine, in your own words" rows={5} placeholder={'Mon: chest and triceps, about 15 sets\nTue: back and biceps…'} value={data.routine} onChange={(routine) => set({ routine })} error={errors.routine} />
      <CheckField label="Muscles you most want to grow" hint="Up to 3. They get priority when time is short." options={MUSCLES} value={data.priorities} onChange={(priorities) => set({ priorities })} error={errors.priorities} />
    </>
  )
}

function Gym({ data, set, errors, unit }: StepProps<'gym'>) {
  return (
    <>
      <CheckField label="What does your gym have?" options={EQUIPMENT} value={data.equipment} onChange={(equipment) => set({ equipment })} error={errors.equipment} />
      <div className="pair">
        <NumberField label="Smallest plate" hint="A 1.25 kg plate on each side adds 2.5 kg." weightUnit={unit} value={data.smallestPlateKg} onChange={(smallestPlateKg) => set({ smallestPlateKg })} error={errors.smallestPlateKg} />
        <NumberField label="Step between dumbbells" hint="For example 2 if they go 10, 12, 14." weightUnit={unit} value={data.dumbbellStepKg} onChange={(dumbbellStepKg) => set({ dumbbellStepKg })} error={errors.dumbbellStepKg} />
      </div>
      <CheckField label="Which days can you train?" options={DAYS} value={data.days} onChange={(days) => set({ days })} error={errors.days} />
      <NumberField label="Time per session" suffix="minutes" value={data.minutes} onChange={(minutes) => set({ minutes })} error={errors.minutes} />
    </>
  )
}

function Injuries({ data, set, errors }: StepProps<'injuries'>) {
  const list = data.list ?? []
  const change = (i: number, part: object) => set({ list: list.map((x, j) => (j === i ? { ...x, ...part } : x)) })
  return (
    <>
      <fieldset className="field">
        <legend>Anything that hurts or was injured</legend>
        {list.map((injury, i) => (
          <div className="row" key={`${list.length}-${i}`}>
            <SelectField label="Area" value={injury.area} options={BODY_AREAS.map((a) => [a, a] as const)} onChange={(area) => change(i, { area })} />
            <SelectField label="Side" value={injury.side} options={[['Left', 'Left'], ['Right', 'Right'], ['Both', 'Both or middle']]} onChange={(side) => change(i, { side })} />
            <TextField label="What sets it off?" value={injury.note} onChange={(note) => change(i, { note })} error={errors[`list.${i}.note`]} />
            <button type="button" className="quiet" aria-label={`Remove ${injury.area}`} onClick={() => set({ list: list.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" onClick={() => set({ list: [...list, { area: 'Shoulder', side: 'Left', note: '' }] })}>
          Add an area
        </button>
      </fieldset>
      <TextField label="Exercises to avoid (optional)" rows={3} value={data.avoid} onChange={(avoid) => set({ avoid })} error={errors.avoid} />
    </>
  )
}

function Food({ data, set, errors }: StepProps<'food'>) {
  return (
    <>
      <TextField label="Foods you like" hint="Separate them with commas." rows={3} placeholder="Eggs, rice, chicken, yoghurt…" value={data.likes} onChange={(likes) => set({ likes })} error={errors.likes} />
      <TextField label="Foods you don't eat" hint="Allergies, religion or taste. These are never suggested." rows={2} value={data.avoids} onChange={(avoids) => set({ avoids })} error={errors.avoids} />
      <div className="pair">
        <SelectField label="Currency" value={data.currency} options={CURRENCIES} onChange={(currency) => set({ currency })} error={errors.currency} />
        <NumberField label="Food budget per week" suffix={data.currency ?? undefined} value={data.weeklyBudget} onChange={(weeklyBudget) => set({ weeklyBudget })} error={errors.weeklyBudget} />
      </div>
      <NumberField label="Meals a day" value={data.mealsPerDay} onChange={(mealsPerDay) => set({ mealsPerDay })} error={errors.mealsPerDay} />
      <RadioField label="Do you cook?" value={data.cooks} onChange={(cooks) => set({ cooks })} options={[{ value: 'yes', label: 'Yes' }, { value: 'sometimes', label: 'Sometimes' }, { value: 'no', label: 'No' }]} error={errors.cooks} />
    </>
  )
}

/** The setup wizard, and later "My profile". Both edit a draft that is saved on every change. */
export function ProfileForm({ state, onSaved, onError }: { state: AppState; onSaved: () => Promise<void>; onError: (e: unknown) => void }) {
  const editing = state.profile !== null
  const start = (): Draft => (state.profile ? { step: 0, data: state.profile } : emptyDraft())
  const [draft, setDraft] = useState<Draft>(state.draft ?? start())
  const [changed, setChanged] = useState(state.draft !== null)
  const [saved, setSaved] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [version, setVersion] = useState(0)
  const body = useRef<HTMLFormElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const step = STEP_KEYS[draft.step]!
  const [, title, intro] = TITLES[step]
  const last = draft.step === STEP_KEYS.length - 1

  const showErrors = (problems: Record<string, string>) => {
    setErrors(problems)
    if (Object.keys(problems).length) requestAnimationFrame(() => body.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus())
  }

  const update = (next: Draft) => {
    setDraft(next)
    window.gain.saveDraft(next).catch(onError)
  }

  const goTo = (index: number, problems: Record<string, string> = {}) => {
    // When editing, moving between sections alone isn't a change worth storing.
    if (editing && !changed) setDraft({ ...draft, step: index })
    else update({ ...draft, step: index })
    showErrors(problems)
    if (!Object.keys(problems).length) requestAnimationFrame(() => heading.current?.focus())
  }

  const set = (change: object) => {
    setChanged(true)
    setSaved(false)
    const data = { ...draft.data[step], ...change }
    update({ ...draft, data: { ...draft.data, [step]: data } })
    // Messages disappear once fixed, but no new ones appear while typing.
    if (Object.keys(errors).length) {
      const now = stepErrors(step, data)
      setErrors(Object.fromEntries(Object.entries(now).filter(([field]) => field in errors)))
    }
  }

  const save = async () => {
    const bad = STEP_KEYS.findIndex((k) => Object.keys(stepErrors(k, draft.data[k])).length)
    if (bad >= 0) return goTo(bad, stepErrors(STEP_KEYS[bad]!, draft.data[STEP_KEYS[bad]!]))
    try {
      await window.gain.saveProfile(draft.data as Profile)
      setErrors({})
      setChanged(false)
      setSaved(true)
      await onSaved()
    } catch (e) {
      onError(e)
    }
  }

  const submit = () => {
    if (editing || last) return void save()
    const problems = stepErrors(step, draft.data[step])
    if (Object.keys(problems).length) showErrors(problems)
    else goTo(draft.step + 1)
  }

  const discard = () => {
    window.gain.saveDraft(null).catch(onError)
    setDraft({ step: draft.step, data: state.profile! })
    setErrors({})
    setChanged(false)
    setVersion(version + 1)
  }

  const props = { set, errors, unit: state.settings.unit }
  return (
    <div className="profile">
      <nav aria-label="Profile sections">
        <ol className="steps">
          {STEP_KEYS.map((k, i) => (
            <li key={k}>
              <button type="button" aria-current={i === draft.step ? 'step' : undefined} disabled={!editing && i > draft.step} onClick={() => goTo(i)}>
                <span className="number">{!editing && i < draft.step ? '✓' : i + 1}</span>
                {TITLES[k][0]}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <form
        ref={body}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        <p className="intro">{intro}</p>
        {/* The key resets the text boxes when the section or the data behind them is replaced. */}
        <div key={`${step}-${version}`}>
          {step === 'about' && <About data={draft.data.about} {...props} />}
          {step === 'goal' && <Goal data={draft.data.goal} weightKg={draft.data.about.weightKg} {...props} />}
          {step === 'history' && <History data={draft.data.history} {...props} />}
          {step === 'gym' && <Gym data={draft.data.gym} {...props} />}
          {step === 'injuries' && <Injuries data={draft.data.injuries} {...props} />}
          {step === 'food' && <Food data={draft.data.food} {...props} />}
        </div>
        <div className="actions">
          {!editing && draft.step > 0 && (
            <button type="button" onClick={() => goTo(draft.step - 1)}>
              Back
            </button>
          )}
          {editing && changed && (
            <button type="button" onClick={discard}>
              Discard changes
            </button>
          )}
          <button type="submit" className="primary" disabled={editing && !changed}>
            {editing ? 'Save changes' : last ? 'Finish setup' : 'Next'}
          </button>
          <span role="status" className="hint">
            {editing ? (changed ? 'Not saved to your profile yet.' : saved ? '✓ Saved' : '') : 'Your answers are kept as you type.'}
          </span>
        </div>
      </form>
    </div>
  )
}
