import { validateFxRate } from './fx-rate.js';

describe('validateFxRate', () => {
  it.each([
    [
      { date: '2026-01-01', currency: 'USD', rate: '1.0889' },
      '2026-01-01',
      10889,
    ],
    [
      { date: '17.03.2026', currency: 'USD', rate: '1.09' },
      '2026-03-17',
      10900,
    ],
    [
      { date: ' 2026-01-01 ', currency: ' CHF ', rate: ' 0.95 ' },
      '2026-01-01',
      9500,
    ],
  ])('reads %j', (fields, rateDate, rate) => {
    expect(validateFxRate(fields)).toEqual({
      ok: true,
      value: { rateDate, currency: fields.currency.trim(), rate },
      findings: [],
    });
  });

  it.each([
    [{ date: '', currency: 'USD', rate: '1.0889' }, 'date_invalid', 'date'],
    [{ currency: 'USD', rate: '1.0889' }, 'date_invalid', 'date'],
    [
      { date: '2026-02-30', currency: 'USD', rate: '1.0889' },
      'date_invalid',
      'date',
    ],
    [
      { date: 'today', currency: 'USD', rate: '1.0889' },
      'date_invalid',
      'date',
    ],
    [
      { date: '2026-01-01', currency: '', rate: '1.0889' },
      'currency_invalid',
      'currency',
    ],
    [{ date: '2026-01-01', rate: '1.0889' }, 'currency_invalid', 'currency'],
    [
      { date: '2026-01-01', currency: 'usd', rate: '1.0889' },
      'currency_invalid',
      'currency',
    ],
    [
      { date: '2026-01-01', currency: 'US', rate: '1.0889' },
      'currency_invalid',
      'currency',
    ],
    [
      { date: '2026-01-01', currency: 'USDX', rate: '1.0889' },
      'currency_invalid',
      'currency',
    ],
    [
      { date: '2026-01-01', currency: '$', rate: '1.0889' },
      'currency_invalid',
      'currency',
    ],
    [{ date: '2026-01-01', currency: 'USD', rate: '' }, 'rate_invalid', 'rate'],
    [{ date: '2026-01-01', currency: 'USD' }, 'rate_invalid', 'rate'],
    [
      { date: '2026-01-01', currency: 'USD', rate: '0' },
      'rate_invalid',
      'rate',
    ],
    [
      { date: '2026-01-01', currency: 'USD', rate: '1,0889' },
      'rate_invalid',
      'rate',
    ],
    [
      { date: '2026-01-01', currency: 'USD', rate: '-1.0889' },
      'rate_invalid',
      'rate',
    ],
  ])('rejects %j as %s', (fields, reason, field) => {
    expect(validateFxRate(fields)).toEqual({
      ok: false,
      reason,
      findings: [{ code: reason, severity: 'error', detail: { field } }],
    });
  });
});
