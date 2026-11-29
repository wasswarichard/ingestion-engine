// The result of reading one value from the export: the value, or the reason
// it could not be read. Nothing in core throws on bad input; a bad value is
// data, to be recorded against its row and shown to the finance lead.
export type ParseFailure =
  | 'empty'
  | 'not_a_date'
  | 'impossible_date'
  | 'not_an_amount'
  | 'amount_too_large'
  | 'not_a_rate'
  | 'rate_not_positive'
  | 'not_a_percentage';

export type Parsed<T> =
  { ok: true; value: T } | { ok: false; reason: ParseFailure };

export function ok<T>(value: T): Parsed<T> {
  return { ok: true, value };
}

export function failed(reason: ParseFailure): Parsed<never> {
  return { ok: false, reason };
}
