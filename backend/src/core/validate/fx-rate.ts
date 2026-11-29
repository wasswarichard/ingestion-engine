import { parseRate, type RateE4 } from '../money.js';
import { parseDate, type IsoDate } from '../parse/date.js';
import { rejected, text, type Validated } from './issue.js';

export interface FxRateRecord {
  rateDate: IsoDate;
  currency: string;
  rate: RateE4;
}

const CURRENCY = /^[A-Z]{3}$/;

// Checks one row of the rate file. A rate that cannot be read is rejected:
// a guessed rate would convert every invoice of that day wrongly.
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
