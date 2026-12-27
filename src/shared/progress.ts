import { z } from 'zod'

const date = z.iso.date('Check the date.')

export const POSES = ['front', 'side', 'back'] as const
export type Pose = (typeof POSES)[number]
/** How far the picture is moved (parts of its frame) and enlarged, so it lines up with the earlier one. */
export const alignSchema = z.object({ x: z.number().min(-0.5).max(0.5), y: z.number().min(-0.5).max(0.5), scale: z.number().min(0.5).max(2) })
export type Align = z.infer<typeof alignSchema>
export const NO_ALIGN: Align = { x: 0, y: 0, scale: 1 }
/** The id is also the file name, so only plain ids are allowed. */
export const photoIdSchema = z.uuid()
export const photoSchema = z.object({ id: photoIdSchema, date, pose: z.enum(POSES), align: alignSchema })
export type Photo = z.infer<typeof photoSchema>

/** What the check-in said at the time, kept because the rules and the data can change later. */
export const checkinSchema = z.object({
  /** Monday of the week it is about. */
  week: date,
  savedOn: date,
  weightKg: z.number().nullable(),
  headline: z.string().max(300),
  fix: z.string().max(1000),
  sure: z.string().max(50),
  links: z.array(z.object({ id: z.string(), name: z.string(), severity: z.number().int().min(0).max(3).nullable(), value: z.string(), detail: z.string() })).max(10)
})
export type Checkin = z.infer<typeof checkinSchema>

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Check the time.')
export const remindersSchema = z.object({ session: z.boolean(), sessionTime: time, checkin: z.boolean(), checkinTime: time, scan: z.boolean().default(false), startWithWindows: z.boolean() })
export type Reminders = z.infer<typeof remindersSchema>
export const DEFAULT_REMINDERS: Reminders = { session: false, sessionTime: '20:00', checkin: false, checkinTime: '18:00', scan: false, startWithWindows: false }
