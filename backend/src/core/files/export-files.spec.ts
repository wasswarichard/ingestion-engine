import {
  isBatchName,
  missingColumns,
  planExport,
  REQUIRED_COLUMNS,
} from './export-files.js';

const BASE = [
  'chart_of_accounts.csv',
  'partners.csv',
  'fx_rates.csv',
  'invoices.csv',
  'bank_transactions.json',
];

describe('planExport', () => {
  it('puts the five files of the first export into the base batch', () => {
    const plan = planExport(BASE);

    expect(plan.batches).toHaveLength(1);
    expect(plan.batches[0].name).toBe('base');
    expect(plan.batches[0].files).toEqual([
      { name: 'chart_of_accounts.csv', kind: 'chart_of_accounts' },
      { name: 'partners.csv', kind: 'partners' },
      { name: 'fx_rates.csv', kind: 'fx_rates' },
      { name: 'invoices.csv', kind: 'invoices' },
      { name: 'bank_transactions.json', kind: 'bank_transactions' },
    ]);
    expect(plan.missing).toEqual([]);
    expect(plan.ignored).toEqual([]);
  });

  it('does not depend on the order in which the folder lists its files', () => {
    expect(planExport([...BASE].reverse())).toEqual(planExport(BASE));
  });

  it('makes each later invoice export a batch of its own, named by date', () => {
    const plan = planExport([...BASE, 'invoices_delta_2026-10-31.csv']);

    expect(plan.batches.map((batch) => batch.name)).toEqual([
      'base',
      'delta-2026-10-31',
    ]);
    expect(plan.batches[1].files).toEqual([
      { name: 'invoices_delta_2026-10-31.csv', kind: 'invoices' },
    ]);
  });

  it('orders later exports by their date, not by how they are listed', () => {
    const plan = planExport([
      'invoices_delta_2026-12-31.csv',
      ...BASE,
      'invoices_delta_2026-10-31.csv',
      'invoices_delta_2026-11-30.csv',
    ]);

    expect(plan.batches.map((batch) => batch.name)).toEqual([
      'base',
      'delta-2026-10-31',
      'delta-2026-11-30',
      'delta-2026-12-31',
    ]);
  });

  it('names the files of the first export that are not there', () => {
    const plan = planExport(['partners.csv', 'invoices.csv']);

    expect(plan.missing).toEqual([
      'chart_of_accounts.csv',
      'fx_rates.csv',
      'bank_transactions.json',
    ]);
  });

  it('sets aside files that are not part of an export', () => {
    const plan = planExport([
      ...BASE,
      'README.md',
      'README.html',
      'invoices_delta.csv',
      'invoices_delta_31.10.2026.csv',
      'invoices_delta_2026-10-31.csv.bak',
      'old_invoices_delta_2026-10-31.csv',
    ]);

    expect(plan.ignored).toEqual([
      'README.html',
      'README.md',
      'invoices_delta.csv',
      'invoices_delta_2026-10-31.csv.bak',
      'invoices_delta_31.10.2026.csv',
      'old_invoices_delta_2026-10-31.csv',
    ]);
    expect(plan.batches).toHaveLength(1);
  });

  it('reports everything as missing for an empty folder', () => {
    const plan = planExport([]);

    expect(plan.missing).toHaveLength(5);
    expect(plan.batches.map((batch) => batch.name)).toEqual(['base']);
  });
});

describe('missingColumns', () => {
  it('finds nothing missing when every required column is there', () => {
    expect(missingColumns('fx_rates', ['date', 'currency', 'rate'])).toEqual(
      [],
    );
  });

  it('accepts the columns in any order and with extra ones', () => {
    expect(
      missingColumns('fx_rates', ['source', 'rate', 'date', 'currency']),
    ).toEqual([]);
  });

  it('names each required column that is missing, in the expected order', () => {
    expect(missingColumns('chart_of_accounts', ['name'])).toEqual([
      'account',
      'type',
    ]);
  });

  it('treats a differently spelled column as missing', () => {
    expect(
      missingColumns(
        'invoices',
        REQUIRED_COLUMNS.invoices.map((c) => c.toLowerCase()),
      ),
    ).toContain('Brutto');
  });

  it('requires no columns of the bank file, which is not a table', () => {
    expect(missingColumns('bank_transactions', [])).toEqual([]);
  });

  it.each([
    [
      'partners',
      [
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
    ],
    [
      'invoices',
      [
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
    ],
    ['fx_rates', ['date', 'currency', 'rate']],
    ['chart_of_accounts', ['account', 'name', 'type']],
    ['bank_transactions', []],
  ] as const)('names every column a %s file must have', (kind, columns) => {
    expect(missingColumns(kind, [])).toEqual(columns);
  });

  it('knows the columns of every kind of file', () => {
    expect(REQUIRED_COLUMNS.partners).toHaveLength(10);
    expect(REQUIRED_COLUMNS.invoices).toHaveLength(12);
    expect(missingColumns('partners', [])).toEqual(REQUIRED_COLUMNS.partners);
    expect(missingColumns('invoices', [])).toEqual(REQUIRED_COLUMNS.invoices);
  });
});

describe('isBatchName', () => {
  it.each([['base'], ['delta-2026-10-31']])('accepts %s', (name) => {
    expect(isBatchName(name)).toBe(true);
  });

  it.each([
    ['Base'],
    ['delta'],
    ['delta-2026-10-31.csv'],
    ['delta-31.10.2026'],
    ['base; DROP TABLE'],
    ['../base'],
    [''],
  ])('refuses %j', (name) => {
    expect(isBatchName(name)).toBe(false);
  });
});
