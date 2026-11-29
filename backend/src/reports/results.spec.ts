import type { VerifyReport } from '../verify/verify.js';
import { amount, renderResults, type Results } from './results.js';

describe('amount', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [-5, '-0.05'],
    [100, '1.00'],
    [123456, '1,234.56'],
    [-123456, '-1,234.56'],
    [4063226922, '40,632,269.22'],
    [99999, '999.99'],
    [100000, '1,000.00'],
  ])('writes %i cents as %s', (cents, text) => {
    expect(amount(cents)).toBe(text);
  });
});

const EMPTY_SIDE = {
  totalCents: 0,
  byBucket: { not_due: 0, '1_30': 0, '31_60': 0, '61_90': 0, over_90: 0 },
  partners: 0,
  count: 0,
  items: [],
};

// Books with nothing in them: an export of a chart and nothing else.
const EMPTY: Results = {
  trialBalance: { accounts: [], debitCents: 0, creditCents: 0 },
  openItems: {
    asOf: '2026-04-01' as Results['openItems']['asOf'],
    receivables: EMPTY_SIDE,
    payables: EMPTY_SIDE,
  },
  quality: {
    files: [],
    findings: [],
    invoices: {
      invoices: 0,
      versions: 0,
      corrections: 0,
      booked: 0,
      waiting: [],
      byRule: [],
    },
    bank: {
      transactions: 0,
      booked: 0,
      waiting: [],
      byRule: [],
      matchedBy: [],
      bookedTotals: [],
      waitingTotals: [],
    },
    decisions: [],
    lineage: { lines: 0, traced: 0 },
  },
};

const report = (
  inspected: Results | undefined,
  ok = true,
): VerifyReport<Results> => ({
  batches: [],
  checks: [
    { name: 'Every journal entry balances', ok, detail: '0 entries' },
    { name: 'Another check', ok: true, detail: 'fine' },
  ],
  ok,
  inspected,
});

describe('renderResults', () => {
  it('says "none" where there is nothing to count', () => {
    const text = renderResults(report(EMPTY));

    expect(text).toContain('2 of 2 checks pass.');
    expect(text).toContain('| none |  | 0 |');
    expect(text).toContain('| none | 0 |');
    expect(text).toContain('| none | 0 | 0 |');
    expect(text).toContain('0 of 0 journal lines lead back');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('marks a failed check so that it cannot be overlooked', () => {
    const text = renderResults(report(EMPTY, false));

    expect(text).toContain('1 of 2 checks pass.');
    expect(text).toContain(
      '| Every journal entry balances | **FAIL** | 0 entries |',
    );
  });

  it('writes counts with grouped thousands and amounts with two decimals', () => {
    const text = renderResults(
      report({
        ...EMPTY,
        trialBalance: {
          accounts: [
            {
              number: '1200',
              name: 'Forderungen',
              type: 'asset',
              debitCents: 123456789,
              creditCents: 23456789,
              balanceCents: 100000000,
            },
          ],
          debitCents: 123456789,
          creditCents: 123456789,
        },
        quality: {
          ...EMPTY.quality,
          files: [
            {
              batch: 'base',
              name: 'invoices.csv',
              sha256: 'abcdef0123456789'.repeat(4),
              rows: 1732,
              loaded: 1702,
              duplicates: 30,
              rejected: 0,
            },
          ],
          findings: [{ severity: 'warning', code: 'overpayment', count: 16 }],
          decisions: [{ kind: 'one_cent', open: 1, decided: 0 }],
          bank: {
            ...EMPTY.quality.bank,
            bookedTotals: [{ currency: 'EUR', cents: -5000, transactions: 2 }],
            waitingTotals: [
              { currency: 'USD', cents: 47410510, transactions: 38 },
            ],
            waiting: [{ name: 'no_invoice_reference', count: 33 }],
          },
        },
      }),
    );

    expect(text).toContain(
      '| base | `invoices.csv` | `abcdef012345` | 1,732 | 1,702 | 30 | 0 |',
    );
    expect(text).toContain(
      '| 1200 | Forderungen | 1,234,567.89 | 234,567.89 | 1,000,000.00 |',
    );
    expect(text).toContain('| warning | `overpayment` | 16 |');
    expect(text).toContain('| `one_cent` | 1 | 0 |');
    expect(text).toContain('| Booked | EUR | 2 | -50.00 |');
    expect(text).toContain('| Waiting | USD | 38 | 474,105.10 |');
    expect(text).toContain('| `no_invoice_reference` | 33 |');
  });

  it('reports an export that could not be loaded, and nothing else', () => {
    const text = renderResults({
      batches: [],
      checks: [
        {
          name: 'The export can be loaded',
          ok: false,
          detail: 'The export is incomplete.',
        },
      ],
      ok: false,
    });

    expect(text).toContain('## The export could not be loaded');
    expect(text).toContain(
      '- The export can be loaded: The export is incomplete.',
    );
    expect(text).not.toContain('## 5. The books');
  });
});
