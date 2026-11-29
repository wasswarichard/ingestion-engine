// The migrations in the order they are applied. A test that needs the list
// names it once here.
export const ALL_MIGRATIONS = [
  '001-foundation',
  '002-master-data',
  '003-raw-record-fields',
  '004-invoices',
];

// Every table the migrations create, in alphabetical order.
export const ALL_TABLES = [
  'account',
  'fx_rate',
  'import_run',
  'invoice',
  'invoice_version',
  'issue',
  'partner',
  'raw_record',
  'run_stage',
  'source_file',
  'tenant',
];
