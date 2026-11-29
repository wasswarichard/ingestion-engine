import { failed, ok, type Parsed } from './parse/parsed.js';

// Money is a whole number of cents. No amount is ever held as a fraction,
// so no amount can pick up a binary rounding error (0.1 + 0.2 is not 0.3
// in floating point; 10 + 20 is always 30).
//
// The brand makes the compiler refuse a plain number where cents are
// expected. A value becomes Cents only through cents() below, which checks
// that it is a whole number JavaScript can represent exactly.
export type Cents = number & { readonly __brand: 'Cents' };

export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`not a whole number of cents: ${value}`);
  }
  return value as Cents;
}

// An exchange rate as a whole number of ten-thousandths: 1.0889 USD per
// EUR is 10889. The export quotes rates with four decimals.
export type RateE4 = number & { readonly __brand: 'RateE4' };

const RATE_SCALE = 10_000;

// The largest number of digits before the decimal separator that still
// fits: 13 digits of euros are at most 9,999,999,999,999.99, below the
// largest whole number JavaScript represents exactly (about 9.0e15 cents).
const MAX_WHOLE_DIGITS = 13;

function toCents(negative: boolean, whole: string, fraction: string): Cents {
  const value = Number(whole) * 100 + Number(fraction);
  return cents(negative ? -value : value);
}

// German format as the invoice files use it: "7.912,86", "912,86", "0,00",
// "-1.693,69". A dot groups thousands, a comma precedes exactly two
// decimals. Anything else is refused, not interpreted.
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

// Point format as the bank file uses it: "4735.55", "-10.74". Exactly two
// decimals, no grouping.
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

// A rate as the rate file writes it: "1.0889", "1.09", "1". Up to four
// decimals. A rate must be above zero: it is divided by.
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

// A VAT rate as the invoice files write it: a whole percentage, "19".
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

// Divides one whole number of cents by another quantity and rounds the
// result to a whole number of cents. This is the only place in the system
// where an amount is rounded: to the nearest cent, a half going away from
// zero, so that a credit note is the exact mirror image of its invoice.
//
// The arithmetic is done on BigInt whole numbers: the intermediate product
// can have more digits than a JavaScript number holds exactly.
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

// Converts an amount in a foreign currency to EUR cents. The rate says how
// many units of the foreign currency one euro buys, so EUR = foreign / rate.
export function convertToEur(amount: Cents, rate: RateE4): Cents {
  return divideRounded(amount, RATE_SCALE, rate);
}

// The VAT on a net amount at a whole percentage, to the cent.
export function vatOn(net: Cents, ratePercent: number): Cents {
  return divideRounded(net, ratePercent, 100);
}
