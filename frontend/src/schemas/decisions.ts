/**
 * The shape of what the decisions endpoints answer, checked when it
 * arrives. The evidence and the answers depend on the kind of question, so
 * they are records here and read field by field where they are shown.
 */
import { z } from 'zod'

const fields = z.record(z.string(), z.unknown())

/** One question as the queue shows it. */
export const decisionSchema = z.object({
  id: z.string(),
  kind: z.string(),
  subjectKey: z.string(),
  status: z.enum(['open', 'decided']),
  /** The evidence shown with the question. */
  subject: fields,
  /** What the system would choose; null when it has no basis. */
  proposal: fields.nullable(),
  /** The current answer; null while open. */
  choice: fields.nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
})

/** One page of the queue. */
export const decisionListSchema = z.object({
  /** All questions that fit the filter, on every page. */
  total: z.number(),
  /** Questions still open, whatever the filter. */
  open: z.number(),
  items: z.array(decisionSchema),
})

/** One question with its history and what can be answered. */
export const decisionDetailSchema = decisionSchema.extend({
  answers: z.array(
    z.object({
      answerNo: z.number(),
      choice: fields,
      decidedBy: z.string(),
      decidedAt: z.string(),
    }),
  ),
  options: z.object({
    accounts: z
      .array(z.object({ number: z.string(), name: z.string() }))
      .optional(),
    partners: z
      .array(z.object({ partnerNo: z.string(), name: z.string() }))
      .optional(),
  }),
})

/** What an answer does, or would do, to the books. Amounts in EUR cents. */
export const effectSchema = z.object({
  invoicesBooked: z.number(),
  invoicesReversed: z.number(),
  paymentsBooked: z.number(),
  paymentsReversed: z.number(),
  /** Only the accounts whose balance changes. */
  accounts: z.array(
    z.object({
      account: z.string(),
      name: z.string(),
      before: z.number(),
      after: z.number(),
    }),
  ),
})

export type Decision = z.infer<typeof decisionSchema>
export type DecisionDetail = z.infer<typeof decisionDetailSchema>
export type Effect = z.infer<typeof effectSchema>
/** An answer, or a proposal: its fields depend on the kind of question. */
export type Choice = Record<string, unknown>
