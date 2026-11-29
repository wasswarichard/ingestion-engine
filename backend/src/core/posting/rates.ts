/**
 * Finds the exchange rate that applies on a day. A pure business rule used
 * when invoices and payments in a foreign currency are posted: no NestJS,
 * no database.
 */

import type { RateE4 } from '../money.js';
import type { IsoDate } from '../parse/date.js';
import type { RateOfDay } from './invoice.js';

/** One exchange rate from the rates file. */
export interface KnownRate {
  rateDate: IsoDate;
  currency: string;
  /** Units of the currency per 1 EUR, in ten-thousandths. */
  rate: RateE4;
}

/**
 * Prepares the lookup of a currency's exchange rate for a day: the last
 * rate on or before the day, because weekends and holidays have none. The
 * day the rate is of is returned too, so the booking can show it.
 *
 * @returns A function that gives the rate, or undefined when the currency
 *   has no rate on or before the date.
 */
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
