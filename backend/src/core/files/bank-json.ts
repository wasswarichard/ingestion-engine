// Splits the bank statement into its transactions, keeping for each the
// line it starts on and its original text.
//
// JSON.parse gives the values but forgets where they stood in the file, and
// "where did this number come from" needs the line. So the text is walked
// once to find where each transaction begins and ends; each piece is then
// parsed on its own.

export interface BankRecord {
  // Line of the file on which the transaction's opening brace stands.
  lineNo: number;
  // The transaction exactly as it stands in the file.
  raw: string;
  // The transaction's fields, parsed from that text.
  fields: Record<string, unknown>;
}

export type BankSplitResult =
  | { ok: true; records: BankRecord[] }
  | {
      ok: false;
      reason: 'not_json' | 'unexpected_shape';
      detail: string;
    };

const TRANSACTIONS_KEY = '"transactions"';

export function splitBankJson(text: string): BankSplitResult {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    return { ok: false, reason: 'not_json', detail: (error as Error).message };
  }
  if (!hasTransactionObjects(document)) {
    return {
      ok: false,
      reason: 'unexpected_shape',
      detail: 'expected an object with a list "transactions" of objects',
    };
  }

  const start = findTransactionsArray(text);
  const records = sliceObjects(text, start);
  // The walk and JSON.parse must agree on how many transactions there are;
  // if they ever do not, the file is refused rather than partly loaded.
  if (records.length !== document.transactions.length) {
    return {
      ok: false,
      reason: 'unexpected_shape',
      detail: `found ${records.length} transactions in the text, the parser found ${document.transactions.length}`,
    };
  }
  return { ok: true, records };
}

function hasTransactionObjects(
  document: unknown,
): document is { transactions: object[] } {
  if (typeof document !== 'object' || document === null) {
    return false;
  }
  const transactions = (document as { transactions?: unknown }).transactions;
  return (
    Array.isArray(transactions) &&
    transactions.every(
      (item) =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    )
  );
}

// The position just after the "[" that opens the top-level "transactions"
// list. The text is known to be valid JSON with that key at the top level;
// the key is looked for outside of strings and at depth 1 only, so the same
// word inside a value or a nested object is not mistaken for it.
function findTransactionsArray(text: string): number {
  let depth = 0;
  let index = 0;
  // No end condition is needed: the key is there, so the loop returns.
  for (;;) {
    const char = text[index];
    if (char === '"') {
      const end = endOfString(text, index);
      const isKey =
        depth === 1 && text.slice(index, end + 1) === TRANSACTIONS_KEY;
      index = end + 1;
      if (isKey) {
        return text.indexOf('[', index) + 1;
      }
      continue;
    }
    if (char === '{' || char === '[') {
      depth += 1;
    } else if (char === '}' || char === ']') {
      depth -= 1;
    }
    index += 1;
  }
}

// The index of the quote that closes the string opening at `start`. A
// backslash makes the next character part of the string, including a quote.
function endOfString(text: string, start: number): number {
  let index = start + 1;
  while (text[index] !== '"') {
    index += text[index] === '\\' ? 2 : 1;
  }
  return index;
}

// Cuts out every object of the list that starts at `start`, up to the "]"
// that closes the list.
function sliceObjects(text: string, start: number): BankRecord[] {
  const records: BankRecord[] = [];
  let lineNo = 1 + countLineBreaks(text, 0, start);
  let depth = 0;
  let objectStart = -1;
  let objectLine = 0;
  let index = start;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') {
      const end = endOfString(text, index);
      lineNo += countLineBreaks(text, index, end);
      index = end + 1;
      continue;
    }
    if (char === '\n') {
      lineNo += 1;
    } else if (char === '{') {
      if (depth === 0) {
        objectStart = index;
        objectLine = lineNo;
      }
      depth += 1;
    } else if (char === '[') {
      // A list inside a transaction.
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        const raw = text.slice(objectStart, index + 1);
        records.push({
          lineNo: objectLine,
          raw,
          fields: JSON.parse(raw) as Record<string, unknown>,
        });
      }
    } else if (char === ']') {
      if (depth === 0) {
        break;
      }
      depth -= 1;
    }
    index += 1;
  }
  return records;
}

function countLineBreaks(text: string, from: number, to: number): number {
  let count = 0;
  for (let index = from; index < to; index += 1) {
    if (text[index] === '\n') {
      count += 1;
    }
  }
  return count;
}
