/**
 * Finds the invoice numbers that a payment's reference text names. The
 * first step of matching a bank transaction to invoices; a pure business
 * rule: no NestJS, no database.
 */

// Outgoing numbers also appear without their first hyphen ("RE2030-00001")
// and inside a sentence; both are read as the number.
const OUTGOING = /\bRE-?(\d{4})-(\d{5})\b/g;
const INCOMING = /\bER-(L\d{5})-(\d{5})\b/g;

/** The invoice numbers found in a payment's reference. */
export interface ReferencedInvoices {
  /** In the invoices' own spelling, each once, in the order they appear. */
  numbers: string[];
  /** True when the reference is nothing but one number, written correctly. */
  exact: boolean;
}

/**
 * Reads the invoice numbers out of a payment's reference text.
 *
 * @param reference The statement's free text; null gives no numbers.
 * @example
 * referencedInvoices('Zahlung RE2030-00001')
 * // { numbers: ['RE-2030-00001'], exact: false }
 */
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
