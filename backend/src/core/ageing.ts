/**
 * How long an open item is overdue, as the bucket a finance lead reads it
 * in. A pure rule: no database, no clock.
 */

/** The age groups of an open item, from not yet due to very late. */
export const AGEING_BUCKETS = [
  'not_due',
  '1_30',
  '31_60',
  '61_90',
  'over_90',
] as const;

/** One of the age groups. */
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

/**
 * Puts an open item into its age group.
 *
 * @param daysOverdue Days from the due date to the day the report is for;
 *   zero or less when it is not due yet, null for an amount with no due
 *   date (a credit that belongs to no invoice).
 * @example
 * ageingBucket(31) // '31_60'
 */
export function ageingBucket(daysOverdue: number | null): AgeingBucket {
  if (daysOverdue === null || daysOverdue <= 0) {
    return 'not_due';
  }
  if (daysOverdue <= 30) {
    return '1_30';
  }
  if (daysOverdue <= 60) {
    return '31_60';
  }
  return daysOverdue <= 90 ? '61_90' : 'over_90';
}
