/**
 * The result of reading one value from the export's text: the value, or the
 * reason it could not be read. Shared by every parser in the core layer,
 * which has no NestJS and no database.
 */

/**
 * Why a value could not be read. No parser throws on bad input: a bad value
 * is data, recorded against its row.
 */
export type ParseFailure =
  | 'empty'
  | 'not_a_date'
  | 'impossible_date'
  | 'not_an_amount'
  | 'amount_too_large'
  | 'not_a_rate'
  | 'rate_not_positive'
  | 'not_a_percentage';

/** A value read from text, or the reason it could not be read. */
export type Parsed<T> =
  { ok: true; value: T } | { ok: false; reason: ParseFailure };

/** Reports a value that was read. */
export function ok<T>(value: T): Parsed<T> {
  return { ok: true, value };
}

/** Reports that a value could not be read, with the reason. */
export function failed(reason: ParseFailure): Parsed<never> {
  return { ok: false, reason };
}
