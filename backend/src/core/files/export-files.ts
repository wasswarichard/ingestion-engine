// Which files an export consists of, how they group into batches, and which
// columns each must have. This is what is specific to the old system's
// export format; everything after landing works on what these files hold.

export type SourceFileKind =
  | 'partners'
  | 'invoices'
  | 'bank_transactions'
  | 'fx_rates'
  | 'chart_of_accounts';

export interface PlannedFile {
  name: string;
  kind: SourceFileKind;
}

export interface Batch {
  // 'base' for the first export, 'delta-2026-10-31' for a later one.
  name: string;
  files: PlannedFile[];
}

// The first export: every one of these must be present.
const BASE_FILES: PlannedFile[] = [
  { name: 'chart_of_accounts.csv', kind: 'chart_of_accounts' },
  { name: 'partners.csv', kind: 'partners' },
  { name: 'fx_rates.csv', kind: 'fx_rates' },
  { name: 'invoices.csv', kind: 'invoices' },
  { name: 'bank_transactions.json', kind: 'bank_transactions' },
];

// A later export of invoices, named by the day it was taken.
const DELTA_FILE = /^invoices_delta_(\d{4}-\d{2}-\d{2})\.csv$/;

export const BASE_BATCH = 'base';

// The columns a file must have to be read at all. More columns are fine: a
// source system that adds one does not break the load. A missing one does,
// before anything is written.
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

export interface ExportPlan {
  // In loading order: the first export, then each later one by date.
  batches: Batch[];
  // Base files that are not in the folder.
  missing: string[];
  // Files in the folder that are not part of an export (a README, say).
  ignored: string[];
}

// Sorts the names found in the export folder into batches.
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

// The required columns that a header does not have.
export function missingColumns(
  kind: SourceFileKind,
  header: string[],
): string[] {
  return REQUIRED_COLUMNS[kind].filter((column) => !header.includes(column));
}
