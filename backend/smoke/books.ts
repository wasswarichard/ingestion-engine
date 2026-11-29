/**
 * The export the smoke test loads: the small invented books of the other
 * tests, and one supplier invoice more whose description names no account
 * of the chart. That invoice waits for the finance lead, so the walk has a
 * question whose answer books something. Every value is invented.
 */
import {
  INVOICES,
  lines,
  writeSmallBooks,
} from '../test/support/small-books.js';
import type { SyntheticExport } from '../test/support/synthetic-export.js';

/** The invoice that waits: 200.00 net, 238.00 gross, on line 5 of the file. */
export const WAITING_INVOICE = 'ER-L00101-00002';

const WAITING_ROW = `${WAITING_INVOICE};L00101;20.03.2026;19.04.2026;EUR;200,00;19;38,00;238,00;Rechnung;Sonderposten ohne Zuordnung;open`;

/** Writes the files of the smoke test's export into the folder. */
export function writeSmokeBooks(files: SyntheticExport): void {
  writeSmallBooks(files);
  files.write('invoices.csv', INVOICES + lines([WAITING_ROW]));
}
