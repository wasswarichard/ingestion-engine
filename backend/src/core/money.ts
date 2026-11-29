/**
 * Money as whole cents and exchange rates as whole ten-thousandths: reading
 * them from the export's text, converting to EUR, and the one place an
 * amount is rounded. Pure business rules: no NestJS, no database.
 */

import { failed, ok, type Parsed } from './parse/parsed.js';

/**
 * An amount of money as a whole number of cents, never a fraction: 0.1 + 0.2
 * is not 0.3 in floating point, 10 + 20 is always 30. The brand makes the
 * compiler refuse a plain number; `cents()` is the only way to make one.
 */
export type Cents = number & { readonly __brand: 'Cents' };

/**
 * Marks a number as an amount in cents.
 *
 * @throws RangeError when the value is not a whole number that a number
 *   holds exactly.
 * @example
 * cents(1250) // 12.50 in the amount's currency
 */
export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`not a whole number of cents: ${value}`);
  }
  return value as Cents;
}

/**
 * An exchange rate in ten-thousandths of the foreign currency per 1 EUR: a
 * rate of 1.2345 is 12345.
 */
export type RateE4 = number & { readonly __brand: 'RateE4' };

const RATE_SCALE = 10_000;

// 13 digits of euros still fit below Number.MAX_SAFE_INTEGER in cents.
const MAX_WHOLE_DIGITS = 13;

function toCents(negative: boolean, whole: string, fraction: string): Cents {
  const value = Number(whole) * 100 + Number(fraction);
  return cents(negative ? -value : value);
}

// "1.234,56": dots group thousands, a comma precedes exactly two decimals.
// Anything else is refused, not interpreted.
const GERMAN_AMOUNT = /^(-?)(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/;

/**
 * Reads an amount written the German way, as in the invoice file, into
 * cents.
 *
 * @returns The cents, or why not: 'empty', 'not_an_amount' or
 *   'amount_too_large' (more than 13 digits before the comma).
 * @example
 * parseGermanAmount('1.234,56') // { ok: true, value: 123456 }
 * parseGermanAmount('1234.56') // { ok: false, reason: 'not_an_amount' }
 */
export function parseGermanAmount(text: string): Parsed<Cents> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return failed('empty');
  }
  const match = GERMAN_AMOUNT.exec(trimmed);
  if (match === null) {
    return failed('not_an_amount');
  }
  const whole = match[2].replaceAll('.', '');
  if (whole.length > MAX_WHOLE_DIGITS) {
    return failed('amount_too_large');
  }
  return ok(toCents(match[1] === '-', whole, match[3]));
}

// "1234.56": exactly two decimals, no grouping.
const POINT_AMOUNT = /^(-?)(\d+)\.(\d{2})$/;

/**
 * Reads an amount written with a decimal point, as in the bank statement,
 * into cents.
 *
 * @returns The cents, or why not: 'empty', 'not_an_amount' or
 *   'amount_too_large' (more than 13 digits before the point).
 * @example
 * parsePointAmount('-1234.50') // { ok: true, value: -123450 }
 */
export function parsePointAmount(text: string): Parsed<Cents> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return failed('empty');
  }
  const match = POINT_AMOUNT.exec(trimmed);
  if (match === null) {
    return failed('not_an_amount');
  }
  if (match[2].length > MAX_WHOLE_DIGITS) {
    return failed('amount_too_large');
  }
  return ok(toCents(match[1] === '-', match[2], match[3]));
}

// Up to four decimals. Above zero: it is divided by.
const RATE = /^(\d{1,6})(?:\.(\d{1,4}))?$/;

/**
 * Reads an exchange rate with up to four decimals.
 *
 * @returns The rate in ten-thousandths, or why not: 'empty', 'not_a_rate'
 *   or 'rate_not_positive' (zero).
 * @example
 * parseRate('1.2') // { ok: true, value: 12000 }
 */
export function parseRate(text: string): Parsed<RateE4> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return failed('empty');
  }
  const match = RATE.exec(trimmed);
  if (match === null) {
    return failed('not_a_rate');
  }
  const fraction = (match[2] ?? '').padEnd(4, '0');
  const value = Number(match[1]) * RATE_SCALE + Number(fraction);
  if (value === 0) {
    return failed('rate_not_positive');
  }
  return ok(value as RateE4);
}

const PERCENTAGE = /^\d{1,3}$/;

/**
 * Reads a VAT rate written as a whole percentage from 0 to 100.
 *
 * @returns The percentage, or why not: 'empty' or 'not_a_percentage'.
 * @example
 * parsePercentage('19') // { ok: true, value: 19 }
 */
export function parsePercentage(text: string): Parsed<number> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return failed('empty');
  }
  if (!PERCENTAGE.test(trimmed) || Number(trimmed) > 100) {
    return failed('not_a_percentage');
  }
  return ok(Number(trimmed));
}

// The only place an amount is rounded: to the nearest cent, a half away from
// zero, so a credit note mirrors its invoice. BigInt, because the
// intermediate product can exceed what a number holds exactly.
function divideRounded(
  amount: Cents,
  multiplier: number,
  divisor: number,
): Cents {
  const negative = amount < 0;
  const numerator = BigInt(Math.abs(amount)) * BigInt(multiplier);
  const denominator = BigInt(divisor);
  // floor((2a + b) / 2b) is a / b rounded to the nearest whole number,
  // with a half rounded up.
  const rounded = (2n * numerator + denominator) / (2n * denominator);
  return cents(Number(negative ? -rounded : rounded));
}

/**
 * Converts an amount in a foreign currency into EUR cents, rounded to the
 * nearest cent with a half away from zero. The rate is units of the
 * currency per 1 EUR, so EUR = foreign / rate.
 *
 * @example
 * convertToEur(cents(10000), 12500 as RateE4) // 8000
 */
export function convertToEur(amount: Cents, rate: RateE4): Cents {
  return divideRounded(amount, RATE_SCALE, rate);
}

/**
 * Gives the share of an amount that a part payment settles:
 * `amount × part / whole`, rounded to the nearest cent with a half away
 * from zero.
 *
 * @throws RangeError when `whole` is zero.
 * @example
 * shareOf(cents(9000), cents(2500), cents(10000)) // 2250
 */
export function shareOf(amount: Cents, part: Cents, whole: Cents): Cents {
  return divideRounded(amount, part, whole);
}

/**
 * Calculates the VAT on a net amount, rounded to the nearest cent with a
 * half away from zero.
 *
 * @param ratePercent The VAT rate as a whole percentage, such as 19.
 * @example
 * vatOn(cents(1050), 19) // 200, from 199.5
 */
export function vatOn(net: Cents, ratePercent: number): Cents {
  return divideRounded(net, ratePercent, 100);
}
