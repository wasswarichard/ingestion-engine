/**
 * The shared vocabulary of validation: what was noticed about a row, how
 * serious it is, and whether the row is loaded or rejected. Used by every
 * validator in the core layer, which has no NestJS and no database.
 */

/**
 * How serious a finding is. `error`: the row is rejected. `warning`: the
 * row is loaded and needs attention. `info`: worth knowing.
 */
export type Severity = 'info' | 'warning' | 'error';

/** Something noticed about a row while it was checked. */
export interface Finding {
  /** A stable code; the wording belongs to the user interface. */
  code: string;
  severity: Severity;
  /** Which field or other record. Never the offending value itself. */
  detail: Record<string, string>;
}

/**
 * Records something noticed about a row.
 *
 * @param detail Which field or other record; never the offending value.
 */
export function finding(
  severity: Severity,
  code: string,
  detail: Record<string, string> = {},
): Finding {
  return { code, severity, detail };
}

/**
 * The outcome of checking one row: the typed record with what was noticed,
 * or a rejection. `reason` is the code of the error that rejected the row.
 */
export type Validated<T> =
  | { ok: true; value: T; findings: Finding[] }
  | { ok: false; reason: string; findings: Finding[] };

/**
 * Rejects a row. The result carries one error finding with the same code,
 * naming the field.
 */
export function rejected(code: string, field: string): Validated<never> {
  return {
    ok: false,
    reason: code,
    findings: [finding('error', code, { field })],
  };
}

/**
 * Reads one column of a row as text without surrounding spaces.
 *
 * @returns Null when the column is absent, is not text or is blank.
 * @example
 * text({ name: '  Muster GmbH ' }, 'name') // 'Muster GmbH'
 */
export function text(
  fields: Record<string, unknown>,
  column: string,
): string | null {
  const value = fields[column];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
