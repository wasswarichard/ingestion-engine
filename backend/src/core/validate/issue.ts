// error: the row is rejected. warning: loaded, needs attention.
// info: worth knowing.
export type Severity = 'info' | 'warning' | 'error';

export interface Finding {
  // A stable code; the wording belongs to the interface.
  code: string;
  severity: Severity;
  // Which field or other record. Never the offending value itself.
  detail: Record<string, string>;
}

export function finding(
  severity: Severity,
  code: string,
  detail: Record<string, string> = {},
): Finding {
  return { code, severity, detail };
}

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
