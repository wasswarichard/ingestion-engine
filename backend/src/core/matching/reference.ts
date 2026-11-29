// Outgoing numbers also appear without their first hyphen ("RE2026-00277")
// and inside a sentence; both are read as the number.
const OUTGOING = /\bRE-?(\d{4})-(\d{5})\b/g;
const INCOMING = /\bER-(L\d{5})-(\d{5})\b/g;

export interface ReferencedInvoices {
  numbers: string[];
  // True when the reference is nothing but one number, written correctly.
  exact: boolean;
}

export function referencedInvoices(
  reference: string | null,
): ReferencedInvoices {
  const text = reference ?? '';
  const found: { at: number; number: string }[] = [];
  for (const match of text.matchAll(OUTGOING)) {
    found.push({ at: match.index, number: `RE-${match[1]}-${match[2]}` });
  }
  for (const match of text.matchAll(INCOMING)) {
    found.push({ at: match.index, number: `ER-${match[1]}-${match[2]}` });
  }
  found.sort((a, b) => a.at - b.at);
  const numbers = [...new Set(found.map((item) => item.number))];
  return {
    numbers,
    exact: numbers.length === 1 && text.trim() === numbers[0],
  };
}
