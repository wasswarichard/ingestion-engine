import { failed, ok, type Parsed } from './parsed.js';

// A calendar date as text, "2026-03-17". Dates in the books have no time
// and no time zone, so they are never turned into a JavaScript Date, which
// has both and would shift a date across midnight on the wrong machine.
// Written this way, dates also sort and compare correctly as plain text.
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

// Reads a date in either format the export uses: German "17.03.2026" or
// ISO "2026-03-17". Both appear in the same column of the same file, so
// the format is recognised per value. Which format a row used is not part
// of what the row says: both spellings give the same IsoDate.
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
