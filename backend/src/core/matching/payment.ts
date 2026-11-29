import { cents, type Cents } from '../money.js';
import type { InvoiceDirection } from '../validate/invoice.js';
import type { PartnerType } from '../validate/partner.js';
import { referencedInvoices } from './reference.js';

const BOOK_CURRENCY = 'EUR';
const FEE_REFERENCES = ['Kontoführung'];

export interface PaymentToMatch {
  // Above zero: received. Below zero: paid.
  amount: Cents;
  currency: string;
  reference: string | null;
  counterpartyIban: string | null;
}

// What the finance lead has decided so far.
export interface MatchingAnswers {
  // Whether payments in a foreign currency can be booked.
  foreignCurrency: boolean;
  // The partner a payment without an invoice number belongs to, if decided.
  onAccount: PartnerType | null;
}

export interface InvoiceToPay {
  direction: InvoiceDirection;
  currency: string;
  // Its amount less what earlier payments covered, in its own currency.
  open: Cents;
  // False while the invoice itself waits for a decision.
  booked: boolean;
}

export type PaymentPlan =
  | {
      kind: 'match';
      ruleId: string;
      allocations: { invoiceNo: string; cents: Cents }[];
      excess: Cents;
    }
  | { kind: 'fee' }
  // Not for an invoice: it goes to the partner's account as it is.
  | { kind: 'on_account'; partnerType: PartnerType }
  | { kind: 'hold'; reason: string; detail: Record<string, string> };

function hold(
  reason: string,
  detail: Record<string, string> = {},
): PaymentPlan {
  return { kind: 'hold', reason, detail };
}

// Matched only by the invoice numbers named. A payment is never assigned to
// the nearest invoice, and a lower payment is never treated as a discount.
export function planPayment(
  payment: PaymentToMatch,
  invoiceByNo: (invoiceNo: string) => InvoiceToPay | undefined,
  answers: MatchingAnswers,
): PaymentPlan {
  const { numbers, exact } = referencedInvoices(payment.reference);
  if (numbers.length === 0) {
    const isFee =
      payment.amount < 0 &&
      payment.counterpartyIban === null &&
      FEE_REFERENCES.includes((payment.reference ?? '').trim());
    if (isFee) {
      return { kind: 'fee' };
    }
    if (answers.onAccount === null) {
      return hold('no_invoice_reference');
    }
  }
  if (payment.currency !== BOOK_CURRENCY && !answers.foreignCurrency) {
    // Where the exchange-rate difference goes is not decided yet.
    return hold('foreign_currency_payment', { currency: payment.currency });
  }
  if (numbers.length === 0) {
    return {
      kind: 'on_account',
      partnerType: answers.onAccount as PartnerType,
    };
  }

  const paid = cents(Math.abs(payment.amount));
  const invoices: { invoiceNo: string; open: Cents }[] = [];
  for (const invoiceNo of numbers) {
    const invoice = invoiceByNo(invoiceNo);
    if (invoice === undefined) {
      return hold('unknown_invoice', { invoiceNo });
    }
    // Money received pays invoices we sent; money paid, invoices we got.
    if (payment.amount > 0 !== (invoice.direction === 'outgoing')) {
      return hold('direction_does_not_fit', { invoiceNo });
    }
    if (invoice.currency !== payment.currency) {
      return hold('currency_differs', { invoiceNo });
    }
    if (!invoice.booked) {
      return hold('invoice_not_booked', { invoiceNo });
    }
    if (invoice.open <= 0) {
      return hold('nothing_open_on_invoice', { invoiceNo });
    }
    invoices.push({ invoiceNo, open: invoice.open });
  }

  if (invoices.length > 1) {
    const owed = invoices.reduce((sum, invoice) => sum + invoice.open, 0);
    if (paid !== owed) {
      return hold('amounts_do_not_add_up');
    }
    return {
      kind: 'match',
      ruleId: 'M-SUM',
      allocations: invoices.map((invoice) => ({
        invoiceNo: invoice.invoiceNo,
        cents: invoice.open,
      })),
      excess: cents(0),
    };
  }

  const [{ invoiceNo, open }] = invoices;
  if (paid < open) {
    return {
      kind: 'match',
      ruleId: 'M-PART',
      allocations: [{ invoiceNo, cents: paid }],
      excess: cents(0),
    };
  }
  if (paid > open) {
    return {
      kind: 'match',
      ruleId: 'M-OVER',
      allocations: [{ invoiceNo, cents: open }],
      excess: cents(paid - open),
    };
  }
  return {
    kind: 'match',
    ruleId: exact ? 'M-EXACT' : 'M-NORM',
    allocations: [{ invoiceNo, cents: open }],
    excess: cents(0),
  };
}
