/**
 * The words the interface uses for the names the system uses: stages,
 * reasons something waits, kinds of decision, findings. A name without an
 * entry is shown as it is, so nothing is ever hidden.
 */

const STAGES: Record<string, string> = {
  land: 'Read the files',
  parse: 'Accounts, partners, rates',
  resolve: 'Invoices',
  post: 'Book the invoices',
  match: 'Bank statement',
  decide: 'Raise the questions',
}

// Which counts of a stage are shown, in this order: the count's name, then
// the words for one and for several.
const STAGE_COUNTS: Record<string, [string, string, string][]> = {
  land: [
    ['files', 'file', 'files'],
    ['rows', 'row', 'rows'],
  ],
  parse: [
    ['accounts', 'account', 'accounts'],
    ['partners', 'partner', 'partners'],
    ['rates', 'rate', 'rates'],
    ['rejected', 'rejected', 'rejected'],
  ],
  resolve: [
    ['invoices', 'invoice', 'invoices'],
    ['corrections', 'correction', 'corrections'],
    ['duplicates', 'repeat', 'repeats'],
    ['rejected', 'rejected', 'rejected'],
  ],
  post: [
    ['posted', 'booked', 'booked'],
    ['held', 'waiting', 'waiting'],
    ['reversed', 'reversed', 'reversed'],
  ],
  match: [
    ['matched', 'matched to invoices', 'matched to invoices'],
    ['onAccount', 'on a partner', 'on a partner'],
    ['fees', 'bank charge', 'bank charges'],
    ['held', 'waiting', 'waiting'],
  ],
  decide: [
    ['raised', 'new question', 'new questions'],
    ['open', 'open in all', 'open in all'],
  ],
}

/**
 * What a finished stage counted, as one line of words. Counts the stage
 * did not report, and stages this list does not know, give no text.
 *
 * @example
 * stageCounts('post', { posted: 1530, held: 160 }) // '1,530 booked, 160 waiting'
 */
export function stageCounts(
  stage: string,
  counts: Record<string, number>,
): string {
  const shown = Object.hasOwn(STAGE_COUNTS, stage) ? STAGE_COUNTS[stage] : []
  return shown
    .filter(([name]) => Object.hasOwn(counts, name))
    .map(
      ([name, one, several]) =>
        `${count(counts[name])} ${counts[name] === 1 ? one : several}`,
    )
    .join(', ')
}

const STATUSES: Record<string, string> = {
  not_started: 'Not started',
  pending: 'Waiting',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  queued: 'Queued',
}

const REASONS: Record<string, string> = {
  no_account_mapping: 'No expense account for the description',
  gross_off_by_one_cent: 'Gross is a cent away from net plus VAT',
  zero_rate_needs_foreign_country: 'Zero VAT, but no foreign country',
  no_exchange_rate: 'No exchange rate for the day',
  account_not_in_chart: 'An account is missing from the chart',
  foreign_currency_payment: 'Payment in a foreign currency',
  invoice_not_booked: 'Its invoice waits',
  no_invoice_reference: 'Names no invoice',
  unknown_invoice: 'Names an invoice that does not exist',
  direction_does_not_fit: 'Names an invoice of the other direction',
  currency_differs: 'Currency differs from the invoice',
  nothing_open_on_invoice: 'Nothing is open on the invoice',
  amounts_do_not_add_up: 'Does not add up to the invoices named',
}

const DECISIONS: Record<string, string> = {
  expense_account: 'Expense account for a supplier description',
  one_cent: 'The cent between net, VAT and gross',
  fx_difference_account: 'Account for exchange-rate differences',
  unassigned_payment: 'Payment that names no invoice',
  overpayments: 'Overpayments',
  reduced_after_payment: 'Invoice reduced after it was paid',
  partner_merge: 'Partner listed twice',
  partner_country: 'Partner without a country',
}

const FINDINGS: Record<string, string> = {
  iban_checksum_failed: 'Account number fails its checksum',
  country_missing: 'Partner without a country',
  gross_off_by_one_cent: 'Gross is a cent away from net plus VAT',
  overpayment: 'Paid more than was owed',
  possible_duplicate_partner: 'Partner may be listed twice',
  vat_id_invalid: 'VAT id is not valid',
  vat_id_missing: 'VAT id is missing',
}

const label = (names: Record<string, string>) => (name: string) =>
  Object.hasOwn(names, name) ? names[name] : name

/** What a stage does, in words. */
export const stageLabel = label(STAGES)
/** The status of a load or a stage, in words. */
export const statusLabel = label(STATUSES)
/** Why an invoice or a payment waits, in words. */
export const reasonLabel = label(REASONS)
/** What a kind of decision asks, in words. */
export const decisionLabel = label(DECISIONS)
/** What a finding about a row says, in words. */
export const findingLabel = label(FINDINGS)

/**
 * The name of a batch as the finance lead knows it.
 *
 * @example
 * batchLabel('delta-2026-10-31') // 'Export of 2026-10-31'
 */
export function batchLabel(batch: string): string {
  return batch === 'base'
    ? 'First export'
    : `Export of ${batch.replace(/^delta-/, '')}`
}

/** A whole number with grouped thousands. */
export function count(value: number): string {
  return value.toLocaleString('en-US')
}

/**
 * Cents as an amount with two decimals and grouped thousands.
 *
 * @example
 * amount(-123456) // '-1,234.56'
 */
export function amount(cents: number): string {
  return (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

const BUCKETS: Record<string, string> = {
  not_due: 'Not due',
  '1_30': '1 to 30 days',
  '31_60': '31 to 60 days',
  '61_90': '61 to 90 days',
  over_90: 'Over 90 days',
}

/** The age groups of an open item, from not due to latest. */
export const BUCKET_ORDER = Object.keys(BUCKETS)

/** How long an open item is overdue, in words. */
export const bucketLabel = label(BUCKETS)

