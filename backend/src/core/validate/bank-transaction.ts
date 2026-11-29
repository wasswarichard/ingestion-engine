/**
 * Checks one transaction of the bank statement and turns it into typed
 * values. A pure business rule of the Parse and validate stage: no NestJS,
 * no database.
 */

import { parsePointAmount, type Cents } from '../money.js';
import { parseDate, type IsoDate } from '../parse/date.js';
import {
  finding,
  rejected,
  text,
  type Finding,
  type Validated,
} from './issue.js';

/**
 * One transaction of the bank statement. The counterparty's name and
 * account and the reference are null when the statement leaves them out.
 */
export interface BankTransactionRecord {
  /** The statement's own id of the transaction. */
  txId: string;
  bookingDate: IsoDate;
  valueDate: IsoDate;
  /** In cents of `currency`. Above zero: received. Below zero: paid. */
  amount: Cents;
  /** Three capital letters; not checked against a list of currencies. */
  currency: string;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  reference: string | null;
}

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Checks one transaction of the bank statement. A missing reference or
 * counterparty is not a reason to reject: such a transaction is loaded and
 * waits for a decision.
 *
 * @param fields The transaction by the statement's field names.
 * @returns The transaction, or a rejection when its id, a date, the amount
 *   or the currency cannot be read, or the amount is zero. A value date
 *   before the booking date is reported as a warning.
 */
export function validateBankTransaction(
  fields: Record<string, unknown>,
): Validated<BankTransactionRecord> {
  const txId = text(fields, 'id');
  if (txId === null) {
    return rejected('transaction_id_missing', 'id');
  }
  const bookingDate = parseDate(text(fields, 'booking_date') ?? '');
  if (!bookingDate.ok) {
    return rejected('booking_date_invalid', 'booking_date');
  }
  const valueDate = parseDate(text(fields, 'value_date') ?? '');
  if (!valueDate.ok) {
    return rejected('value_date_invalid', 'value_date');
  }
  const amount = parsePointAmount(text(fields, 'amount') ?? '');
  if (!amount.ok) {
    return rejected('amount_invalid', 'amount');
  }
  if (amount.value === 0) {
    return rejected('amount_zero', 'amount');
  }
  const currency = text(fields, 'currency');
  if (currency === null || !CURRENCY.test(currency)) {
    return rejected('currency_invalid', 'currency');
  }

  const findings: Finding[] = [];
  if (valueDate.value < bookingDate.value) {
    findings.push(
      finding('warning', 'value_before_booking_date', { field: 'value_date' }),
    );
  }
  return {
    ok: true,
    value: {
      txId,
      bookingDate: bookingDate.value,
      valueDate: valueDate.value,
      amount: amount.value,
      currency,
      counterpartyName: text(fields, 'counterparty_name'),
      counterpartyIban: text(fields, 'counterparty_iban'),
      reference: text(fields, 'reference'),
    },
    findings,
  };
}
