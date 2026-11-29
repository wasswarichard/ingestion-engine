/**
 * The shape of what the books endpoints answer, checked when it arrives.
 * Amounts are EUR cents.
 */
import { z } from 'zod'

/** The balance of every account, with the totals. */
export const trialBalanceSchema = z.object({
  accounts: z.array(
    z.object({
      number: z.string(),
      name: z.string(),
      debitCents: z.number(),
      creditCents: z.number(),
      /** Debits less credits; negative for a credit balance. */
      balanceCents: z.number(),
    }),
  ),
  debitCents: z.number(),
  creditCents: z.number(),
})

/** One open amount: of an invoice, or of a partner without an invoice. */
export const openItemSchema = z.object({
  partnerNo: z.string(),
  partnerName: z.string(),
  /** Null for an amount on the partner that names no invoice. */
  invoiceNo: z.string().nullable(),
  dueDate: z.string().nullable(),
  daysOverdue: z.number().nullable(),
  bucket: z.string(),
  /** Negative when the partner is in credit. */
  openCents: z.number(),
})

const openSideSchema = z.object({
  totalCents: z.number(),
  byBucket: z.record(z.string(), z.number()),
  partners: z.number(),
  /** All open items of the side, whatever `items` holds of them. */
  count: z.number(),
  items: z.array(openItemSchema),
})

/** Everything that is open on one day; `items` is one page of one side. */
export const openItemsSchema = z.object({
  asOf: z.string(),
  receivables: openSideSchema,
  payables: openSideSchema,
})

export type TrialBalance = z.infer<typeof trialBalanceSchema>
export type OpenItem = z.infer<typeof openItemSchema>
export type OpenItems = z.infer<typeof openItemsSchema>
