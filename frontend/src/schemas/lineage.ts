/**
 * The shape of what the lineage endpoints answer: the path from a booking
 * back to the line of the file it was read from. Checked when it arrives.
 */
import { z } from 'zod'

const sourceSchema = z.object({ file: z.string(), line: z.number() })

/** The lines of one account, a page at a time. */
export const accountTraceSchema = z.object({
  account: z.string(),
  /** All lines on the account, not only this page. */
  total: z.number(),
  lines: z.array(
    z.object({
      entryDate: z.string(),
      rule: z.string(),
      debitCents: z.number(),
      creditCents: z.number(),
      /** The invoice number or the bank transaction's id. */
      subject: z.string(),
      subjectKind: z.enum(['invoice', 'bank_transaction']),
      source: sourceSchema,
    }),
  ),
})

/** One invoice from the export to the books and to the bank. */
export const invoiceTraceSchema = z.object({
  invoiceNo: z.string(),
  partnerNo: z.string(),
  versions: z.array(
    z.object({
      versionNo: z.number(),
      sourceStatus: z.string(),
      currency: z.string(),
      /** Cents of the invoice's own currency. */
      grossCents: z.number(),
      source: sourceSchema,
      entries: z.array(
        z.object({
          entryDate: z.string(),
          rule: z.string(),
          /** False for a reversal, and for an entry that was reversed. */
          stands: z.boolean(),
          lines: z.array(
            z.object({
              account: z.string(),
              side: z.enum(['debit', 'credit']),
              cents: z.number(),
            }),
          ),
        }),
      ),
    }),
  ),
  payments: z.array(
    z.object({
      txId: z.string(),
      bookingDate: z.string(),
      cents: z.number(),
      rule: z.string(),
      source: sourceSchema,
    }),
  ),
  /** Why the current version is not booked, when it is not. */
  waitingFor: z.array(z.string()),
})

export type AccountTrace = z.infer<typeof accountTraceSchema>
export type InvoiceTrace = z.infer<typeof invoiceTraceSchema>
