import { parse } from 'csv-parse/sync';

export type CsvDelimiter = ',' | ';';

export interface CsvRow {
  // Line of the file on which the row starts; the header is line 1.
  lineNo: number;
  raw: string;
  // Null when the row has not exactly as many fields as the header.
  values: Record<string, string> | null;
}

export interface CsvTable {
  delimiter: CsvDelimiter;
  header: string[];
  rows: CsvRow[];
}

interface RawRecord {
  record: string[];
  raw: string;
}

export type CsvResult =
  | { ok: true; table: CsvTable }
  | { ok: false; reason: 'empty_file' | 'unreadable'; detail: string };

// Whichever of the two occurs more often in the header line.
export function detectDelimiter(headerLine: string): CsvDelimiter {
  const semicolons = headerLine.split(';').length - 1;
  const commas = headerLine.split(',').length - 1;
  return semicolons > commas ? ';' : ',';
}

function withoutLineEnding(raw: string): string {
  return raw.replace(/\r?\n?$/, '');
}

function lineBreaksIn(text: string): number {
  return text.split('\n').length - 1;
}

// A row with the wrong number of fields does not stop the file: it comes
// back with values null. Only a file that cannot be split at all fails.
export function parseCsv(text: string): CsvResult {
  const firstLine = text.split('\n', 1)[0].trim();
  if (firstLine === '') {
    return { ok: false, reason: 'empty_file', detail: 'no header line' };
  }
  const delimiter = detectDelimiter(firstLine);

  let records: RawRecord[];
  try {
    // With raw: true the parser returns each record together with its
    // original text; its type declarations describe only the plain form.
    records = parse(text, {
      delimiter,
      raw: true,
      relax_column_count: true,
    }) as unknown as RawRecord[];
  } catch (error) {
    return {
      ok: false,
      reason: 'unreadable',
      detail: (error as Error).message,
    };
  }

  const header = records[0].record.map((name) => name.trim());
  const rows: CsvRow[] = [];
  // A quoted field can contain line breaks, so a record can span lines.
  let lineNo = 1 + 1 + lineBreaksIn(withoutLineEnding(records[0].raw));
  for (const { record, raw } of records.slice(1)) {
    const original = withoutLineEnding(raw);
    const startsOn = lineNo;
    lineNo += 1 + lineBreaksIn(original);
    if (original.trim() === '') {
      // An empty line is not a row, but it still counts as a line.
      continue;
    }
    rows.push({
      lineNo: startsOn,
      raw: original,
      values: record.length === header.length ? toObject(header, record) : null,
    });
  }
  return { ok: true, table: { delimiter, header, rows } };
}

function toObject(header: string[], record: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  header.forEach((name, index) => {
    values[name] = record[index];
  });
  return values;
}
