import { cents, type RateE4 } from '../money.js';
import type { IsoDate } from '../parse/date.js';
import {
  planInvoicePosting,
  type InvoiceToPost,
  type PlannedLine,
  type PostingContext,
} from './invoice.js';

const CHART = [
  '1200',
  '1406',
  '3300',
  '3801',
  '3806',
  '4120',
  '4125',
  '4300',
  '4400',
  '6310',
];

const context = (change: Partial<PostingContext> = {}): PostingContext => ({
  expenseAccountFor: (description) =>
    description === 'Miete Lagerhalle' ? '6310' : undefined,
  // 1.2500 USD per EUR: 125.00 USD is 100.00 EUR.
  rateFor: (currency) =>
    currency === 'USD'
      ? { rate: 12500 as RateE4, rateDate: '2026-03-16' as IsoDate }
      : undefined,
  accountExists: (account) => CHART.includes(account),
  centTreatment: null,
  ...change,
});

// An outgoing invoice: 1,000.00 net, 19 percent, to a German customer.
const invoice = (change: Partial<InvoiceToPost> = {}): InvoiceToPost => ({
  direction: 'outgoing',
  kind: 'invoice',
  vatRate: 19,
  net: cents(100000),
  vat: cents(19000),
  gross: cents(119000),
  currency: 'EUR',
  invoiceDate: '2026-03-17' as IsoDate,
  description: 'Werkzeugsatz',
  partnerCountry: 'DE',
  ...change,
});

// The lines of a plan as "account side cents", with * on the open item.
function lines(plan: ReturnType<typeof planInvoicePosting>): string[] {
  if (plan.kind !== 'post') {
    throw new Error(`expected a booking, got ${JSON.stringify(plan)}`);
  }
  return plan.lines.map(
    (line: PlannedLine) =>
      `${line.account} ${line.side} ${line.cents}${line.openItem ? ' *' : ''}`,
  );
}

function total(plan: ReturnType<typeof planInvoicePosting>, side: string) {
  if (plan.kind !== 'post') {
    return -1;
  }
  return plan.lines
    .filter((line) => line.side === side)
    .reduce((sum, line) => sum + line.cents, 0);
}

describe('planInvoicePosting', () => {
  describe('outgoing invoices', () => {
    it('books 19 percent: receivables against revenue and VAT', () => {
      const plan = planInvoicePosting(invoice(), context());

      expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-19' });
      expect(lines(plan)).toEqual([
        '1200 debit 119000 *',
        '4400 credit 100000',
        '3806 credit 19000',
      ]);
    });

    it('books 7 percent to its own revenue and VAT accounts', () => {
      const plan = planInvoicePosting(
        invoice({ vatRate: 7, vat: cents(7000), gross: cents(107000) }),
        context(),
      );

      expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-07' });
      expect(lines(plan)).toEqual([
        '1200 debit 107000 *',
        '4300 credit 100000',
        '3801 credit 7000',
      ]);
    });

    it.each([['AT'], ['FR'], ['PL'], ['NL'], ['DK']])(
      'books a zero-rated sale to %s as a supply within the EU, without a VAT line',
      (country) => {
        const plan = planInvoicePosting(
          invoice({
            vatRate: 0,
            vat: cents(0),
            gross: cents(100000),
            partnerCountry: country,
          }),
          context(),
        );

        expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-EU0' });
        expect(lines(plan)).toEqual([
          '1200 debit 100000 *',
          '4125 credit 100000',
        ]);
      },
    );

    it.each([
      ['BE'],
      ['BG'],
      ['CY'],
      ['CZ'],
      ['EE'],
      ['ES'],
      ['FI'],
      ['GR'],
      ['HR'],
      ['HU'],
      ['IE'],
      ['IT'],
      ['LT'],
      ['LU'],
      ['LV'],
      ['MT'],
      ['PT'],
      ['RO'],
      ['SE'],
      ['SI'],
      ['SK'],
    ])('takes %s for a member of the EU as well', (country) => {
      expect(
        planInvoicePosting(
          invoice({
            vatRate: 0,
            vat: cents(0),
            gross: cents(100000),
            partnerCountry: country,
          }),
          context(),
        ),
      ).toMatchObject({ kind: 'post', ruleId: 'OUT-EU0' });
    });

    it('takes a country without a code for one outside the EU', () => {
      expect(
        planInvoicePosting(
          invoice({
            vatRate: 0,
            vat: cents(0),
            gross: cents(100000),
            partnerCountry: '',
          }),
          context(),
        ),
      ).toMatchObject({ kind: 'post', ruleId: 'OUT-X0' });
    });

    it('leaves the VAT line out when the VAT of a tiny invoice is zero', () => {
      const plan = planInvoicePosting(
        invoice({ net: cents(2), vat: cents(0), gross: cents(2) }),
        context(),
      );

      expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-19' });
      expect(lines(plan)).toEqual(['1200 debit 2 *', '4400 credit 2']);
    });

    it.each([['US'], ['CH'], ['GB']])(
      'books a zero-rated sale to %s as an export',
      (country) => {
        const plan = planInvoicePosting(
          invoice({
            vatRate: 0,
            vat: cents(0),
            gross: cents(100000),
            partnerCountry: country,
          }),
          context(),
        );

        expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-X0' });
        expect(lines(plan)).toEqual([
          '1200 debit 100000 *',
          '4120 credit 100000',
        ]);
      },
    );

    it.each([[null], ['DE']])(
      'does not book a zero-rated sale when the country is %s',
      (country) => {
        expect(
          planInvoicePosting(
            invoice({
              vatRate: 0,
              vat: cents(0),
              gross: cents(100000),
              partnerCountry: country,
            }),
            context(),
          ),
        ).toEqual({
          kind: 'hold',
          reason: 'zero_rate_needs_foreign_country',
          detail: {},
        });
      },
    );

    it('books by the rate, not the country, when VAT is charged', () => {
      // The customer without a country has German VAT on every invoice.
      const plan = planInvoicePosting(
        invoice({ partnerCountry: null }),
        context(),
      );

      expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-19' });
    });

    it('exchanges the sides for a credit note', () => {
      const plan = planInvoicePosting(
        invoice({
          kind: 'credit_note',
          net: cents(-100000),
          vat: cents(-19000),
          gross: cents(-119000),
        }),
        context(),
      );

      expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-19' });
      expect(lines(plan)).toEqual([
        '1200 credit 119000 *',
        '4400 debit 100000',
        '3806 debit 19000',
      ]);
    });

    it('has no rule for another rate', () => {
      expect(
        planInvoicePosting(
          invoice({ vatRate: 16, vat: cents(16000), gross: cents(116000) }),
          context(),
        ),
      ).toEqual({
        kind: 'hold',
        reason: 'no_rule_for_vat_rate',
        detail: { vatRate: '16' },
      });
    });
  });

  describe('incoming invoices', () => {
    const incoming = (change: Partial<InvoiceToPost> = {}) =>
      invoice({
        direction: 'incoming',
        description: 'Miete Lagerhalle',
        ...change,
      });

    it('books expense and input VAT against payables', () => {
      const plan = planInvoicePosting(incoming(), context());

      expect(plan).toMatchObject({ kind: 'post', ruleId: 'IN-19' });
      expect(lines(plan)).toEqual([
        '3300 credit 119000 *',
        '6310 debit 100000',
        '1406 debit 19000',
      ]);
    });

    it('exchanges the sides for a credit note from a supplier', () => {
      const plan = planInvoicePosting(
        incoming({
          kind: 'credit_note',
          net: cents(-100000),
          vat: cents(-19000),
          gross: cents(-119000),
        }),
        context(),
      );

      expect(lines(plan)).toEqual([
        '3300 debit 119000 *',
        '6310 credit 100000',
        '1406 credit 19000',
      ]);
    });

    it.each([['Schulung + Reise'], [null]])(
      'waits when the description %s has no account, and books to no default',
      (description) => {
        expect(
          planInvoicePosting(incoming({ description }), context()),
        ).toEqual({
          kind: 'hold',
          reason: 'no_account_mapping',
          detail: {},
        });
      },
    );

    it('does not look an account up for an invoice without a description', () => {
      expect(
        planInvoicePosting(
          incoming({ description: null }),
          context({ expenseAccountFor: () => '6310' }),
        ),
      ).toEqual({ kind: 'hold', reason: 'no_account_mapping', detail: {} });
    });

    it.each([[7], [0]])(
      'has no rule for input VAT at %i percent',
      (vatRate) => {
        const vat = cents(vatRate * 1000);
        expect(
          planInvoicePosting(
            incoming({ vatRate, vat, gross: cents(100000 + vat) }),
            context(),
          ),
        ).toEqual({
          kind: 'hold',
          reason: 'no_rule_for_vat_rate',
          detail: { vatRate: String(vatRate) },
        });
      },
    );
  });

  describe('what is not booked', () => {
    it('books nothing for an invoice of zero', () => {
      expect(
        planInvoicePosting(
          invoice({ net: cents(0), vat: cents(0), gross: cents(0) }),
          context(),
        ),
      ).toEqual({ kind: 'nothing' });
    });

    it.each([[119001], [118999]])(
      'waits when gross %i is a cent away from net plus VAT',
      (gross) => {
        expect(
          planInvoicePosting(invoice({ gross: cents(gross) }), context()),
        ).toEqual({
          kind: 'hold',
          reason: 'gross_off_by_one_cent',
          detail: {},
        });
      },
    );

    it.each([
      // Net 1,000.00 and VAT 190.00; gross a cent above, then a cent below.
      [
        119001,
        ['1200 debit 119001 *', '4400 credit 100001', '3806 credit 19000'],
      ],
      [
        118999,
        ['1200 debit 118999 *', '4400 credit 99999', '3806 credit 19000'],
      ],
    ])(
      'books gross %i as stated once the finance lead has said so, the cent going to net',
      (gross, expected) => {
        const plan = planInvoicePosting(
          invoice({ gross: cents(gross) }),
          context({ centTreatment: 'add_to_net' }),
        );

        expect(plan).toMatchObject({ kind: 'post', ruleId: 'OUT-19+CENT' });
        expect(lines(plan)).toEqual(expected);
      },
    );

    it('does not mark an invoice that adds up, whatever the treatment', () => {
      expect(
        planInvoicePosting(invoice(), context({ centTreatment: 'add_to_net' })),
      ).toMatchObject({ kind: 'post', ruleId: 'OUT-19' });
    });

    it('waits when VAT is charged at a rate of zero', () => {
      expect(
        planInvoicePosting(
          invoice({
            vatRate: 0,
            vat: cents(500),
            gross: cents(100500),
            partnerCountry: 'AT',
          }),
          context(),
        ),
      ).toEqual({ kind: 'hold', reason: 'vat_without_rate', detail: {} });
    });

    it('waits when the chart lacks an account the rule needs', () => {
      const plan = planInvoicePosting(
        invoice(),
        context({ accountExists: (account) => account !== '3806' }),
      );

      expect(plan).toEqual({
        kind: 'hold',
        reason: 'account_not_in_chart',
        detail: { account: '3806' },
      });
    });

    it('waits when there is no rate for the currency', () => {
      expect(
        planInvoicePosting(invoice({ currency: 'CHF' }), context()),
      ).toEqual({
        kind: 'hold',
        reason: 'no_exchange_rate',
        detail: { currency: 'CHF' },
      });
    });
  });

  describe('foreign currency', () => {
    it('converts to EUR and keeps the original amount and the rate used', () => {
      // 125.00 USD at 1.2500 is 100.00 EUR.
      const plan = planInvoicePosting(
        invoice({
          currency: 'USD',
          vatRate: 0,
          net: cents(12500),
          vat: cents(0),
          gross: cents(12500),
          partnerCountry: 'AT',
        }),
        context(),
      );

      expect(lines(plan)).toEqual(['1200 debit 10000 *', '4125 credit 10000']);
      expect(plan.kind === 'post' && plan.lines[0].original).toEqual({
        currency: 'USD',
        cents: 12500,
        rate: { rate: 12500, rateDate: '2026-03-16' },
      });
    });

    it('asks for the rate of the invoice date', () => {
      const rateFor = vi.fn(() => ({
        rate: 10000 as RateE4,
        rateDate: '2026-03-17' as IsoDate,
      }));

      planInvoicePosting(invoice({ currency: 'USD' }), context({ rateFor }));

      expect(rateFor).toHaveBeenCalledWith('USD', '2026-03-17');
    });

    it('takes net as what remains, so the entry balances to the cent', () => {
      // 0.07 net + 0.01 VAT = 0.08 USD at 2.0000. Converted one by one:
      // gross 0.04, VAT 0.01 (half a cent, up), net 0.04 (half, up): 0.05.
      // Net is therefore gross minus VAT: 0.03.
      const plan = planInvoicePosting(
        invoice({
          currency: 'USD',
          net: cents(7),
          vat: cents(1),
          gross: cents(8),
        }),
        context({
          rateFor: () => ({
            rate: 20000 as RateE4,
            rateDate: '2026-03-17' as IsoDate,
          }),
        }),
      );

      expect(lines(plan)).toEqual([
        '1200 debit 4 *',
        '4400 credit 3',
        '3806 credit 1',
      ]);
    });

    it('does not ask for a rate for an invoice in EUR, and stores none', () => {
      const rateFor = vi.fn();

      const plan = planInvoicePosting(invoice(), context({ rateFor }));

      expect(rateFor).not.toHaveBeenCalled();
      expect(
        plan.kind === 'post' &&
          plan.lines.every((line) => line.original === null),
      ).toBe(true);
    });

    it('keeps the original of a credit note as a positive amount', () => {
      const plan = planInvoicePosting(
        invoice({
          kind: 'credit_note',
          currency: 'USD',
          vatRate: 0,
          net: cents(-12500),
          vat: cents(0),
          gross: cents(-12500),
          partnerCountry: 'FR',
        }),
        context(),
      );

      expect(lines(plan)).toEqual(['1200 credit 10000 *', '4125 debit 10000']);
      expect(plan.kind === 'post' && plan.lines[0].original?.cents).toBe(12500);
    });
  });

  it.each([
    [invoice()],
    [invoice({ vatRate: 7, vat: cents(7000), gross: cents(107000) })],
    [
      invoice({
        kind: 'credit_note',
        net: cents(-3335),
        vat: cents(-634),
        gross: cents(-3969),
      }),
    ],
    [invoice({ direction: 'incoming', description: 'Miete Lagerhalle' })],
    [
      invoice({
        currency: 'USD',
        net: cents(3335),
        vat: cents(634),
        gross: cents(3969),
      }),
    ],
    [
      invoice({
        currency: 'USD',
        net: cents(1),
        vat: cents(0),
        gross: cents(1),
        vatRate: 0,
        partnerCountry: 'PL',
      }),
    ],
  ])(
    'always plans equal debits and credits, in positive amounts (%#)',
    (candidate) => {
      const plan = planInvoicePosting(candidate, context());

      expect(total(plan, 'debit')).toBe(total(plan, 'credit'));
      expect(
        plan.kind === 'post' && plan.lines.every((line) => line.cents >= 0),
      ).toBe(true);
      expect(
        plan.kind === 'post' && plan.lines.filter((line) => line.openItem),
      ).toHaveLength(1);
    },
  );
});
