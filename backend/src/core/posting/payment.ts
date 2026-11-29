import { cents, convertToEur, shareOf, type Cents } from '../money.js';
import type { PaymentPlan } from '../matching/payment.js';
import { PAYABLES, RECEIVABLES, type RateOfDay } from './invoice.js';

// PAY-IN and PAY-OUT settle invoices; PAY-OVER puts the excess, PAY-ACCT
// all of it, on the partner without an invoice; FEE is a bank charge.
// "+FX": in a foreign currency. Each is described in docs/design.md.

const BANK = '1800';
const BANK_CHARGES = '6855';

export interface PaymentLine {
  account: string;
  side: 'debit' | 'credit';
  cents: Cents;
  // Null on the bank and fee lines, and on the line that carries an excess.
  invoiceNo: string | null;
  openItem: boolean;
  original: { currency: string; cents: Cents; rate: RateOfDay } | null;
}

export type PaymentPosting =
  | { kind: 'post'; ruleId: string; lines: PaymentLine[] }
  | { kind: 'hold'; reason: string; detail: Record<string, string> };

// What is still open on an invoice in a foreign currency: in its own
// currency, and as it stands in the books in EUR.
export interface OpenInBoth {
  open: Cents;
  openEur: Cents;
}

export interface ForeignPayment {
  currency: string;
  // Of the booking date. Undefined when there is none on or before it.
  rate: RateOfDay | undefined;
  // Where the exchange-rate difference goes: the finance lead's answer.
  differenceAccount: string;
  invoice(invoiceNo: string): OpenInBoth;
}

export function planPaymentPosting(
  amount: Cents,
  plan: Exclude<PaymentPlan, { kind: 'hold' }>,
  accountExists: (account: string) => boolean,
  // Null for a payment in EUR.
  foreign: ForeignPayment | null = null,
): PaymentPosting {
  if (foreign !== null && foreign.rate === undefined) {
    return {
      kind: 'hold',
      reason: 'no_exchange_rate',
      detail: { currency: foreign.currency },
    };
  }
  const rate = foreign?.rate;
  const total = cents(Math.abs(amount));
  const received = amount > 0;
  const bankSide = received ? 'debit' : 'credit';
  const otherSide = received ? 'credit' : 'debit';
  // An amount of the statement, as a line in EUR that remembers it.
  const line = (
    account: string,
    side: 'debit' | 'credit',
    stated: Cents,
    invoiceNo: string | null,
    openItem: boolean,
    eur?: Cents,
  ): PaymentLine => ({
    account,
    side,
    cents:
      eur ?? (rate === undefined ? stated : convertToEur(stated, rate.rate)),
    invoiceNo,
    openItem,
    original:
      foreign === null || rate === undefined
        ? null
        : { currency: foreign.currency, cents: stated, rate },
  });

  const bankLine = line(BANK, bankSide, total, null, false);
  let ruleId: string;
  const lines: PaymentLine[] = [bankLine];
  if (plan.kind === 'fee') {
    ruleId = 'FEE';
    lines.push(line(BANK_CHARGES, otherSide, total, null, false));
  } else if (plan.kind === 'on_account') {
    ruleId = 'PAY-ACCT';
    const account = plan.partnerType === 'customer' ? RECEIVABLES : PAYABLES;
    lines.push(line(account, otherSide, total, null, true));
  } else {
    const openItems = received ? RECEIVABLES : PAYABLES;
    ruleId = plan.excess > 0 ? 'PAY-OVER' : received ? 'PAY-IN' : 'PAY-OUT';
    for (const allocation of plan.allocations) {
      let settled: Cents | undefined;
      if (foreign !== null) {
        // What the books hold for this part of the invoice, at the rate of
        // the invoice date. The last payment takes all that is left, so the
        // invoice closes to the cent.
        const { open, openEur } = foreign.invoice(allocation.invoiceNo);
        settled =
          allocation.cents === open
            ? openEur
            : shareOf(openEur, allocation.cents, open);
      }
      lines.push(
        line(
          openItems,
          otherSide,
          allocation.cents,
          allocation.invoiceNo,
          true,
          settled,
        ),
      );
    }
    if (plan.excess > 0) {
      lines.push(line(openItems, otherSide, plan.excess, null, true));
    }
  }

  if (foreign !== null) {
    ruleId += '+FX';
    // What arrived in EUR at today's rate, less what the books expected.
    const booked = lines.slice(1).reduce((sum, item) => sum + item.cents, 0);
    const difference = bankLine.cents - booked;
    if (difference !== 0) {
      lines.push({
        account: foreign.differenceAccount,
        side: difference > 0 ? otherSide : bankSide,
        cents: cents(Math.abs(difference)),
        invoiceNo: null,
        openItem: false,
        original: null,
      });
    }
  }

  const missing = lines.find((item) => !accountExists(item.account));
  if (missing !== undefined) {
    return {
      kind: 'hold',
      reason: 'account_not_in_chart',
      detail: { account: missing.account },
    };
  }
  return { kind: 'post', ruleId, lines };
}
