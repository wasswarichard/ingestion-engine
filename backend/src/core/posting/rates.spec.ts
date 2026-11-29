import type { RateE4 } from '../money.js';
import type { IsoDate } from '../parse/date.js';
import { rateLookup, type KnownRate } from './rates.js';

const rate = (
  rateDate: string,
  value: number,
  currency = 'USD',
): KnownRate => ({
  rateDate: rateDate as IsoDate,
  currency,
  rate: value as RateE4,
});

// Thursday, Friday, then Monday: no rate on the weekend of 4 and 5 April.
const RATES = [
  rate('2026-04-06', 10300),
  rate('2026-04-02', 10100),
  rate('2026-04-03', 10200),
  rate('2026-04-03', 9500, 'CHF'),
];

describe('rateLookup', () => {
  const rateFor = rateLookup(RATES);
  const on = (date: string, currency = 'USD') =>
    rateFor(currency, date as IsoDate);

  it('gives the rate of the day when there is one', () => {
    expect(on('2026-04-03')).toEqual({ rate: 10200, rateDate: '2026-04-03' });
    expect(on('2026-04-06')).toEqual({ rate: 10300, rateDate: '2026-04-06' });
  });

  it.each([['2026-04-04'], ['2026-04-05']])(
    'gives the last rate before %s, a day without one, and says which day it is of',
    (date) => {
      expect(on(date)).toEqual({ rate: 10200, rateDate: '2026-04-03' });
    },
  );

  it('gives the newest rate for a day after the last one', () => {
    expect(on('2026-12-31')).toEqual({ rate: 10300, rateDate: '2026-04-06' });
  });

  it('gives nothing for a day before the first rate', () => {
    expect(on('2026-04-01')).toBeUndefined();
  });

  it('keeps currencies apart', () => {
    expect(on('2026-04-06', 'CHF')).toEqual({
      rate: 9500,
      rateDate: '2026-04-03',
    });
    expect(on('2026-04-02', 'CHF')).toBeUndefined();
  });

  it('gives nothing for a currency without rates', () => {
    expect(on('2026-04-03', 'GBP')).toBeUndefined();
    expect(rateLookup([])('USD', '2026-04-03' as IsoDate)).toBeUndefined();
  });

  it('does not depend on the order the rates are given in', () => {
    const reversed = rateLookup([...RATES].reverse());

    expect(reversed('USD', '2026-04-05' as IsoDate)).toEqual(on('2026-04-05'));
  });
});
