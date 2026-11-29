/**
 * The words for a question and its answers. The evidence and the answers
 * arrive as records whose fields depend on the kind of question; here each
 * kind says what its fields mean. A field that is missing or of another
 * type is left out, never guessed.
 */
import { amount, count } from '../labels.ts'
import type { Choice } from '../schemas/decisions.ts'

/** One fact shown with a question: what it is, and its value. */
export type Fact = [label: string, value: string]

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null
const number = (value: unknown): number | null =>
  typeof value === 'number' ? value : null
const list = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string')
    : []

function facts(pairs: [string, string | null][]): Fact[] {
  return pairs.filter((pair): pair is Fact => pair[1] !== null)
}

const counted = (value: unknown) => {
  const n = number(value)
  return n === null ? null : count(n)
}
const money = (value: unknown, currency = 'EUR') => {
  const n = number(value)
  return n === null ? null : `${amount(n)} ${currency}`
}

const REASONS: Record<string, string> = {
  no_invoice_reference: 'It names no invoice',
  unknown_invoice: 'It names an invoice that does not exist',
  direction_does_not_fit: 'It names an invoice of the other direction',
  currency_differs: 'Its currency differs from the invoice',
  nothing_open_on_invoice: 'Nothing is open on the invoice it names',
  amounts_do_not_add_up: 'It does not add up to the invoices it names',
}

/**
 * The evidence of a question as facts to show.
 *
 * @param subject What the API sent as the question's evidence.
 */
export function evidence(kind: string, subject: Record<string, unknown>): Fact[] {
  switch (kind) {
    case 'expense_account':
      return facts([
        ['Description on the invoices', text(subject.description)],
        ['Invoices waiting', counted(subject.invoices)],
        ['Their net total', money(subject.netCents)],
      ])
    case 'one_cent':
      return facts([
        ['Invoices waiting', counted(subject.invoices)],
        ['Difference in all', money(subject.totalCents)],
      ])
    case 'fx_difference_account': {
      const stated = Array.isArray(subject.stated) ? subject.stated : []
      return facts([
        ['Payments waiting', counted(subject.payments)],
        ...stated.map((item: unknown): [string, string | null] => {
          const { currency, cents } = (item ?? {}) as Record<string, unknown>
          return ['Stated on the statement', money(cents, text(currency) ?? '')]
        }),
      ])
    }
    case 'unassigned_payment': {
      const reason = text(subject.reason)
      const candidates = list(subject.candidates)
      return facts([
        ['Bank transaction', text(subject.txId)],
        ['Booked on', text(subject.bookingDate)],
        ['Amount', money(subject.amountCents, text(subject.currency) ?? 'EUR')],
        ['Name on the statement', text(subject.counterpartyName)],
        ['Reference', text(subject.reference)],
        [
          'Why it waits',
          reason === null
            ? null
            : Object.hasOwn(REASONS, reason)
              ? REASONS[reason]
              : reason,
        ],
        [
          'Partners the name fits',
          candidates.length === 0 ? 'None' : candidates.join(', '),
        ],
      ])
    }
    case 'overpayments':
      return facts([
        ['Payments above their invoice', counted(subject.payments)],
        ['Paid too much in all', money(subject.totalCents)],
      ])
    case 'reduced_after_payment':
      return facts([
        ['Invoice', text(subject.invoiceNo)],
        ['Partner', text(subject.partnerNo)],
        [
          'Paid above the new amount',
          money(subject.overpaidCents, text(subject.currency) ?? 'EUR'),
        ],
      ])
    case 'partner_merge':
      return facts([
        ['Same VAT id and bank account', list(subject.partners).join(', ') || null],
      ])
    case 'partner_country':
      return facts([['Partner', text(subject.partnerNo)]])
    default:
      return []
  }
}

const TREATMENTS: Record<string, string> = {
  add_to_net: 'Book the gross as stated; the net carries the cent',
  keep_as_credit: 'Keep it as a credit of the partner',
  refund: 'Refund it',
}

/**
 * An answer, or a proposal, in words. One whose fields this page does not
 * know is shown as it was sent.
 */
export function describeChoice(kind: string, choice: Choice): string {
  const account = text(choice.account)
  const treatment = text(choice.treatment)
  const partnerNo = text(choice.partnerNo)
  const country = text(choice.country)
  if (account !== null) {
    return `Account ${account}`
  }
  if (treatment !== null) {
    return Object.hasOwn(TREATMENTS, treatment) ? TREATMENTS[treatment] : treatment
  }
  if (partnerNo !== null) {
    return `Partner ${partnerNo}`
  }
  if (country !== null) {
    return `Country ${country}`
  }
  if (kind === 'partner_merge' && 'keep' in choice) {
    const keep = text(choice.keep)
    return keep === null ? 'They are two partners' : `One partner; keep ${keep}`
  }
  return JSON.stringify(choice)
}

/** What an answer does, or would do, to the books, as short sentences. */
export function effectSummary(effect: {
  invoicesBooked: number
  invoicesReversed: number
  paymentsBooked: number
  paymentsReversed: number
}): string[] {
  const parts: [number, string, string][] = [
    [effect.invoicesReversed, 'invoice booking is reversed', 'invoice bookings are reversed'],
    [effect.paymentsReversed, 'payment booking is reversed', 'payment bookings are reversed'],
    [effect.invoicesBooked, 'invoice is booked', 'invoices are booked'],
    [effect.paymentsBooked, 'payment is booked', 'payments are booked'],
  ]
  const lines = parts
    .filter(([n]) => n > 0)
    .map(([n, one, several]) => `${count(n)} ${n === 1 ? one : several}.`)
  return lines.length === 0
    ? ['Nothing is booked: the answer is recorded for the reports.']
    : lines
}

/** A moment as the server sent it, shortened to the day and the minute. */
export function moment(iso: string): string {
  return iso.slice(0, 16).replace('T', ' ')
}
