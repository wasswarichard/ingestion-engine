// A finding about one source row.
//
//   error    the row cannot be used and is rejected
//   warning  the row is loaded, but something in it needs attention
//   info     worth knowing, nothing to do
export type Severity = 'info' | 'warning' | 'error';

export interface Finding {
  // A stable code; the wording shown to the user belongs to the interface.
  code: string;
  severity: Severity;
  // What is needed to explain the finding: which field, which other record.
  // Never the offending value itself.
  detail: Record<string, string>;
}

export function finding(
  severity: Severity,
  code: string,
  detail: Record<string, string> = {},
): Finding {
  return { code, severity, detail };
}

// The result of validating one row: the typed record with what was noticed
// about it, or the reason the row cannot be used.
export type Validated<T> =
  | { ok: true; value: T; findings: Finding[] }
  | { ok: false; reason: string; findings: Finding[] };

export function rejected(code: string, field: string): Validated<never> {
  return {
    ok: false,
    reason: code,
    findings: [finding('error', code, { field })],
  };
}

// The value of a column as text: trimmed, and null when empty or absent.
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
