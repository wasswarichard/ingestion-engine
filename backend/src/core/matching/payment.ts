/**
 * Decides what a bank transaction pays: named invoices, a bank fee, a
 * partner's account, or nothing until the finance lead decides. These are
 * the matching rules of docs/design.md section 6, used by the Match stage.
 * Pure business rules: no NestJS, no database.
 */

import { cents, type Cents } from '../money.js';
import type { InvoiceDirection } from '../validate/invoice.js';
import type { PartnerType } from '../validate/partner.js';
import { referencedInvoices } from './reference.js';

const BOOK_CURRENCY = 'EUR';
const FEE_REFERENCES = ['Kontoführung'];

/** A bank transaction, as far as matching needs it. */
export interface PaymentToMatch {
  /** In cents of `currency`. Above zero: received. Below zero: paid. */
  amount: Cents;
  currency: string;
  /** The statement's free text; null when it has none. */
  reference: string | null;
  /** Null when the statement names no counterparty account. */
  counterpartyIban: string | null;
}

/** What the finance lead has decided so far that matching depends on. */
export interface MatchingAnswers {
  /** Whether payments in a foreign currency can be booked. */
  foreignCurrency: boolean;
  /**
   * Whether the partner this payment was assigned to is a customer or a
   * supplier. Null while a payment without an invoice number is unassigned.
   */
  onAccount: PartnerType | null;
}

/** An invoice, as far as matching a payment to it needs. */
export interface InvoiceToPay {
  direction: InvoiceDirection;
  currency: string;
  /** Its amount less what earlier payments covered, in its own currency. */
  open: Cents;
  /** False while the invoice itself waits for a decision. */
  booked: boolean;
}

/**
 * What a bank transaction turns out to be.
 *
 * - `match`: it pays the invoices in `allocations`, each with the cents that
 *   go to it; `excess` is what was paid beyond the open amount. Both are
 *   above or equal to zero, in the payment's currency. `ruleId` is the
 *   matching rule: M-EXACT, M-NORM, M-SUM, M-PART or M-OVER.
 * - `fee`: the bank's own charge.
 * - `on_account`: not for an invoice; it goes to the partner's account as
 *   it is.
 * - `hold`: it waits. `reason` is a stable code; `detail` names the invoice
 *   number or currency concerned.
 */
export type PaymentPlan =
  | {
      kind: 'match';
      ruleId: string;
      allocations: { invoiceNo: string; cents: Cents }[];
      excess: Cents;
    }
  | { kind: 'fee' }
  | { kind: 'on_account'; partnerType: PartnerType }
  | { kind: 'hold'; reason: string; detail: Record<string, string> };

function hold(
  reason: string,
  detail: Record<string, string> = {},
): PaymentPlan {
  return { kind: 'hold', reason, detail };
}

/**
 * The reasons a payment waits that only the finance lead can resolve, by
 * saying whose payment it is: it names no invoice, or what it names cannot
 * be paid by it. Every other reason resolves itself or needs the export.
 */
export const ASSIGNABLE_REASONS = [
  'no_invoice_reference',
  'unknown_invoice',
  'direction_does_not_fit',
  'currency_differs',
  'nothing_open_on_invoice',
  'amounts_do_not_add_up',
];

/**
 * Decides what a bank transaction pays. It is matched only by the invoice
 * numbers its reference names. A payment is never assigned to the nearest
 * invoice, and a lower payment is never treated as a discount.
 *
 * @param invoiceByNo Looks an invoice up by its number; undefined when
 *   there is no such invoice.
 * @returns A match when every named invoice is known, fits the payment's
 *   direction and currency, is booked and has something open, and, for
 *   several invoices, the payment equals the sum of what is open. Otherwise
 *   a fee, a hold with its reason, or, when the finance lead has said whose
 *   payment it is and it cannot be matched, a payment on account.
 */
export function planPayment(
  payment: PaymentToMatch,
  invoiceByNo: (invoiceNo: string) => InvoiceToPay | undefined,
  answers: MatchingAnswers,
): PaymentPlan {
  const plan = matchByReference(payment, invoiceByNo, answers);
  if (
    plan.kind !== 'hold' ||
    answers.onAccount === null ||
    !ASSIGNABLE_REASONS.includes(plan.reason)
  ) {
    return plan;
  }
  if (payment.currency !== BOOK_CURRENCY && !answers.foreignCurrency) {
    return hold('foreign_currency_payment', { currency: payment.currency });
  }
  return { kind: 'on_account', partnerType: answers.onAccount };
}

function matchByReference(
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
    return isFee ? { kind: 'fee' } : hold('no_invoice_reference');
  }
  if (payment.currency !== BOOK_CURRENCY && !answers.foreignCurrency) {
    // Where the exchange-rate difference goes is not decided yet.
    return hold('foreign_currency_payment', { currency: payment.currency });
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
