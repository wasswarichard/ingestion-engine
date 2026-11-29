import { cents, convertToEur, type Cents, type RateE4 } from '../money.js';
import type { IsoDate } from '../parse/date.js';
import type { InvoiceDirection, InvoiceKind } from '../validate/invoice.js';

// Accounts are the customer's SKR04 chart; docs/design.md section 5 lists
// which rule books to which.

export const RECEIVABLES = '1200';
export const PAYABLES = '3300';
const INPUT_VAT_19 = '1406';

const EU_COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
];
const HOME_COUNTRY = 'DE';
const BOOK_CURRENCY = 'EUR';

export interface InvoiceToPost {
  direction: InvoiceDirection;
  kind: InvoiceKind;
  vatRate: number;
  // In the invoice's currency; negative for a credit note.
  net: Cents;
  vat: Cents;
  gross: Cents;
  currency: string;
  invoiceDate: IsoDate;
  description: string | null;
  partnerCountry: string | null;
}

export interface RateOfDay {
  rate: RateE4;
  // The invoice date, or the last business day before it.
  rateDate: IsoDate;
}

export interface PostingContext {
  expenseAccountFor(description: string): string | undefined;
  rateFor(currency: string, date: IsoDate): RateOfDay | undefined;
  accountExists(account: string): boolean;
  // How a gross that is a cent away from net plus VAT is booked: the
  // finance lead's answer, or null while there is none.
  centTreatment: 'add_to_net' | null;
}

export interface PlannedLine {
  account: string;
  side: 'debit' | 'credit';
  // EUR cents, always above zero.
  cents: Cents;
  openItem: boolean;
  original: { currency: string; cents: Cents; rate: RateOfDay } | null;
}

export type PostingPlan =
  | { kind: 'post'; ruleId: string; lines: PlannedLine[] }
  | { kind: 'hold'; reason: string; detail: Record<string, string> }
  | { kind: 'nothing' };

function hold(
  reason: string,
  detail: Record<string, string> = {},
): PostingPlan {
  return { kind: 'hold', reason, detail };
}

interface Rule {
  ruleId: string;
  netAccount: string;
  vatAccount: string | null;
}

function outgoingRule(invoice: InvoiceToPost): Rule | PostingPlan {
  if (invoice.vatRate === 19) {
    return { ruleId: 'OUT-19', netAccount: '4400', vatAccount: '3806' };
  }
  if (invoice.vatRate === 7) {
    return { ruleId: 'OUT-07', netAccount: '4300', vatAccount: '3801' };
  }
  if (invoice.vatRate !== 0) {
    return hold('no_rule_for_vat_rate', { vatRate: String(invoice.vatRate) });
  }
  // Zero-rated: only a sale abroad can be. Which account depends on where.
  const country = invoice.partnerCountry;
  if (country === null || country === HOME_COUNTRY) {
    return hold('zero_rate_needs_foreign_country');
  }
  if (EU_COUNTRIES.includes(country)) {
    return { ruleId: 'OUT-EU0', netAccount: '4125', vatAccount: null };
  }
  return { ruleId: 'OUT-X0', netAccount: '4120', vatAccount: null };
}

function incomingRule(
  invoice: InvoiceToPost,
  context: PostingContext,
): Rule | PostingPlan {
  // The chart has input VAT at 19 percent only.
  if (invoice.vatRate !== 19) {
    return hold('no_rule_for_vat_rate', { vatRate: String(invoice.vatRate) });
  }
  const account =
    invoice.description === null
      ? undefined
      : context.expenseAccountFor(invoice.description);
  if (account === undefined) {
    // No default account: the invoice waits for the finance lead.
    return hold('no_account_mapping');
  }
  return { ruleId: 'IN-19', netAccount: account, vatAccount: INPUT_VAT_19 };
}

// Outgoing: debit receivables, credit revenue and VAT. Incoming: debit
// expense and input VAT, credit payables. A credit note exchanges the
// sides. A hold is returned wherever a booking would need a guess.
export function planInvoicePosting(
  invoice: InvoiceToPost,
  context: PostingContext,
): PostingPlan {
  if (invoice.gross === 0) {
    return { kind: 'nothing' };
  }
  const offByACent = invoice.gross !== invoice.net + invoice.vat;
  if (offByACent && context.centTreatment === null) {
    return hold('gross_off_by_one_cent');
  }
  if (invoice.vatRate === 0 && invoice.vat !== 0) {
    return hold('vat_without_rate');
  }

  const rule =
    invoice.direction === 'outgoing'
      ? outgoingRule(invoice)
      : incomingRule(invoice, context);
  if ('kind' in rule) {
    return rule;
  }

  // Amounts as positive EUR cents. For a foreign currency, gross and VAT
  // are converted and net is what remains, so that the entry balances to
  // the cent whatever the rounding of each part would have been.
  let rate: RateOfDay | null = null;
  if (invoice.currency !== BOOK_CURRENCY) {
    rate = context.rateFor(invoice.currency, invoice.invoiceDate) ?? null;
    if (rate === null) {
      return hold('no_exchange_rate', { currency: invoice.currency });
    }
  }
  const inEur = (amount: Cents): Cents => {
    const positive = cents(Math.abs(amount));
    return rate === null ? positive : convertToEur(positive, rate.rate);
  };
  const gross = inEur(invoice.gross);
  const vat = inEur(invoice.vat);
  const net = cents(gross - vat);

  const original = (amount: Cents) =>
    rate === null
      ? null
      : { currency: invoice.currency, cents: cents(Math.abs(amount)), rate };

  // A credit note exchanges the sides.
  const openItemIsDebit =
    (invoice.direction === 'outgoing') === (invoice.kind === 'invoice');
  const openSide = openItemIsDebit ? 'debit' : 'credit';
  const otherSide = openItemIsDebit ? 'credit' : 'debit';

  const lines: PlannedLine[] = [
    {
      account: invoice.direction === 'outgoing' ? RECEIVABLES : PAYABLES,
      side: openSide,
      cents: gross,
      openItem: true,
      original: original(invoice.gross),
    },
    {
      account: rule.netAccount,
      side: otherSide,
      cents: net,
      openItem: false,
      original: original(invoice.net),
    },
  ];
  if (rule.vatAccount !== null && vat > 0) {
    lines.push({
      account: rule.vatAccount,
      side: otherSide,
      cents: vat,
      openItem: false,
      original: original(invoice.vat),
    });
  }

  const missing = lines.find((line) => !context.accountExists(line.account));
  if (missing !== undefined) {
    return hold('account_not_in_chart', { account: missing.account });
  }
  // With the treatment 'add_to_net', gross and VAT are booked as stated
  // and net is what remains, which is what the lines above already do.
  const ruleId = offByACent ? `${rule.ruleId}+CENT` : rule.ruleId;
  return { kind: 'post', ruleId, lines };
}
