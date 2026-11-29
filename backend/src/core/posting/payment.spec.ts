import { cents, type RateE4 } from '../money.js';
import type { IsoDate } from '../parse/date.js';
import type { PaymentPlan } from '../matching/payment.js';
import {
  planPaymentPosting,
  type ForeignPayment,
  type PaymentPosting,
} from './payment.js';

type Bookable = Exclude<PaymentPlan, { kind: 'hold' }>;

const match = (
  ruleId: string,
  allocations: [string, number][],
  excess = 0,
): Bookable => ({
  kind: 'match',
  ruleId,
  allocations: allocations.map(([invoiceNo, amount]) => ({
    invoiceNo,
    cents: cents(amount),
  })),
  excess: cents(excess),
});

const everyAccount = () => true;

// Lines as "account side cents [invoice]", with * on an open-item line.
function lines(posting: PaymentPosting): string[] {
  if (posting.kind !== 'post') {
    throw new Error(`expected a booking, got ${JSON.stringify(posting)}`);
  }
  return posting.lines.map(
    (line) =>
      `${line.account} ${line.side} ${line.cents}` +
      (line.invoiceNo === null ? '' : ` ${line.invoiceNo}`) +
      (line.openItem ? ' *' : ''),
  );
}

describe('planPaymentPosting', () => {
  it('books money received against the invoice it pays', () => {
    const posting = planPaymentPosting(
      cents(119000),
      match('M-EXACT', [['RE-2026-00001', 119000]]),
      everyAccount,
    );

    expect(posting).toMatchObject({ kind: 'post', ruleId: 'PAY-IN' });
    expect(lines(posting)).toEqual([
      '1800 debit 119000',
      '1200 credit 119000 RE-2026-00001 *',
    ]);
  });

  it('books money paid against the invoice it pays', () => {
    const posting = planPaymentPosting(
      cents(-11900),
      match('M-EXACT', [['ER-L00101-00001', 11900]]),
      everyAccount,
    );

    expect(posting).toMatchObject({ kind: 'post', ruleId: 'PAY-OUT' });
    expect(lines(posting)).toEqual([
      '1800 credit 11900',
      '3300 debit 11900 ER-L00101-00001 *',
    ]);
  });

  it('books one payment against each of the invoices it pays', () => {
    const posting = planPaymentPosting(
      cents(140400),
      match('M-SUM', [
        ['RE-2026-00001', 119000],
        ['RE-2026-00002', 21400],
      ]),
      everyAccount,
    );

    expect(lines(posting)).toEqual([
      '1800 debit 140400',
      '1200 credit 119000 RE-2026-00001 *',
      '1200 credit 21400 RE-2026-00002 *',
    ]);
  });

  it('books a part payment for what was paid, no more', () => {
    const posting = planPaymentPosting(
      cents(59500),
      match('M-PART', [['RE-2026-00001', 59500]]),
      everyAccount,
    );

    expect(posting).toMatchObject({ ruleId: 'PAY-IN' });
    expect(lines(posting)).toEqual([
      '1800 debit 59500',
      '1200 credit 59500 RE-2026-00001 *',
    ]);
  });

  it('books an excess to the partner, on no invoice', () => {
    const posting = planPaymentPosting(
      cents(120000),
      match('M-OVER', [['RE-2026-00001', 119000]], 1000),
      everyAccount,
    );

    expect(posting).toMatchObject({ kind: 'post', ruleId: 'PAY-OVER' });
    expect(lines(posting)).toEqual([
      '1800 debit 120000',
      '1200 credit 119000 RE-2026-00001 *',
      '1200 credit 1000 *',
    ]);
  });

  it('books an excess we paid a supplier the same way, on payables', () => {
    const posting = planPaymentPosting(
      cents(-12900),
      match('M-OVER', [['ER-L00101-00001', 11900]], 1000),
      everyAccount,
    );

    expect(posting).toMatchObject({ ruleId: 'PAY-OVER' });
    expect(lines(posting)).toEqual([
      '1800 credit 12900',
      '3300 debit 11900 ER-L00101-00001 *',
      '3300 debit 1000 *',
    ]);
  });

  it('books a bank charge to its own account', () => {
    const posting = planPaymentPosting(
      cents(-1074),
      { kind: 'fee' },
      everyAccount,
    );

    expect(posting).toMatchObject({ kind: 'post', ruleId: 'FEE' });
    expect(lines(posting)).toEqual(['1800 credit 1074', '6855 debit 1074']);
  });

  it('takes an amount of zero for money paid, not received', () => {
    const posting = planPaymentPosting(cents(0), { kind: 'fee' }, everyAccount);

    expect(lines(posting)).toEqual(['1800 credit 0', '6855 debit 0']);
  });

  it.each([['1800'], ['1200'], ['6855']])(
    'waits when the chart has no account %s',
    (missing) => {
      const plan =
        missing === '6855'
          ? ({ kind: 'fee' } as const)
          : match('M-EXACT', [['RE-2026-00001', 119000]]);

      expect(
        planPaymentPosting(
          cents(missing === '6855' ? -1074 : 119000),
          plan,
          (account) => account !== missing,
        ),
      ).toEqual({
        kind: 'hold',
        reason: 'account_not_in_chart',
        detail: { account: missing },
      });
    },
  );

  it.each([
    [119000, match('M-EXACT', [['RE-2026-00001', 119000]])],
    [120000, match('M-OVER', [['RE-2026-00001', 119000]], 1000)],
    [
      140400,
      match('M-SUM', [
        ['RE-2026-00001', 119000],
        ['RE-2026-00002', 21400],
      ]),
    ],
    [-11900, match('M-EXACT', [['ER-L00101-00001', 11900]])],
    [-1074, { kind: 'fee' } as const],
  ])('always plans equal debits and credits (%i)', (amount, plan) => {
    const posting = planPaymentPosting(cents(amount), plan, everyAccount);
    if (posting.kind !== 'post') {
      throw new Error('expected a booking');
    }
    const total = (side: string) =>
      posting.lines
        .filter((line) => line.side === side)
        .reduce((sum, line) => sum + line.cents, 0);

    expect(total('debit')).toBe(total('credit'));
    expect(total('debit')).toBe(Math.abs(amount));
  });

  describe('a payment that names no invoice, assigned to a partner', () => {
    const onAccount = (partnerType: 'customer' | 'supplier'): Bookable => ({
      kind: 'on_account',
      partnerType,
    });

    it.each([
      // Received from a customer; refunded to a customer.
      [65046, 'customer', ['1800 debit 65046', '1200 credit 65046 *']],
      [-38884, 'customer', ['1800 credit 38884', '1200 debit 38884 *']],
      // Paid to a supplier; refunded by a supplier.
      [-5000, 'supplier', ['1800 credit 5000', '3300 debit 5000 *']],
      [5000, 'supplier', ['1800 debit 5000', '3300 credit 5000 *']],
    ] as const)(
      'books %i for a %s on their account',
      (amount, type, expected) => {
        const posting = planPaymentPosting(
          cents(amount),
          onAccount(type),
          everyAccount,
        );

        expect(posting).toMatchObject({ kind: 'post', ruleId: 'PAY-ACCT' });
        expect(lines(posting)).toEqual(expected);
      },
    );
  });

  // An invoice of USD 1,080.00, booked at 1.0800 as EUR 1,000.00.
  describe('a payment in a foreign currency', () => {
    const rateOf = (rate: number) => ({
      rate: rate as RateE4,
      rateDate: '2026-04-01' as IsoDate,
    });
    const usd = (
      rate: number | undefined,
      open = 108000,
      openEur = 100000,
    ): ForeignPayment => ({
      currency: 'USD',
      rate: rate === undefined ? undefined : rateOf(rate),
      differenceAccount: '6300',
      invoice: () => ({ open: cents(open), openEur: cents(openEur) }),
    });
    const full = match('M-EXACT', [['RE-2026-00001', 108000]]);

    it('books a loss when the dollar bought fewer euros on the day of payment', () => {
      // 1,080.00 / 1.1000 = 981.818: 981.82 arrive, 1,000.00 were expected.
      const posting = planPaymentPosting(
        cents(108000),
        full,
        everyAccount,
        usd(11000),
      );

      expect(posting).toMatchObject({ kind: 'post', ruleId: 'PAY-IN+FX' });
      expect(lines(posting)).toEqual([
        '1800 debit 98182',
        '1200 credit 100000 RE-2026-00001 *',
        '6300 debit 1818',
      ]);
    });

    it('books a gain when it bought more', () => {
      // 1,080.00 / 1.0500 = 1,028.571.
      const posting = planPaymentPosting(
        cents(108000),
        full,
        everyAccount,
        usd(10500),
      );

      expect(lines(posting)).toEqual([
        '1800 debit 102857',
        '1200 credit 100000 RE-2026-00001 *',
        '6300 credit 2857',
      ]);
    });

    it('books no difference at the rate of the invoice', () => {
      const posting = planPaymentPosting(
        cents(108000),
        full,
        everyAccount,
        usd(10800),
      );

      expect(lines(posting)).toEqual([
        '1800 debit 100000',
        '1200 credit 100000 RE-2026-00001 *',
      ]);
    });

    it('keeps the amount in dollars, the rate and its day on the lines of the statement', () => {
      const posting = planPaymentPosting(
        cents(108000),
        full,
        everyAccount,
        usd(11000),
      );
      if (posting.kind !== 'post') {
        throw new Error('expected a booking');
      }

      const original = {
        currency: 'USD',
        cents: 108000,
        rate: rateOf(11000),
      };
      expect(posting.lines.map((line) => line.original)).toEqual([
        original,
        original,
        null,
      ]);
    });

    it('settles half of the invoice with half a payment', () => {
      // 540.00 / 1.1000 = 490.909 arrive for 500.00 of the booked amount.
      const posting = planPaymentPosting(
        cents(54000),
        match('M-PART', [['RE-2026-00001', 54000]]),
        everyAccount,
        usd(11000),
      );

      expect(lines(posting)).toEqual([
        '1800 debit 49091',
        '1200 credit 50000 RE-2026-00001 *',
        '6300 debit 909',
      ]);
    });

    it('closes the invoice to the cent with the last payment', () => {
      // USD 540.01 are open, booked as EUR 500.01 after the first half.
      const posting = planPaymentPosting(
        cents(54001),
        match('M-EXACT', [['RE-2026-00001', 54001]]),
        everyAccount,
        usd(11000, 54001, 50001),
      );

      // 540.01 / 1.1000 = 490.918.
      expect(lines(posting)).toEqual([
        '1800 debit 49092',
        '1200 credit 50001 RE-2026-00001 *',
        '6300 debit 909',
      ]);
    });

    it('converts an excess at the rate of the payment', () => {
      // 1,090.00 / 1.1000 = 990.909 arrive; the excess of 10.00 is 9.09.
      const posting = planPaymentPosting(
        cents(109000),
        match('M-OVER', [['RE-2026-00001', 108000]], 1000),
        everyAccount,
        usd(11000),
      );

      expect(posting).toMatchObject({ ruleId: 'PAY-OVER+FX' });
      expect(lines(posting)).toEqual([
        '1800 debit 99091',
        '1200 credit 100000 RE-2026-00001 *',
        '1200 credit 909 *',
        '6300 debit 1818',
      ]);
    });

    it('books a gain when we pay a supplier with cheaper dollars', () => {
      const posting = planPaymentPosting(
        cents(-108000),
        match('M-EXACT', [['ER-L00101-00001', 108000]]),
        everyAccount,
        usd(11000),
      );

      expect(posting).toMatchObject({ ruleId: 'PAY-OUT+FX' });
      expect(lines(posting)).toEqual([
        '1800 credit 98182',
        '3300 debit 100000 ER-L00101-00001 *',
        '6300 credit 1818',
      ]);
    });

    it('converts a bank charge in dollars, with no difference to decide', () => {
      // Why a charge does not wait for the exchange-rate account: there is
      // no invoice whose booked amount it could differ from.
      const posting = planPaymentPosting(
        cents(-1100),
        { kind: 'fee' },
        everyAccount,
        usd(11000),
      );

      expect(posting).toMatchObject({ ruleId: 'FEE+FX' });
      expect(lines(posting)).toEqual(['1800 credit 1000', '6855 debit 1000']);
    });

    it('converts a payment on account, with no difference', () => {
      const posting = planPaymentPosting(
        cents(11000),
        { kind: 'on_account', partnerType: 'customer' },
        everyAccount,
        usd(11000),
      );

      expect(posting).toMatchObject({ ruleId: 'PAY-ACCT+FX' });
      expect(lines(posting)).toEqual([
        '1800 debit 10000',
        '1200 credit 10000 *',
      ]);
    });

    it('settles nothing on an invoice on which nothing is open', () => {
      const posting = planPaymentPosting(
        cents(1000),
        match('M-OVER', [['RE-2026-00001', 0]], 1000),
        everyAccount,
        usd(10000, 0, 0),
      );

      expect(posting).toMatchObject({ kind: 'post', ruleId: 'PAY-OVER+FX' });
      expect(lines(posting)).toEqual([
        '1800 debit 1000',
        '1200 credit 0 RE-2026-00001 *',
        '1200 credit 1000 *',
      ]);
    });

    it('waits when there is no rate on or before the day', () => {
      expect(
        planPaymentPosting(cents(108000), full, everyAccount, usd(undefined)),
      ).toEqual({
        kind: 'hold',
        reason: 'no_exchange_rate',
        detail: { currency: 'USD' },
      });
    });

    it('waits when the account for the difference is not in the chart', () => {
      expect(
        planPaymentPosting(
          cents(108000),
          full,
          (account) => account !== '6300',
          usd(11000),
        ),
      ).toEqual({
        kind: 'hold',
        reason: 'account_not_in_chart',
        detail: { account: '6300' },
      });
    });

    it.each([[10500], [10800], [11000], [10889]])(
      'always plans equal debits and credits (rate %i)',
      (rate) => {
        const posting = planPaymentPosting(
          cents(109000),
          match('M-OVER', [['RE-2026-00001', 108000]], 1000),
          everyAccount,
          usd(rate),
        );
        if (posting.kind !== 'post') {
          throw new Error('expected a booking');
        }
        const total = (side: string) =>
          posting.lines
            .filter((line) => line.side === side)
            .reduce((sum, line) => sum + line.cents, 0);

        expect(total('debit')).toBe(total('credit'));
      },
    );
  });
});
