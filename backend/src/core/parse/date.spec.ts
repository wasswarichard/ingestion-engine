import { parseDate } from './date.js';

describe('parseDate', () => {
  it.each([
    ['17.03.2026', '2026-03-17'],
    ['01.05.2026', '2026-05-01'],
    ['31.12.2025', '2025-12-31'],
    ['2026-05-06', '2026-05-06'],
    ['2026-01-01', '2026-01-01'],
    ['  17.03.2026 ', '2026-03-17'],
    // Month lengths.
    ['31.01.2026', '2026-01-31'],
    ['30.04.2026', '2026-04-30'],
    ['28.02.2026', '2026-02-28'],
    // Leap years: divisible by 4, but a century only when divisible by 400.
    ['29.02.2024', '2024-02-29'],
    ['29.02.2000', '2000-02-29'],
    ['2024-02-29', '2024-02-29'],
  ])('reads %s as %s', (text, expected) => {
    expect(parseDate(text)).toEqual({ ok: true, value: expected });
  });

  it('gives the same date for both spellings', () => {
    expect(parseDate('05.05.2026')).toEqual(parseDate('2026-05-05'));
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['17.3.2026', 'not_a_date'],
    ['7.03.2026', 'not_a_date'],
    ['17.03.26', 'not_a_date'],
    ['17/03/2026', 'not_a_date'],
    ['03/17/2026', 'not_a_date'],
    ['2026-3-17', 'not_a_date'],
    ['2026/03/17', 'not_a_date'],
    ['20260317', 'not_a_date'],
    ['2026-03-17T00:00:00Z', 'not_a_date'],
    ['17.03.2026 10:00', 'not_a_date'],
    ['x17.03.2026', 'not_a_date'],
    ['x2026-03-17', 'not_a_date'],
    ['yesterday', 'not_a_date'],
    ['n/a', 'not_a_date'],
    ['00.03.2026', 'impossible_date'],
    ['32.01.2026', 'impossible_date'],
    ['31.04.2026', 'impossible_date'],
    ['31.06.2026', 'impossible_date'],
    ['31.09.2026', 'impossible_date'],
    ['31.11.2026', 'impossible_date'],
    ['30.02.2026', 'impossible_date'],
    ['29.02.2026', 'impossible_date'],
    ['29.02.1900', 'impossible_date'],
    ['17.00.2026', 'impossible_date'],
    ['17.13.2026', 'impossible_date'],
    ['2026-13-01', 'impossible_date'],
    ['2026-00-10', 'impossible_date'],
    ['2026-02-30', 'impossible_date'],
    ['2026-04-31', 'impossible_date'],
    ['2026-01-00', 'impossible_date'],
  ])('refuses %s as %s', (text, reason) => {
    expect(parseDate(text)).toEqual({ ok: false, reason });
  });

  it('gives dates that sort correctly as text', () => {
    const dates = ['01.12.2026', '2026-02-15', '31.01.2026'].map((text) => {
      const parsed = parseDate(text);
      return parsed.ok ? parsed.value : '';
    });

    expect([...dates].sort()).toEqual([
      '2026-01-31',
      '2026-02-15',
      '2026-12-01',
    ]);
  });
});
