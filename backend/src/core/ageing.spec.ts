import { AGEING_BUCKETS, ageingBucket } from './ageing.js';

describe('ageingBucket', () => {
  it.each([
    [-12, 'not_due'],
    [0, 'not_due'],
    [1, '1_30'],
    [30, '1_30'],
    [31, '31_60'],
    [60, '31_60'],
    [61, '61_90'],
    [90, '61_90'],
    [91, 'over_90'],
    [400, 'over_90'],
  ] as const)('puts %i days overdue into %s', (days, bucket) => {
    expect(ageingBucket(days)).toBe(bucket);
  });

  it('counts an amount without a due date as not due', () => {
    expect(ageingBucket(null)).toBe('not_due');
  });

  it('lists the groups from not due to latest', () => {
    expect(AGEING_BUCKETS).toEqual([
      'not_due',
      '1_30',
      '31_60',
      '61_90',
      'over_90',
    ]);
  });
});
