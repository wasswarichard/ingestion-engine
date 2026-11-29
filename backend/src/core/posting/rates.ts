import type { RateE4 } from '../money.js';
import type { IsoDate } from '../parse/date.js';
import type { RateOfDay } from './invoice.js';

export interface KnownRate {
  rateDate: IsoDate;
  currency: string;
  rate: RateE4;
}

// The last rate on or before the day: weekends and holidays have none.
// The day the rate is of is returned too, so the booking can show it.
export function rateLookup(
  rates: KnownRate[],
): (currency: string, date: IsoDate) => RateOfDay | undefined {
  // Per currency, newest first. ISO dates sort correctly as text.
  const byCurrency = new Map<string, KnownRate[]>();
  for (const rate of rates) {
    const list = byCurrency.get(rate.currency) ?? [];
    list.push(rate);
    byCurrency.set(rate.currency, list);
  }
  for (const list of byCurrency.values()) {
    list.sort((a, b) => (a.rateDate < b.rateDate ? 1 : -1));
  }
  return (currency, date) => {
    const found = byCurrency
      .get(currency)
      ?.find((candidate) => candidate.rateDate <= date);
    return found === undefined
      ? undefined
      : { rate: found.rate, rateDate: found.rateDate };
  };
}
