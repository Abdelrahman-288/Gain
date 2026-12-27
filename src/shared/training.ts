import { z } from 'zod'
import { BODY_AREAS, MUSCLES } from './profile'

export type Muscle = (typeof MUSCLES)[number]
export type BodyArea = (typeof BODY_AREAS)[number]
export const SPLITS = ['full', 'upper-lower', 'ppl-ul', 'ppl'] as const
export type Split = (typeof SPLITS)[number]
export const KINDS = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'reps'] as const
export const BLOCK_WEEKS = 8

const date = z.iso.date('Check the date.')
const id = z.string().min(1).max(100)

export const setSchema = z.object({ weightKg: z.number().min(0).max(600), reps: z.number().int().min(1).max(100) })
export type SetLog = z.infer<typeof setSchema>

export const EFFORTS = ['easy', 'hard', 'failed'] as const
const entrySchema = z.object({ exerciseId: id, effort: z.enum(EFFORTS).nullable(), sets: z.array(setSchema).min(1).max(30) })
export type Entry = z.infer<typeof entrySchema>

export const painSchema = z.object({
  date,
  area: z.enum(BODY_AREAS),
  side: z.enum(['Left', 'Right', 'Both']),
  severity: z.number().int().min(1).max(10),
  exerciseId: id.nullable()
})
export type Pain = z.infer<typeof painSchema>

export const sessionSchema = z
  .object({
    date,
    status: z.enum(['trained', 'rest', 'skipped']),
    blockId: id.nullable(),
    /** Which planned day of the block this was, or null for a free session. */
    day: z.number().int().min(0).max(6).nullable(),
    light: z.boolean(),
    entries: z.array(entrySchema).max(40)
  })
  .refine((s) => (s.status === 'trained') === s.entries.length > 0, 'Add at least one set, or choose Rest day or Skipped.')
export type Session = z.infer<typeof sessionSchema>

const itemSchema = z.object({
  exerciseId: id,
  slot: z.string(),
  main: z.boolean(),
  repMin: z.number().int().min(1),
  repMax: z.number().int().min(1),
  /** Sets in week 1. Later weeks are calculated. */
  sets: z.number().int().min(1).max(8),
  /** When this exercise or its rep range last changed. Stalls are counted from here. */
  since: date
})
export type Item = z.infer<typeof itemSchema>

export const blockSchema = z.object({
  id,
  number: z.number().int().min(1),
  split: z.enum(SPLITS),
  startDate: date,
  createdOn: date,
  setsPerSession: z.number().int().min(4),
  targets: z.partialRecord(z.enum(MUSCLES), z.number()),
  lightWeeks: z.array(z.number().int().min(1).max(BLOCK_WEEKS)),
  /** Weekly sets added because scans show the muscle lags. Included in the sets below. */
  extra: z.partialRecord(z.enum(MUSCLES), z.number()).optional(),
  days: z.array(z.object({ name: z.string(), weekday: z.number().int().min(0).max(6), items: z.array(itemSchema) })).min(1).max(7)
})
export type Block = z.infer<typeof blockSchema>

export const customExerciseSchema = z.object({
  id,
  name: z.string().trim().min(2, 'Name the exercise.').max(80),
  muscle: z.enum(MUSCLES),
  kind: z.enum(KINDS)
})
export type CustomExercise = z.infer<typeof customExerciseSchema>

export const saveSessionSchema = z.object({
  session: sessionSchema,
  pains: z.array(painSchema),
  /** Names from pasted notes and the exercises they turned out to be. */
  aliases: z.record(z.string(), id)
})
export type SaveSession = z.infer<typeof saveSessionSchema>

export const logDraftSchema = z.object({
  date,
  unit: z.enum(['kg', 'lb']),
  status: z.enum(['trained', 'rest', 'skipped']),
  day: z.number().nullable(),
  rows: z.array(z.object({ exerciseId: id, text: z.string(), effort: z.enum(EFFORTS).nullable() })),
  pains: z.array(painSchema),
  aliases: z.record(z.string(), id)
})
export type LogDraft = z.infer<typeof logDraftSchema>

export const planChangeSchema = z.object({ date, what: z.string().max(300), why: z.string().max(500) })
export type PlanChange = z.infer<typeof planChangeSchema>
export type Training = {
  blocks: Block[]
  sessions: Session[]
  pains: Pain[]
  custom: CustomExercise[]
  aliases: Record<string, string>
  changes: PlanChange[]
  draft: LogDraft | null
}
