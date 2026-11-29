import type { Cents } from '../money.js';
import type { PaymentPlan } from '../matching/payment.js';
import { PAYABLES, RECEIVABLES } from './invoice.js';

// PAY-IN: debit bank, credit receivables per invoice. PAY-OUT: debit
// payables per invoice, credit bank. PAY-OVER: the excess goes to the
// partner without an invoice. FEE: debit bank charges, credit bank.

const BANK = '1800';
const BANK_CHARGES = '6855';

export interface PaymentLine {
  account: string;
  side: 'debit' | 'credit';
  cents: Cents;
  // Null on the bank and fee lines, and on the line that carries an excess.
  invoiceNo: string | null;
  openItem: boolean;
}

export type PaymentPosting =
  | { kind: 'post'; ruleId: string; lines: PaymentLine[] }
  | { kind: 'hold'; reason: string; detail: Record<string, string> };

export function planPaymentPosting(
  amount: Cents,
  plan: Exclude<PaymentPlan, { kind: 'hold' }>,
  accountExists: (account: string) => boolean,
): PaymentPosting {
  const total = Math.abs(amount) as Cents;
  const received = amount > 0;
  const bankLine: PaymentLine = {
    account: BANK,
    side: received ? 'debit' : 'credit',
    cents: total,
    invoiceNo: null,
    openItem: false,
  };
  const otherSide = received ? 'credit' : 'debit';

  let ruleId: string;
  const lines: PaymentLine[] = [bankLine];
  if (plan.kind === 'fee') {
    ruleId = 'FEE';
    lines.push({
      account: BANK_CHARGES,
      side: otherSide,
      cents: total,
      invoiceNo: null,
      openItem: false,
    });
  } else {
    const openItems = received ? RECEIVABLES : PAYABLES;
    ruleId = plan.excess > 0 ? 'PAY-OVER' : received ? 'PAY-IN' : 'PAY-OUT';
    for (const allocation of plan.allocations) {
      lines.push({
        account: openItems,
        side: otherSide,
        cents: allocation.cents,
        invoiceNo: allocation.invoiceNo,
        openItem: true,
      });
    }
    if (plan.excess > 0) {
      lines.push({
        account: openItems,
        side: otherSide,
        cents: plan.excess,
        invoiceNo: null,
        openItem: true,
      });
    }
  }

  const missing = lines.find((line) => !accountExists(line.account));
  if (missing !== undefined) {
    return {
      kind: 'hold',
      reason: 'account_not_in_chart',
      detail: { account: missing.account },
    };
  }
  return { kind: 'post', ruleId, lines };
}
