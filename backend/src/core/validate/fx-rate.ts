/**
 * Checks one row of the exchange-rate file and turns it into typed values.
 * A pure business rule of the Parse and validate stage: no NestJS, no
 * database.
 */

import { parseRate, type RateE4 } from '../money.js';
import { parseDate, type IsoDate } from '../parse/date.js';
import { rejected, text, type Validated } from './issue.js';

/** The exchange rate of one currency on one day. */
export interface FxRateRecord {
  rateDate: IsoDate;
  currency: string;
  /** Units of the currency per 1 EUR, in ten-thousandths. */
  rate: RateE4;
}

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Checks one row of the exchange-rate file. Rejected if unreadable: a
 * guessed rate would convert a whole day wrongly.
 *
 * @param fields The row by column name: `date`, `currency`, `rate`.
 * @returns The rate, or a rejection: 'date_invalid', 'currency_invalid' or
 *   'rate_invalid'.
 */
export function validateFxRate(
  fields: Record<string, unknown>,
): Validated<FxRateRecord> {
  const date = parseDate(text(fields, 'date') ?? '');
  if (!date.ok) {
    return rejected('date_invalid', 'date');
  }
  const currency = text(fields, 'currency');
  if (currency === null || !CURRENCY.test(currency)) {
    return rejected('currency_invalid', 'currency');
  }
  const rate = parseRate(text(fields, 'rate') ?? '');
  if (!rate.ok) {
    return rejected('rate_invalid', 'rate');
  }
  return {
    ok: true,
    value: { rateDate: date.value, currency, rate: rate.value },
    findings: [],
  };
}
