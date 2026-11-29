import { cents } from '../money.js';
import type { PaymentPlan } from '../matching/payment.js';
import { planPaymentPosting, type PaymentPosting } from './payment.js';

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
});
