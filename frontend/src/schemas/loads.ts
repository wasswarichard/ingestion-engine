/**
 * The shape of what the loads endpoints answer, checked when it arrives.
 * A field the interface does not use is not listed; one it relies on is.
 */
import { z } from 'zod'

/** One stage of a load. */
export const stageSchema = z.object({
  stage: z.string(),
  status: z.string(),
  /** What the stage counted, by name; empty until it is done. */
  counts: z.record(z.string(), z.number()),
  /** Why it failed, written to be read; null otherwise. */
  error: z.string().nullable(),
})

/** One batch of the export and its load. */
export const loadSchema = z.object({
  batch: z.string(),
  status: z.string(),
  /** True while a load of this batch is queued or being tried. */
  queued: z.boolean(),
  error: z.string().nullable(),
  stages: z.array(stageSchema),
})

/** Every batch of the export, in loading order. */
export const loadsSchema = z.array(loadSchema)

/** What starting a load answers. */
export const startedLoadSchema = z.object({
  batch: z.string(),
  queued: z.boolean(),
})

export type Stage = z.infer<typeof stageSchema>
export type Load = z.infer<typeof loadSchema>
