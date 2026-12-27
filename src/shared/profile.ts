import { z } from 'zod'

export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Abs', 'Forearms'] as const
export const EQUIPMENT = ['Barbell', 'Dumbbells', 'Cables', 'Machines', 'Smith machine', 'Pull-up bar', 'Dip bars', 'Kettlebells', 'Bands'] as const
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export const BODY_AREAS = ['Neck', 'Shoulder', 'Elbow', 'Wrist', 'Upper back', 'Lower back', 'Hip', 'Knee', 'Ankle', 'Other'] as const

/** Bodyweight gain per week, in percent. The design's range is 0.25 to 0.5. */
export const PACE = { slow: 0.25, middle: 0.375, fast: 0.5 } as const

const num = (label: string, min: number, max: number, unit = '') =>
  z
    .number({ error: `Enter ${label} as a number.` })
    .min(min, `Check ${label}: it should be at least ${min}${unit}.`)
    .max(max, `Check ${label}: it should be at most ${max}${unit}.`)
const text = z.string().max(5000, 'This is too long. Keep it under 5,000 characters.')

export function ageOn(birthDate: string, today: Date): number {
  const [y = 0, m = 0, d = 0] = birthDate.split('-').map(Number)
  const hadBirthday = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d)
  return today.getFullYear() - y - (hadBirthday ? 0 : 1)
}

export const steps = {
  about: z.object({
    birthDate: z.iso.date('Enter your date of birth.').refine((d) => {
      const age = ageOn(d, new Date())
      return age >= 14 && age <= 100
    }, 'Check your date of birth: the app is for ages 14 to 100.'),
    sex: z.enum(['male', 'female'], 'Choose one. It is only used to estimate calories.'),
    heightCm: num('your height', 120, 230, ' cm'),
    weightKg: num('your weight', 35, 250, ' kg')
  }),
  goal: z.object({
    pace: z.enum(['slow', 'middle', 'fast'], 'Choose how fast you want to gain.'),
    success: text
  }),
  history: z.object({
    years: num('your training years', 0, 70),
    lifts: z.array(
      z.object({
        name: z.string().trim().min(1, 'Name the lift.').max(80),
        weightKg: num('the weight', 0, 600, ' kg'),
        reps: num('the reps', 1, 100).int('Reps must be a whole number.')
      })
    ),
    routine: text,
    priorities: z.array(z.enum(MUSCLES)).max(3, 'Choose up to 3, so the extra work goes where it counts.')
  }),
  gym: z.object({
    equipment: z.array(z.enum(EQUIPMENT)).min(1, 'Choose at least one kind of equipment.'),
    smallestPlateKg: num('the smallest plate', 0.1, 25, ' kg'),
    dumbbellStepKg: num('the dumbbell step', 0.1, 20, ' kg'),
    days: z.array(z.enum(DAYS)).min(2, 'Choose at least 2 training days.'),
    minutes: num('your session length', 20, 180, ' minutes')
  }),
  injuries: z.object({
    list: z.array(
      z.object({ area: z.enum(BODY_AREAS), side: z.enum(['Left', 'Right', 'Both']), note: text })
    ),
    avoid: text
  }),
  food: z.object({
    likes: text,
    avoids: text,
    currency: z.string().regex(/^[A-Z]{3}$/, 'Choose a currency.'),
    weeklyBudget: num('your weekly food budget', 1, 100_000_000),
    mealsPerDay: num('your meals a day', 1, 8).int('Meals must be a whole number.'),
    cooks: z.enum(['yes', 'sometimes', 'no'], 'Choose one.')
  })
}

export const STEP_KEYS = ['about', 'goal', 'history', 'gym', 'injuries', 'food'] as const
export type StepKey = (typeof STEP_KEYS)[number]

export const profileSchema = z.object(steps)
export type Profile = z.infer<typeof profileSchema>

/** Same shape as a profile, but any field may still be empty (null = typed but not a number). */
export type DraftData = { [S in StepKey]: { [F in keyof Profile[S]]: Profile[S][F] | null } }
export type Draft = { step: number; data: DraftData }

export const draftSchema = z.object({
  step: z.number().int().min(0).max(STEP_KEYS.length - 1),
  data: z.object(Object.fromEntries(STEP_KEYS.map((k) => [k, z.record(z.string(), z.unknown())])))
}) as unknown as z.ZodType<Draft>

export const emptyDraft = (): Draft => ({
  step: 0,
  data: {
    about: { birthDate: null, sex: null, heightCm: null, weightKg: null },
    goal: { pace: 'middle', success: '' },
    history: { years: null, lifts: [], routine: '', priorities: [] },
    gym: { equipment: [], smallestPlateKg: 1.25, dumbbellStepKg: 2, days: [], minutes: 60 },
    injuries: { list: [], avoid: '' },
    food: { likes: '', avoids: '', currency: null, weeklyBudget: null, mealsPerDay: 4, cooks: null }
  }
})

/** Problems in one step, keyed by field path such as "lifts.0.reps". */
export function stepErrors(step: StepKey, data: unknown): Record<string, string> {
  const result = steps[step].safeParse(data)
  const errors: Record<string, string> = {}
  for (const issue of result.error?.issues ?? []) errors[issue.path.join('.')] ??= issue.message
  return errors
}
