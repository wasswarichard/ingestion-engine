/**
 * Splits a CSV file of the export into its header and rows, keeping each
 * row's line number and original text so a booking can be traced back to
 * it. A pure rule used when a file is landed: no NestJS, no database.
 */

import { parse } from 'csv-parse/sync';

/** The field separators the export's CSV files use. */
export type CsvDelimiter = ',' | ';';

/** One data row of a CSV file. */
export interface CsvRow {
  /** Line of the file on which the row starts; the header is line 1. */
  lineNo: number;
  /** The row's text as it stood in the file, without its line ending. */
  raw: string;
  /**
   * The row's fields by column name. Null when the row has not exactly as
   * many fields as the header.
   */
  values: Record<string, string> | null;
}

/** A CSV file split into its header and rows. */
export interface CsvTable {
  delimiter: CsvDelimiter;
  /** The column names, without surrounding spaces. */
  header: string[];
  /** The data rows in file order; empty lines are left out. */
  rows: CsvRow[];
}

interface RawRecord {
  record: string[];
  raw: string;
}

/**
 * A split CSV file, or why it could not be split: 'empty_file' when the
 * first line is blank, 'unreadable' when the parser gives up (`detail` is
 * its message).
 */
export type CsvResult =
  | { ok: true; table: CsvTable }
  | {
      ok: false;
      reason: 'empty_file' | 'unreadable' | 'duplicate_column';
      detail: string;
    };

/**
 * Tells whether a file separates its fields with semicolons or commas:
 * whichever occurs more often in the header line, a comma when they tie.
 *
 * @example
 * detectDelimiter('number;name;type') // ';'
 */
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

/**
 * Splits a CSV file into its header and rows. A row with the wrong number
 * of fields does not stop the file: it comes back with values null. Only a
 * file that cannot be split at all fails.
 *
 * @param text The whole file, already decoded.
 */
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
  const repeated = header.findIndex(
    (name, index) => header.indexOf(name) !== index,
  );
  if (repeated !== -1) {
    // Positions, not names: a header can be anything, and a message never
    // quotes the file (see D38).
    return {
      ok: false,
      reason: 'duplicate_column',
      detail: `column ${repeated + 1} has the same name as column ${header.indexOf(header[repeated]) + 1}`,
    };
  }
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
