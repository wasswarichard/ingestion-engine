/**
 * Reads the dates of the export, in German or ISO spelling, into one ISO
 * form. A pure business rule: no NestJS, no database.
 */

import { failed, ok, type Parsed } from './parsed.js';

/**
 * A calendar date as ISO text (YYYY-MM-DD), never a JavaScript Date: a date
 * in the books has no time zone, and ISO text sorts and compares correctly
 * as text.
 */
export type IsoDate = string & { readonly __brand: 'IsoDate' };

const GERMAN_DATE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function build(year: string, month: string, day: string): Parsed<IsoDate> {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    return failed('impossible_date');
  }
  return ok(`${year}-${month}-${day}` as IsoDate);
}

/**
 * Reads a date written as DD.MM.YYYY or as YYYY-MM-DD. Both formats appear
 * in the same column, so the format is recognised per value; both spellings
 * give the same IsoDate.
 *
 * @returns The date, or why not: 'empty', 'not_a_date' (neither format) or
 *   'impossible_date' (a day or month the calendar does not have).
 * @example
 * parseDate('05.03.2030') // { ok: true, value: '2030-03-05' }
 * parseDate('2030-02-30') // { ok: false, reason: 'impossible_date' }
 */
export function parseDate(text: string): Parsed<IsoDate> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return failed('empty');
  }
  const german = GERMAN_DATE.exec(trimmed);
  if (german !== null) {
    return build(german[3], german[2], german[1]);
  }
  const iso = ISO_DATE.exec(trimmed);
  if (iso !== null) {
    return build(iso[1], iso[2], iso[3]);
  }
  return failed('not_a_date');
}
