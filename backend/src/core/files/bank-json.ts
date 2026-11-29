/**
 * Splits the bank statement, a JSON file, into its transactions, each with
 * its line number and original text. JSON.parse forgets where a value stood
 * in the file, and traceability needs the line, so the text is walked once
 * to cut out each transaction. A pure rule: no NestJS, no database.
 */

/** One transaction as it stood in the bank file. */
export interface BankRecord {
  /** Line of the file on which the transaction's opening brace stands. */
  lineNo: number;
  /** The transaction's text as in the file, from brace to brace. */
  raw: string;
  /** The same text parsed; the values are not checked yet. */
  fields: Record<string, unknown>;
}

/**
 * The transactions of the bank file, or why it is refused: 'not_json' when
 * it does not parse, 'unexpected_shape' when it is not an object with a
 * list `transactions` of objects.
 */
export type BankSplitResult =
  | { ok: true; records: BankRecord[] }
  | {
      ok: false;
      reason: 'not_json' | 'unexpected_shape';
      detail: string;
    };

const TRANSACTIONS_KEY = '"transactions"';

/**
 * Cuts the bank statement into its transactions.
 *
 * @param text The whole file, already decoded.
 * @returns The transactions in file order, or a refusal of the whole file.
 */
export function splitBankJson(text: string): BankSplitResult {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    // The parser's own message quotes the text around the error, and that
    // text is the customer's. A fixed sentence says enough.
    return {
      ok: false,
      reason: 'not_json',
      detail: 'it is not valid JSON',
    };
  }
  if (!hasTransactionObjects(document)) {
    return {
      ok: false,
      reason: 'unexpected_shape',
      detail: 'expected an object with a list "transactions" of objects',
    };
  }

  // The parser found the list; the walk must find it too, exactly once.
  // A key written with an escape, or twice (the parser keeps the last,
  // silently), is refused: which list is meant is not ours to guess.
  const arrays = findTransactionsArrays(text);
  if (arrays.length !== 1) {
    return {
      ok: false,
      reason: 'unexpected_shape',
      detail:
        arrays.length === 0
          ? 'the list "transactions" could not be found in the text'
          : 'the list "transactions" appears more than once',
    };
  }
  const records = sliceObjects(text, arrays[0]);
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

// Looked for outside strings and at depth 1 only, so the same word in a
// value or a nested object is not mistaken for the key.
function findTransactionsArrays(text: string): number[] {
  const starts: number[] = [];
  let depth = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') {
      const end = endOfString(text, index);
      if (depth === 1 && text.slice(index, end + 1) === TRANSACTIONS_KEY) {
        starts.push(text.indexOf('[', end) + 1);
      }
      index = end + 1;
      continue;
    }
    if (char === '{' || char === '[') {
      depth += 1;
    } else if (char === '}' || char === ']') {
      depth -= 1;
    }
    index += 1;
  }
  return starts;
}

// A backslash makes the next character part of the string, quote included.
function endOfString(text: string, start: number): number {
  let index = start + 1;
  while (text[index] !== '"') {
    index += text[index] === '\\' ? 2 : 1;
  }
  return index;
}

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
