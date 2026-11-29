/**
 * What is specific to the old system's export: its files, how they group
 * into batches, and the columns each must have. Pure rules used when a
 * batch is landed: no NestJS, no database.
 */

/** The five kinds of file in an export. */
export type SourceFileKind =
  | 'partners'
  | 'invoices'
  | 'bank_transactions'
  | 'fx_rates'
  | 'chart_of_accounts';

/** A file of the export and what it contains. */
export interface PlannedFile {
  name: string;
  kind: SourceFileKind;
}

/** The files of one export, loaded together. */
export interface Batch {
  /** 'base' for the first export, 'delta-2030-01-31' for a later one. */
  name: string;
  files: PlannedFile[];
}

// Every one of these must be present.
const BASE_FILES: PlannedFile[] = [
  { name: 'chart_of_accounts.csv', kind: 'chart_of_accounts' },
  { name: 'partners.csv', kind: 'partners' },
  { name: 'fx_rates.csv', kind: 'fx_rates' },
  { name: 'invoices.csv', kind: 'invoices' },
  { name: 'bank_transactions.json', kind: 'bank_transactions' },
];

const DELTA_FILE = /^invoices_delta_(\d{4}-\d{2}-\d{2})\.csv$/;

/** Name of the batch that holds the first export. */
export const BASE_BATCH = 'base';

const BATCH_NAME = /^(base|delta-\d{4}-\d{2}-\d{2})$/;

/**
 * Tells whether a text is a batch name: 'base', or 'delta-' and an ISO
 * date.
 */
export function isBatchName(name: string): boolean {
  return BATCH_NAME.test(name);
}

/**
 * The columns each kind of file must have. More columns are fine; a missing
 * one fails the load before anything is written.
 */
export const REQUIRED_COLUMNS: Record<SourceFileKind, string[]> = {
  partners: [
    'partner_no',
    'name',
    'type',
    'country',
    'vat_id',
    'iban',
    'email',
    'contact_person',
    'city',
    'created',
  ],
  invoices: [
    'Rechnungsnr',
    'Partnernr',
    'Datum',
    'Faellig',
    'Waehrung',
    'Netto',
    'USt-Satz',
    'USt',
    'Brutto',
    'Art',
    'Beschreibung',
    'Status',
  ],
  fx_rates: ['date', 'currency', 'rate'],
  chart_of_accounts: ['account', 'name', 'type'],
  // The bank file is JSON; its shape is checked when it is split.
  bank_transactions: [],
};

/** How the files of an export folder group into batches. */
export interface ExportPlan {
  /**
   * The first export, then the later ones by date. The first lists all five
   * of its files, whether present or not.
   */
  batches: Batch[];
  /** Files of the first export that are not there. */
  missing: string[];
  /** File names that belong to no batch. */
  ignored: string[];
}

/**
 * Groups the files of an export into batches: the five files of the first
 * export, then one batch per `invoices_delta_<date>.csv`, by date.
 */
export function planExport(fileNames: string[]): ExportPlan {
  const present = new Set(fileNames);
  const baseNames = new Set(BASE_FILES.map((file) => file.name));

  const deltas: Batch[] = [];
  const ignored: string[] = [];
  for (const name of [...fileNames].sort()) {
    if (baseNames.has(name)) {
      continue;
    }
    const delta = DELTA_FILE.exec(name);
    if (delta === null) {
      ignored.push(name);
      continue;
    }
    deltas.push({
      name: `delta-${delta[1]}`,
      files: [{ name, kind: 'invoices' }],
    });
  }
  // The date is ISO text, so sorting the batch names sorts by date.
  deltas.sort((a, b) => a.name.localeCompare(b.name));

  return {
    batches: [{ name: BASE_BATCH, files: BASE_FILES }, ...deltas],
    missing: BASE_FILES.filter((file) => !present.has(file.name)).map(
      (file) => file.name,
    ),
    ignored,
  };
}

/**
 * Lists the required columns that a file's header lacks.
 *
 * @returns Empty when none is missing.
 */
export function missingColumns(
  kind: SourceFileKind,
  header: string[],
): string[] {
  return REQUIRED_COLUMNS[kind].filter((column) => !header.includes(column));
}
