// The migrations in the order they are applied. A test that needs the list
// names it once here.
export const ALL_MIGRATIONS = [
  '20261129102540-foundation',
  '20261129111405-master-data',
  '20261129111406-raw-record-fields',
  '20261129112513-invoices',
  '20261129113000-same-tenant-references',
  '20261129114500-journal',
  '20261129150000-bank',
  '20261129180000-decisions',
];

// Every table the migrations create, in alphabetical order.
export const ALL_TABLES = [
  'account',
  'account_mapping',
  'bank_transaction',
  'decision',
  'decision_answer',
  'fx_rate',
  'import_run',
  'invoice',
  'invoice_version',
  'issue',
  'journal_entry',
  'journal_line',
  'partner',
  'payment_match',
  'posting_hold',
  'raw_record',
  'run_stage',
  'source_file',
  'tenant',
];
