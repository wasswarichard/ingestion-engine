/**
 * The shape of what the quality endpoint answers, checked when it arrives.
 */
import { z } from 'zod'

/** A count under a name: a reason or a rule. */
export const tallySchema = z.object({ name: z.string(), count: z.number() })

/** How complete and how certain the books are, as counts. */
export const qualitySchema = z.object({
  files: z.array(
    z.object({
      batch: z.string(),
      name: z.string(),
      rows: z.number(),
      loaded: z.number(),
      duplicates: z.number(),
      rejected: z.number(),
    }),
  ),
  findings: z.array(
    z.object({ severity: z.string(), code: z.string(), count: z.number() }),
  ),
  invoices: z.object({
    invoices: z.number(),
    booked: z.number(),
    waiting: z.array(tallySchema),
  }),
  bank: z.object({
    transactions: z.number(),
    booked: z.number(),
    waiting: z.array(tallySchema),
  }),
  decisions: z.array(
    z.object({ kind: z.string(), open: z.number(), decided: z.number() }),
  ),
  lineage: z.object({ lines: z.number(), traced: z.number() }),
})

export type Tally = z.infer<typeof tallySchema>
export type Quality = z.infer<typeof qualitySchema>
