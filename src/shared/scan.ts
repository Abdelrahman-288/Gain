import { z } from 'zod'

export const UNITS = ['m', 'cm', 'mm', 'in'] as const
export const UPS = ['y', 'z', 'x', '-y', '-z', '-x'] as const
export type ScanUnit = (typeof UNITS)[number]
export type Up = (typeof UPS)[number]
/** What can be wrong with a scan. The words for them are in scanIssues. */
export const ISSUES = ['height', 'holes', 'arms', 'one-arm', 'legs', 'moved', 'front', 'no-floor'] as const
export type Issue = (typeof ISSUES)[number]

export const reportSchema = z.object({
  unit: z.enum(UNITS), up: z.enum(UPS), heightCm: z.number(),
  /** Your height at the time, from the profile. */
  expectedCm: z.number(),
  triangles: z.number().int(), holePercent: z.number(),
  quality: z.enum(['good', 'warnings', 'poor']), issues: z.array(z.enum(ISSUES))
})
export type Report = z.infer<typeof reportSchema>

export const AREAS = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'upperArm', 'forearm', 'thigh', 'calf'] as const
export type Area = (typeof AREAS)[number]
/** Measured left and right. */
export const LIMBS = ['upperArm', 'forearm', 'thigh', 'calf'] as const
export const SITES = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'thighL', 'thighR', 'calfL', 'calfR'] as const
export type Site = (typeof SITES)[number]
export const VOLUMES = ['torso', 'upperArmL', 'upperArmR', 'thighL', 'thighR', 'calfL', 'calfR'] as const
export type Volume = (typeof VOLUMES)[number]
export const areaOf = (site: Site) => site.replace(/[LR]$/, '') as Area

/** Where each area is measured, as a share of your height: from the floor, and for arms from the shoulder joint. */
export const placesSchema = z.record(z.enum(AREAS), z.number().min(0).max(1))
export type Places = z.infer<typeof placesSchema>
/** How far each place can be moved. */
export const PLACE_LIMITS: Record<Area, [number, number]> = {
  neck: [0.8, 0.9], shoulders: [0.76, 0.84], chest: [0.64, 0.77], waist: [0.53, 0.68], hips: [0.44, 0.56],
  upperArm: [0.06, 0.15], forearm: [0.17, 0.3], thigh: [0.3, 0.46], calf: [0.08, 0.28]
}

const vec = z.tuple([z.number(), z.number(), z.number()])
export const measuredSchema = z.object({
  /** Older results are measured again when the method changes, see RULES in scan/measure.ts. */
  rules: z.number().int(),
  /** The height the places were worked out with, in cm. */
  height: z.number(),
  /** In cm. null = couldn't be measured. */
  girths: z.record(z.enum(SITES), z.number().nullable()),
  /** In litres. */
  volumes: z.record(z.enum(VOLUMES), z.number().nullable()),
  /** Middle and direction of each slice, to show it on the body. */
  slices: z.record(z.enum(SITES), z.object({ centre: vec, axis: vec }).nullable()),
  places: placesSchema
})
export type Measured = z.infer<typeof measuredSchema>

export const scanSchema = z.object({
  id: z.uuid(), date: z.iso.date('Check the date.'), name: z.string().max(300), /** Front and back were swapped. */ turned: z.boolean(), report: reportSchema,
  /** null = not measured yet, as with scans from version 0.5. */
  measured: measuredSchema.nullable().default(null)
})

const tapeCm = z.number({ error: 'Enter a number in cm.' }).min(10, 'That seems too small. Enter centimetres.').max(250, 'That seems too large. Enter centimetres.')
/** Measured by hand. Only ever compared with other tape values. */
export const tapeSchema = z.object({ date: z.iso.date('Check the date.'), values: z.partialRecord(z.enum(SITES), tapeCm) })
export type Tape = z.infer<typeof tapeSchema>
export type Scan = z.infer<typeof scanSchema>

export const readAsSchema = z.object({ unit: z.enum(UNITS), up: z.enum(UPS) })
/** Set by the user when Gain guessed wrong or couldn't tell. */
export type ReadAs = z.infer<typeof readAsSchema>
export type FoundScan = { path: string; name: string; date: string; sizeMb: number }
/** 'unclear' = no person of your height was found, so the user has to say how to read the file. */
export type ImportResult = { kind: 'saved'; id: string; /** Turned around to match the first scan. */ swapped: boolean } | { kind: 'unclear' } | { kind: 'cancelled' }

/** How far every point of a scan moved since an earlier scan. */
export type Comparison = {
  /** In cm, averaged over a small patch. Positive = further out. NaN = not tracked. */
  distance: Float32Array
  /** Index in SITES for every point. NO_SITE = not tracked. */
  site: Uint8Array
  /** Moves the earlier scan onto the later one: a turn (3x3, row by row) and a shift. */
  turn: number[]
  shift: [number, number, number]
}
export const NO_SITE = 255
