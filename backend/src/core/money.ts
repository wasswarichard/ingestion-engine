import { failed, ok, type Parsed } from './parse/parsed.js';

// A whole number of cents, never a fraction: 0.1 + 0.2 is not 0.3 in floating
// point, 10 + 20 is always 30. The brand makes the compiler refuse a plain
// number; cents() is the only way to make one.
export type Cents = number & { readonly __brand: 'Cents' };

export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`not a whole number of cents: ${value}`);
  }
  return value as Cents;
}

// Ten-thousandths: 1.0889 USD per EUR is 10889.
export type RateE4 = number & { readonly __brand: 'RateE4' };

const RATE_SCALE = 10_000;

// 13 digits of euros still fit below Number.MAX_SAFE_INTEGER in cents.
const MAX_WHOLE_DIGITS = 13;

function toCents(negative: boolean, whole: string, fraction: string): Cents {
  const value = Number(whole) * 100 + Number(fraction);
  return cents(negative ? -value : value);
}

// "7.912,86": dots group thousands, a comma precedes exactly two decimals.
// Anything else is refused, not interpreted.
const GERMAN_AMOUNT = /^(-?)(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/;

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

// "4735.55": exactly two decimals, no grouping.
const POINT_AMOUNT = /^(-?)(\d+)\.(\d{2})$/;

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

// The rate is units of the currency per 1 EUR, so EUR = foreign / rate.
export function convertToEur(amount: Cents, rate: RateE4): Cents {
  return divideRounded(amount, RATE_SCALE, rate);
}

// `part` of `whole`, of an amount: what a part payment settles.
export function shareOf(amount: Cents, part: Cents, whole: Cents): Cents {
  return divideRounded(amount, part, whole);
}

export function vatOn(net: Cents, ratePercent: number): Cents {
  return divideRounded(net, ratePercent, 100);
}
