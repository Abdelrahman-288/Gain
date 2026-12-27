import { useState, type ReactNode } from 'react'
import { niceDate, toDate } from '../core/dates'
import { cookFromPantry, costPerProtein, fitPortion, foodState, groceryList, money, planWeek, PORTIONS, rankFoods, scaled, suggestMeals, totals, weekItems, type FoodState } from '../core/meals'
import { bodyOf } from './meals'
import { calorieAdvice, calorieTarget } from '../core/nutrition'
import type { AppState } from '../shared/api'
import { foodChangeSchema, foodSchema, mealLogSchema, mealSchema, SLOTS, type Food as FoodItem, type FoodChange, type Meal } from '../shared/food'
import { parseNumber } from '../shared/units'
import { NumberField, RadioField, SelectField, TextField } from './fields'
import { eat, savePrefs, type Run } from './meals'

const TABS = ['Today', 'This week', 'Meals', 'Foods & prices'] as const
const SLOT_NAMES = { breakfast: 'Breakfast', main: 'Lunch or dinner', snack: 'Snack' }
type Props = { state: AppState; s: FoodState; today: string; run: Run }

const grams = (g: number) => (g >= 1000 ? `${Math.round(g / 10) / 100} kg` : `${Math.round(g)} g`)
const useMoney = (state: AppState) => (amount: number) => money(amount, state.profile!.food.currency)
const issue = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message ?? null

/** One meal with its amounts, ingredients and steps. The portion can be changed before logging it. */
function MealRow({ meal, state, s, start = 1, note, date, run, children }: { meal: Meal; state: AppState; s: FoodState; start?: number; note?: ReactNode; date?: string; run: Run; children?: ReactNode }) {
  const cash = useMoney(state)
  const [portion, setPortion] = useState(start)
  const items = scaled(meal.items, portion)
  const t = totals(items, s.foods)
  return (
    <li className="meal">
      <div>
        <strong>{meal.name}</strong>
        <p className="soft">
          {t.kcal} kcal, {t.protein} g protein{t.cost !== null && `, ${cash(t.cost)}`}{meal.minutes > 0 && `, ${meal.minutes} min`}
        </p>
        {note}
        <details>
          <summary>How to make it</summary>
          <ul>{items.map((i) => <li key={i.foodId}>{grams(i.grams)} {s.foods.get(i.foodId)?.name ?? 'a food you removed'}</li>)}</ul>
          <p>{meal.steps}</p>
        </details>
      </div>
      <div className="buttons">
        {date && (
          <>
            <select aria-label={`Portions of ${meal.name}`} value={portion} onChange={(e) => setPortion(Number(e.target.value))}>
              {PORTIONS.map((p) => <option key={p} value={p}>{p === 1 ? '1 portion' : `${p} portions`}</option>)}
            </select>
            <button type="button" aria-label={`I ate this: ${meal.name}`} onClick={() => run(() => eat(state, meal, portion, date, s.foods))}>I ate this</button>
          </>
        )}
        {children}
      </div>
    </li>
  )
}

/** Logs a single food by weight, or anything by its calories and protein. */
function QuickLog({ s, date, run }: { s: FoodState; date: string; run: Run }) {
  const [kind, setKind] = useState<'food' | 'other'>('food')
  const [foodId, setFoodId] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState<number | null>(null)
  const [protein, setProtein] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const submit = () => {
    const food = s.foods.get(foodId)
    const base = { id: crypto.randomUUID(), date, mealId: null }
    if (kind === 'food' && (!food || !amount || amount < 1 || amount > 5000)) return setError(food ? 'Enter the grams, from 1 to 5000.' : 'Choose a food.')
    if (kind === 'other' && (kcal === null || protein === null)) return setError('Enter the calories and the protein. A guess is fine.')
    const items = kind === 'food' ? [{ foodId, grams: amount! }] : []
    const t = totals(items, s.foods)
    const log = kind === 'food' ? { ...base, name: `${grams(amount!)} ${food!.name}`, kcal: t.kcal, protein: t.protein, cost: t.cost } : { ...base, name: name.trim() || 'Something else', kcal, protein, cost: null }
    const result = mealLogSchema.safeParse(log)
    if (!result.success) return setError(issue(result))
    setError(null)
    run(async () => {
      await window.gain.logMeal(result.data, items)
      setFoodId('')
      setName('')
      setAmount(null)
      setKcal(null)
      setProtein(null)
      // A new key empties the number boxes.
      setCount((c) => c + 1)
    })
  }
  return (
    <details className="quick-log">
      <summary>Add something else</summary>
      <form noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
        <RadioField label="What did you eat?" value={kind} onChange={(k) => { setKind(k); setError(null) }} options={[{ value: 'food', label: 'A food from the list' }, { value: 'other', label: 'Something else' }]} />
        <div className="entry-row" key={count}>
          {kind === 'food' ? (
            <>
              <SelectField label="Food" value={foodId} onChange={setFoodId} options={s.list.toSorted((a, b) => a.name.localeCompare(b.name)).map((f) => [f.id, f.name] as const)} />
              <NumberField label="Amount" suffix="g" value={amount} onChange={setAmount} />
            </>
          ) : (
            <>
              <TextField label="Name (optional)" value={name} onChange={setName} />
              <NumberField label="Calories" suffix="kcal" value={kcal} onChange={setKcal} />
              <NumberField label="Protein" suffix="g" value={protein} onChange={setProtein} />
            </>
          )}
          <button type="submit">Add</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </details>
  )
}

function Today({ state, s: now, today, run }: Props) {
  const { food } = state
  const profile = state.profile!
  const cash = useMoney(state)
  const [date, setDate] = useState(today)
  const s = date === today ? now : foodState(food, profile, date)
  const target = calorieTarget(food, profile, today)
  const advice = calorieAdvice(food, profile, today, bodyOf(state, today).waist)
  const day = food.days.find((d) => d.date === date) ?? { date, weightKg: null, sleepH: null, ateAll: false }
  const usual = food.prefs.usual.flatMap((id) => s.meals.find((m) => m.id === id) ?? [])
  const pantry = cookFromPantry(now)
  const suggestions = suggestMeals(now)
  return (
    <>
      <dl className="facts">
        <div><dt>Calories</dt><dd>{Math.round(s.eaten.kcal)} <small>of {s.target.kcal} kcal</small></dd></div>
        <div><dt>Protein</dt><dd>{Math.round(s.eaten.protein)} <small>of {s.target.protein} g</small></dd></div>
        <div><dt>Food eaten this week</dt><dd>{cash(s.spent)} <small>of {cash(profile.food.weeklyBudget)}</small></dd></div>
      </dl>
      {advice.kind === 'change' && (
        <div className="notice">
          <span>{advice.text}</span>
          <button type="button" className="primary" onClick={() => run(() => window.gain.addTarget({ date: today, kcal: advice.to, reason: advice.text }))}>Use {advice.to} kcal</button>
        </div>
      )}
      <details>
        <summary>Why these targets?</summary>
        <p>{target.first ? target.reason : `Set on ${niceDate(target.date)}. ${target.reason}`}</p>
        {advice.kind !== 'change' && <p>{advice.text}</p>}
        <div className="target-choice">
          <SelectField
            label="Protein per kg of your weight"
            hint="1.6 g is enough for most people. More is fine if you like it."
            value={String(food.prefs.proteinPerKg)}
            onChange={(v) => run(() => savePrefs(state, { proteinPerKg: Number(v) }))}
            options={[1.6, 1.8, 2, 2.2].map((n) => [String(n), `${n} g`] as const)}
          />
        </div>
        <p className="hint">Supplements are optional. Only two are worth considering: protein powder, if food alone doesn't get you to your protein, and creatine, 3 to 5 g a day. Ask a doctor first if you have kidney problems or take medicine.</p>
      </details>

      <div className="between">
        <h2>What you ate</h2>
        <label className="day-pick">
          Day <input type="date" value={date} max={today} onChange={(e) => e.target.value >= '2000' && e.target.value <= today && setDate(e.target.value)} />
        </label>
      </div>
      {s.eatenToday.length ? (
        <ul className="eaten">
          {s.eatenToday.map((l) => (
            <li key={l.id}>
              <span>{l.name} <small>{Math.round(l.kcal)} kcal, {Math.round(l.protein)} g protein</small></span>
              <button type="button" className="quiet" aria-label={`Remove ${l.name}`} onClick={() => run(() => window.gain.removeMealLog(l.id))}>Remove</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">Nothing logged for this day yet.</p>
      )}
      <label className="option all-eaten">
        <input type="checkbox" checked={day.ateAll} onChange={(e) => run(() => window.gain.saveDay({ ...day, ateAll: e.target.checked }))} />
        <span>That's all I ate this day<small>Only complete days count for your averages.</small></span>
      </label>
      {usual.length > 0 && (
        <div className="usual">
          <span>Your usual meals:</span>
          {usual.map((m) => (
            <button key={m.id} type="button" onClick={() => run(() => eat(state, m, 1, date, s.foods))}>+ {m.name} ({totals(m.items, s.foods).kcal} kcal)</button>
          ))}
        </div>
      )}
      <QuickLog s={s} date={date} run={run} />

      {date === today && (
        <>
          <h2>Meals that fit what's left today</h2>
          {suggestions.length ? (
            <ul className="meals">
              {suggestions.map((x) => (
                <MealRow key={`${x.meal.id}-${x.portion}`} meal={x.meal} start={x.portion} state={state} s={now} date={today} run={run} note={x.overBudget && <p className="warning">Over what's left of your budget today</p>} />
              ))}
            </ul>
          ) : (
            <p>{now.target.kcal - now.eaten.kcal < 100 ? "You've reached your calories for today." : 'No meals fit your foods to avoid. Add your own on the Meals tab.'}</p>
          )}
          <h2>Cook from what you have</h2>
          {pantry.length ? (
            <ul className="meals">
              {pantry.map(({ meal, missing }) => (
                <MealRow key={meal.id} meal={meal} state={state} s={now} date={today} run={run} note={<p className={missing.length ? 'soft' : 'up'}>{missing.length ? `Missing: ${missing.join(', ')}` : '✓ You have everything'}</p>} />
              ))}
            </ul>
          ) : (
            <p className="hint">Fill in what you have at home on the Foods & prices tab, or press "I bought these" under your grocery list.</p>
          )}
        </>
      )}
    </>
  )
}

function Week({ state, s, run, onError, openFoods }: Props & { onError: (e: unknown) => void; openFoods: () => void }) {
  const profile = state.profile!
  const cash = useMoney(state)
  const { week } = state.food.prefs
  const [prep, setPrep] = useState(week?.prep ?? false)
  const [copied, setCopied] = useState(false)
  // Meals that were deleted or are now avoided drop out.
  const entries = (week?.entries ?? []).flatMap((e) => s.meals.filter((m) => m.id === e.mealId).map((meal) => ({ ...e, meal })))
  const plan = { prep: week?.prep ?? false, entries: entries.map(({ mealId, portion, servings }) => ({ mealId, portion, servings })) }
  const servings = entries.reduce((n, e) => n + e.servings, 0)
  const all = totals(weekItems(plan, s), s.foods)
  const perDay = (n: number) => Math.round((n / Math.max(1, servings)) * profile.food.mealsPerDay)
  const groceries = groceryList(plan, s)
  const over = groceries.total > profile.food.weeklyBudget
  const change = (next: typeof plan.entries) => run(() => savePrefs(state, { week: { ...plan, entries: next } }))
  const copy = () =>
    window.gain.copyText(groceries.lines.map((l) => `- ${l.food.name}: ${l.packs} × ${grams(l.food.packG)}`).join('\n')).then(() => setCopied(true)).catch(onError)
  return (
    <>
      <RadioField
        label="How do you want to cook?"
        value={prep ? 'prep' : 'variety'}
        onChange={(v) => setPrep(v === 'prep')}
        options={[{ value: 'variety', label: 'Different meals', detail: 'More variety, more cooking' }, { value: 'prep', label: 'Meal prep', detail: 'Few recipes in big batches' }]}
      />
      <div className="buttons">
        <button type="button" className={entries.length ? '' : 'primary'} onClick={() => run(() => savePrefs(state, { week: planWeek(s, profile, prep) }))}>
          {entries.length ? 'Replace with a new plan' : 'Plan my week'}
        </button>
      </div>
      {week && !entries.length && <p>Everything in your plan is eaten. Make a new one when you're ready.</p>}
      {entries.length > 0 && (
        <>
          <h2>Your meals</h2>
          <p>
            About {perDay(all.kcal)} kcal and {perDay(all.protein)} g protein a day. Your targets are {s.target.kcal} kcal and {s.target.protein} g.
          </p>
          <table className="week">
            <thead><tr><th scope="col">Meal</th><th scope="col">Portion size</th><th scope="col">Left to eat</th><th scope="col">Each</th></tr></thead>
            <tbody>
              {entries.map((e) => {
                const t = totals(scaled(e.meal.items, e.portion), s.foods)
                return (
                  <tr key={e.mealId}>
                    <td>
                      <select aria-label={`Swap ${e.meal.name}`} value={e.mealId} onChange={(ev) => {
                        const meal = s.meals.find((m) => m.id === ev.target.value)!
                        change(plan.entries.map((x) => (x.mealId === e.mealId ? { ...x, mealId: meal.id, portion: fitPortion(meal, t.kcal, s.foods) } : x)))
                      }}>
                        {s.meals.filter((m) => m.slot === e.meal.slot && (m.id === e.mealId || !entries.some((x) => x.mealId === m.id))).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    </td>
                    <td>× {e.portion}</td>
                    <td>{e.servings} times</td>
                    <td className="soft">{t.kcal} kcal, {t.protein} g protein</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {plan.prep && (
            <>
              <h2>Cook in batches</h2>
              <ul className="meals">
                {entries.map((e) => (
                  <li key={e.mealId}>
                    <strong>{e.meal.name}: {e.servings} times</strong>
                    <p>{scaled(e.meal.items, e.portion * e.servings).map((i) => `${grams(i.grams)} ${s.foods.get(i.foodId)!.name}`).join(', ')}</p>
                    <p className="soft">{e.meal.steps}</p>
                  </li>
                ))}
              </ul>
              <p className="hint">Cook twice a week. Put food in the fridge within 2 hours (rice within 1) and eat it within 3 days, or freeze it. Reheat it once, until it steams.</p>
            </>
          )}
          <h2>Grocery list</h2>
          {groceries.lines.length ? (
            <>
              <p className={over ? 'warning' : undefined}>
                Total: <strong>{cash(groceries.total)}</strong> of your {cash(profile.food.weeklyBudget)} budget{over && ', so this plan is over it'}.
              </p>
              {groceries.unpriced > 0 && (
                <div className="notice">
                  <span>{groceries.unpriced} {groceries.unpriced === 1 ? 'food has' : 'foods have'} no price yet, so the real total is higher.</span>
                  <button type="button" onClick={openFoods}>Add prices</button>
                </div>
              )}
              <table>
                <thead><tr><th scope="col">Food</th><th scope="col">You need</th><th scope="col">Buy</th><th scope="col">Cost</th></tr></thead>
                <tbody>
                  {groceries.lines.map((l) => (
                    <tr key={l.food.id}>
                      <th scope="row">{l.food.name}</th>
                      <td>{grams(l.needG)}</td>
                      <td>{l.packs} × {grams(l.food.packG)}</td>
                      <td>{l.cost === null ? <span className="soft">No price</span> : cash(l.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="buttons">
                <button type="button" className="primary" onClick={() => run(() => window.gain.addToPantry(groceries.lines.map((l) => ({ foodId: l.food.id, grams: l.packs * l.food.packG }))))}>I bought these</button>
                <button type="button" onClick={() => void copy()}>Copy for my phone</button>
                <span role="status" className="hint">{copied ? '✓ Copied. Paste it into your notes.' : 'What you have at home is already taken off.'}</span>
              </div>
            </>
          ) : (
            <p>✓ You have everything at home for this plan.</p>
          )}
        </>
      )}
    </>
  )
}

function MealForm({ meal, s, run, close }: { meal: Meal | null; s: FoodState; run: Run; close: () => void }) {
  const [draft, setDraft] = useState(() => ({
    name: meal?.name ?? '', slot: meal?.slot ?? ('main' as Meal['slot']), minutes: meal?.minutes ?? (null as number | null), steps: meal?.steps ?? '',
    items: (meal?.items ?? [{ foodId: '', grams: null }]).map((i) => ({ key: crypto.randomUUID() as string, foodId: i.foodId, grams: i.grams as number | null }))
  }))
  const [error, setError] = useState<string | null>(null)
  const set = (part: Partial<typeof draft>) => setDraft({ ...draft, ...part })
  const setItem = (key: string, part: { foodId?: string; grams?: number | null }) => set({ items: draft.items.map((i) => (i.key === key ? { ...i, ...part } : i)) })
  const options = s.list.toSorted((a, b) => a.name.localeCompare(b.name)).map((f) => [f.id, f.name] as const)
  const save = () => {
    // Untouched rows are ignored, half-filled ones are not.
    const items = draft.items.filter((i) => i.foodId || i.grams !== null)
    if (items.some((i) => !s.foods.has(i.foodId) || !i.grams || i.grams < 1)) return setError('Choose a food and its grams in every row.')
    const result = mealSchema.safeParse({ id: meal?.id ?? crypto.randomUUID(), name: draft.name, slot: draft.slot, minutes: Math.round(draft.minutes ?? 0), steps: draft.steps, items: items.map(({ foodId, grams: g }) => ({ foodId, grams: g })) })
    if (!result.success) return setError(issue(result))
    run(async () => {
      await window.gain.saveMeal(result.data)
      close()
    })
  }
  return (
    <form className="panel" noValidate aria-label={meal ? `Change ${meal.name}` : 'New meal'} onSubmit={(e) => { e.preventDefault(); save() }}>
      <TextField label="Meal name" value={draft.name} onChange={(name) => set({ name })} />
      <div className="pair">
        <SelectField label="When" value={draft.slot} onChange={(v) => set({ slot: v as Meal['slot'] })} options={SLOTS.map((x) => [x, SLOT_NAMES[x]] as const)} />
        <NumberField label="Time to make" suffix="min" value={draft.minutes} onChange={(minutes) => set({ minutes })} />
      </div>
      <h3>What goes in one portion</h3>
      {draft.items.map((i) => (
        <div className="entry-row" key={i.key}>
          <SelectField label="Food" value={i.foodId} onChange={(foodId) => setItem(i.key, { foodId })} options={options} />
          <NumberField label="Amount" suffix="g" value={i.grams} onChange={(g) => setItem(i.key, { grams: g })} />
          <button type="button" className="quiet" aria-label={`Remove ${s.foods.get(i.foodId)?.name ?? 'this food'}`} onClick={() => set({ items: draft.items.filter((x) => x.key !== i.key) })}>Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => set({ items: [...draft.items, { key: crypto.randomUUID(), foodId: '', grams: null }] })}>Add a food</button>
      <TextField label="How to make it (optional)" rows={3} value={draft.steps} onChange={(steps) => set({ steps })} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="buttons">
        <button type="submit" className="primary">Save meal</button>
        <button type="button" onClick={close}>Cancel</button>
      </div>
    </form>
  )
}

function Meals({ state, s, today, run }: Props) {
  const { usual } = state.food.prefs
  const own = new Set(state.food.meals.map((m) => m.id))
  const [form, setForm] = useState<Meal | 'new' | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const blocked = state.food.meals.filter((m) => !s.meals.includes(m) && !s.meals.some((x) => x.id === m.id))
  const row = (m: Meal, note?: ReactNode) => (
    <MealRow key={m.id} meal={m} state={state} s={s} date={note ? undefined : today} run={run} note={note}>
      <button type="button" className="toggle" aria-label={`Usual meal: ${m.name}`} aria-pressed={usual.includes(m.id)} onClick={() => run(() => savePrefs(state, { usual: usual.includes(m.id) ? usual.filter((x) => x !== m.id) : [...usual, m.id] }))}>
        {usual.includes(m.id) ? '★ Usual' : '☆ Usual'}
      </button>
      {own.has(m.id) && <button type="button" aria-label={`Change ${m.name}`} onClick={() => setForm(m)}>Change</button>}
      {own.has(m.id) && (deleting === m.id
        ? <button type="button" onClick={() => run(async () => { await window.gain.deleteMeal(m.id); await savePrefs(state, { usual: usual.filter((x) => x !== m.id) }) })}>Yes, delete it</button>
        : <button type="button" className="quiet" aria-label={`Delete ${m.name}`} onClick={() => setDeleting(m.id)}>Delete</button>)}
    </MealRow>
  )
  if (form) return <MealForm meal={form === 'new' ? null : form} s={s} run={run} close={() => setForm(null)} />
  return (
    <>
      <p>Mark what you eat often as "Usual". It then gets a one-click button here and on the Coach page.</p>
      <div className="buttons"><button type="button" onClick={() => setForm('new')}>Add my own meal</button></div>
      {blocked.length > 0 && (
        <>
          <h2>Your meals that aren't suggested</h2>
          <ul className="meals">{blocked.map((m) => row(m, <p className="warning">Has a food you avoid, or one you removed</p>))}</ul>
        </>
      )}
      {SLOTS.map((slot) => {
        const list = s.meals.filter((m) => m.slot === slot).toSorted((a, b) => Number(usual.includes(b.id)) - Number(usual.includes(a.id)) || Number(own.has(b.id)) - Number(own.has(a.id)))
        return list.length > 0 && (
          <div key={slot}>
            <h2>{SLOT_NAMES[slot]}</h2>
            <ul className="meals">{list.map((m) => row(m))}</ul>
          </div>
        )
      })}
    </>
  )
}

/** A number in the price list. It saves on Enter or when you leave the box, so the list doesn't jump while typing. */
function Cell({ label, food, field, run }: { label: string; food: FoodItem; field: 'price' | 'packG' | 'pantryG' | 'kcal' | 'protein'; run: Run }) {
  const stored = food[field] === null ? '' : String(food[field])
  const [text, setText] = useState(stored)
  const [error, setError] = useState<string | null>(null)
  const commit = () => {
    if (text === stored) return setError(null)
    const value = parseNumber(text)
    if (value === null && (text.trim() || field !== 'price')) return setError('Enter a number.')
    const result = foodChangeSchema.safeParse({ [field]: value })
    if (!result.success) return setError(issue(result))
    setError(null)
    run(() => window.gain.saveFood(food.id, result.data))
  }
  return (
    <>
      <input aria-label={`${label} of ${food.name}`} aria-invalid={error ? true : undefined} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      {error && <small className="error" role="alert">{error}</small>}
    </>
  )
}

function NewFood({ run }: { run: Run }) {
  const empty = { name: '', kcal: null, protein: null, packG: null, price: null } as { name: string } & Record<'kcal' | 'protein' | 'packG' | 'price', number | null>
  const [f, setF] = useState(empty)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const save = () => {
    if (f.kcal === null || f.protein === null || f.packG === null) return setError('Copy the calories, protein and pack size from the label.')
    const id = crypto.randomUUID()
    const result = foodSchema.safeParse({ id, ...f, groups: [], pantryG: 0 })
    if (!result.success) return setError(issue(result))
    const { id: _, ...change } = result.data
    run(async () => {
      await window.gain.saveFood(id, change satisfies FoodChange)
      setF(empty)
      setError(null)
      setCount((c) => c + 1)
    })
  }
  return (
    <details>
      <summary>Add a food that isn't in the list</summary>
      <form key={count} className="panel" noValidate aria-label="New food" onSubmit={(e) => { e.preventDefault(); save() }}>
        <TextField label="Name" hint="Name what's in it, like &quot;Almond milk&quot;, so foods you avoid are recognised." value={f.name} onChange={(name) => setF({ ...f, name })} />
        <div className="entry-row">
          <NumberField label="Calories in 100 g" suffix="kcal" value={f.kcal} onChange={(kcal) => setF({ ...f, kcal })} />
          <NumberField label="Protein in 100 g" suffix="g" value={f.protein} onChange={(protein) => setF({ ...f, protein })} />
          <NumberField label="Pack size" suffix="g" value={f.packG} onChange={(packG) => setF({ ...f, packG })} />
          <NumberField label="Price (optional)" value={f.price} onChange={(price) => setF({ ...f, price })} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit">Add food</button>
      </form>
    </details>
  )
}

function Foods({ state, s, run }: Props) {
  const cash = useMoney(state)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const own = (f: FoodItem) => state.food.foods[f.id]?.name !== undefined
  const allowed = s.list.filter((f) => !s.avoided.ids.has(f.id))
  const rows = rankFoods(allowed).filter((f) => f.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <>
      <p>Fill in what a pack costs in your shop. The cheapest protein comes first, and the order updates when a price changes.</p>
      <NewFood run={run} />
      <TextField label="Find a food" value={search} onChange={setSearch} />
      <div className="scroll">
      <table className="prices">
        <thead>
          <tr>
            <th scope="col">Food</th><th scope="col">30 g protein costs</th><th scope="col">Pack price ({state.profile!.food.currency})</th><th scope="col">Pack size (g)</th><th scope="col">At home (g)</th><th scope="col"><span className="hidden">Nutrition</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const cost = costPerProtein(f)
            const usedIn = state.food.meals.find((m) => m.items.some((i) => i.foodId === f.id))
            return [
              <tr key={f.id}>
                <th scope="row">{f.name}<small>{f.kcal} kcal, {f.protein} g protein per 100 g</small></th>
                <td className="num">{cost === null ? <span className="soft">{f.price === null ? 'No price' : 'No protein'}</span> : cash(cost)}</td>
                {/* The keys refill the boxes when the stored value changes elsewhere. */}
                <td><Cell key={`p${f.price}`} label="Pack price" food={f} field="price" run={run} /></td>
                <td><Cell key={`g${f.packG}`} label="Pack size" food={f} field="packG" run={run} /></td>
                <td><Cell key={`h${f.pantryG}`} label="Amount at home" food={f} field="pantryG" run={run} /></td>
                <td><button type="button" className="quiet" aria-expanded={open === f.id} aria-label={`Edit ${f.name}`} onClick={() => setOpen(open === f.id ? null : f.id)}>Edit</button></td>
              </tr>,
              open === f.id && (
                <tr key={`${f.id}-edit`}>
                  <td colSpan={6}>
                    <div className="nutrition">
                      <label>Calories in 100 g <Cell key={`k${f.kcal}`} label="Calories" food={f} field="kcal" run={run} /></label>
                      <label>Protein in 100 g <Cell key={`r${f.protein}`} label="Protein" food={f} field="protein" run={run} /></label>
                      {own(f) && (usedIn
                        ? <span className="hint">Used in "{usedIn.name}", so it can't be deleted.</span>
                        : <button type="button" onClick={() => run(() => window.gain.deleteFood(f.id))}>Delete {f.name}</button>)}
                    </div>
                  </td>
                </tr>
              )
            ]
          })}
        </tbody>
      </table>
      </div>
      {!rows.length && <p>No food matches "{search}".</p>}
      {allowed.length < s.list.length && <p className="hint">{s.list.length - allowed.length} foods are hidden because you avoid them.</p>}
      <p className="hint">Calories and protein are typical values for food as you buy it: raw, dry or drained. Your pack may differ, so use Edit to copy its label.</p>
    </>
  )
}

export function Food({ state, run, onError }: { state: AppState; run: Run; onError: (e: unknown) => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Today')
  const today = toDate(new Date())
  const s = foodState(state.food, state.profile!, today)
  const props = { state, s, today, run }
  return (
    <section className="wide">
      <h1>Food & budget</h1>
      <div className="tabs" role="group" aria-label="Food pages">
        {TABS.map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {s.avoided.unknown.length > 0 && (
        <p className="warning">⚠ These words from "Foods you avoid" match nothing in the food list: {s.avoided.unknown.join(', ')}. Check the ingredients yourself.</p>
      )}
      {tab === 'Today' && <Today {...props} />}
      {tab === 'This week' && <Week {...props} onError={onError} openFoods={() => setTab('Foods & prices')} />}
      {tab === 'Meals' && <Meals {...props} />}
      {tab === 'Foods & prices' && <Foods {...props} />}
      {state.profile!.food.avoids.trim() && <p className="hint allergy">Allergic to something? Always check the label. Gain only knows the usual ingredients.</p>}
    </section>
  )
}
