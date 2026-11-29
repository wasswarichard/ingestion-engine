import { cents } from '../money.js';
import {
  planPayment,
  type InvoiceToPay,
  type MatchingAnswers,
  type PaymentToMatch,
} from './payment.js';

const outgoing = (
  open: number,
  change: Partial<InvoiceToPay> = {},
): InvoiceToPay => ({
  direction: 'outgoing',
  currency: 'EUR',
  open: cents(open),
  booked: true,
  ...change,
});

// What is open: two invoices we sent, one we received.
const INVOICES: Record<string, InvoiceToPay> = {
  'RE-2026-00001': outgoing(119000),
  'RE-2026-00002': outgoing(21400),
  'ER-L00101-00001': { ...outgoing(11900), direction: 'incoming' },
};

const payment = (
  amount: number,
  reference: string | null,
  change: Partial<PaymentToMatch> = {},
): PaymentToMatch => ({
  amount: cents(amount),
  currency: 'EUR',
  reference,
  counterpartyIban: 'DE00',
  ...change,
});

// Nothing decided yet.
const NO_ANSWERS: MatchingAnswers = { foreignCurrency: false, onAccount: null };

const plan = (
  candidate: PaymentToMatch,
  invoices: Record<string, InvoiceToPay> = INVOICES,
  answers: MatchingAnswers = NO_ANSWERS,
) => planPayment(candidate, (invoiceNo) => invoices[invoiceNo], answers);

describe('planPayment', () => {
  it('matches the exact amount to the one invoice named', () => {
    expect(plan(payment(119000, 'RE-2026-00001'))).toEqual({
      kind: 'match',
      ruleId: 'M-EXACT',
      allocations: [{ invoiceNo: 'RE-2026-00001', cents: 119000 }],
      excess: 0,
    });
  });

  it.each([
    ['RE2026-00001'],
    ['Zahlung RE-2026-00001 danke'],
    ['Zahlung RE2026-00001 danke'],
  ])('matches %j too, and says the number had to be read', (reference) => {
    expect(plan(payment(119000, reference))).toMatchObject({
      kind: 'match',
      ruleId: 'M-NORM',
      allocations: [{ invoiceNo: 'RE-2026-00001', cents: 119000 }],
    });
  });

  it('matches a payment we made to an invoice we received', () => {
    expect(plan(payment(-11900, 'ER-L00101-00001'))).toEqual({
      kind: 'match',
      ruleId: 'M-EXACT',
      allocations: [{ invoiceNo: 'ER-L00101-00001', cents: 11900 }],
      excess: 0,
    });
  });

  it('splits one payment over two invoices when it is their sum', () => {
    expect(plan(payment(140400, 'RE-2026-00001 + RE-2026-00002'))).toEqual({
      kind: 'match',
      ruleId: 'M-SUM',
      allocations: [
        { invoiceNo: 'RE-2026-00001', cents: 119000 },
        { invoiceNo: 'RE-2026-00002', cents: 21400 },
      ],
      excess: 0,
    });
  });

  it.each([[140399], [140401], [119000]])(
    'waits when %i is not the sum of the two invoices named',
    (amount) => {
      expect(plan(payment(amount, 'RE-2026-00001 + RE-2026-00002'))).toEqual({
        kind: 'hold',
        reason: 'amounts_do_not_add_up',
        detail: {},
      });
    },
  );

  it.each([[59500], [1], [118999]])(
    'books a lower payment of %i as a part; the rest stays open',
    (amount) => {
      expect(plan(payment(amount, 'RE-2026-00001'))).toEqual({
        kind: 'match',
        ruleId: 'M-PART',
        allocations: [{ invoiceNo: 'RE-2026-00001', cents: amount }],
        excess: 0,
      });
    },
  );

  it('settles the invoice and reports the excess of a higher payment', () => {
    expect(plan(payment(120000, 'RE-2026-00001'))).toEqual({
      kind: 'match',
      ruleId: 'M-OVER',
      allocations: [{ invoiceNo: 'RE-2026-00001', cents: 119000 }],
      excess: 1000,
    });
  });

  describe('the bank’s own charges', () => {
    const fee = (change: Partial<PaymentToMatch> = {}) =>
      payment(-1074, 'Kontoführung', { counterpartyIban: null, ...change });

    it('recognises a charge', () => {
      expect(plan(fee())).toEqual({ kind: 'fee' });
      expect(plan(fee({ reference: ' Kontoführung ' }))).toEqual({
        kind: 'fee',
      });
    });

    it.each([
      ['money received', { amount: cents(1074) }],
      ['an amount of zero', { amount: cents(0) }],
      ['a counterparty account', { counterpartyIban: 'DE00' }],
      ['another text', { reference: 'Kontoführung Q3' }],
      ['no text', { reference: null }],
    ])('does not take %s for a charge', (_label, change) => {
      expect(plan(fee(change))).toEqual({
        kind: 'hold',
        reason: 'no_invoice_reference',
        detail: {},
      });
    });
  });

  describe('what waits', () => {
    it.each([['Rechnung'], ['Rückerstattung Gutschrift'], [null], ['']])(
      'a payment whose reference %j names no invoice',
      (reference) => {
        expect(plan(payment(65046, reference))).toEqual({
          kind: 'hold',
          reason: 'no_invoice_reference',
          detail: {},
        });
      },
    );

    it('a payment in another currency, even for a known invoice', () => {
      expect(
        plan(payment(119000, 'RE-2026-00001', { currency: 'USD' })),
      ).toEqual({
        kind: 'hold',
        reason: 'foreign_currency_payment',
        detail: { currency: 'USD' },
      });
    });

    it('a payment that names an invoice that does not exist', () => {
      expect(plan(payment(119000, 'RE-2026-09999'))).toEqual({
        kind: 'hold',
        reason: 'unknown_invoice',
        detail: { invoiceNo: 'RE-2026-09999' },
      });
    });

    it('a payment that names one known and one unknown invoice', () => {
      expect(
        plan(payment(140400, 'RE-2026-00001 + RE-2026-09999')),
      ).toMatchObject({ kind: 'hold', reason: 'unknown_invoice' });
    });

    it.each([
      ['money received for an invoice we received', 11900, 'ER-L00101-00001'],
      ['money paid for an invoice we sent', -119000, 'RE-2026-00001'],
      ['an amount of zero for an invoice we sent', 0, 'RE-2026-00001'],
    ])('%s', (_label, amount, reference) => {
      expect(plan(payment(amount, reference))).toEqual({
        kind: 'hold',
        reason: 'direction_does_not_fit',
        detail: { invoiceNo: reference },
      });
    });

    it('a payment in EUR for an invoice in another currency', () => {
      const invoices = {
        'RE-2026-00001': outgoing(119000, { currency: 'USD' }),
      };

      expect(plan(payment(119000, 'RE-2026-00001'), invoices)).toEqual({
        kind: 'hold',
        reason: 'currency_differs',
        detail: { invoiceNo: 'RE-2026-00001' },
      });
    });

    it('a payment for an invoice that itself waits for a decision', () => {
      const invoices = { 'RE-2026-00001': outgoing(119000, { booked: false }) };

      expect(plan(payment(119000, 'RE-2026-00001'), invoices)).toEqual({
        kind: 'hold',
        reason: 'invoice_not_booked',
        detail: { invoiceNo: 'RE-2026-00001' },
      });
    });

    it.each([[0], [-5000]])(
      'a payment for an invoice on which %i is open',
      (open) => {
        const invoices = { 'RE-2026-00001': outgoing(open) };

        expect(plan(payment(119000, 'RE-2026-00001'), invoices)).toEqual({
          kind: 'hold',
          reason: 'nothing_open_on_invoice',
          detail: { invoiceNo: 'RE-2026-00001' },
        });
      },
    );
  });

  it('never allocates more than was paid, and accounts for all of it', () => {
    const cases: [number, string][] = [
      [119000, 'RE-2026-00001'],
      [59500, 'RE-2026-00001'],
      [120000, 'RE-2026-00001'],
      [140400, 'RE-2026-00001 + RE-2026-00002'],
      [-11900, 'ER-L00101-00001'],
    ];
    for (const [amount, reference] of cases) {
      const result = plan(payment(amount, reference));
      if (result.kind !== 'match') {
        throw new Error('expected a match');
      }
      const allocated = result.allocations.reduce(
        (sum, allocation) => sum + allocation.cents,
        0,
      );
      expect(allocated + result.excess).toBe(Math.abs(amount));
    }
  });

  describe('once the finance lead has answered', () => {
    const usd = { 'RE-2026-00001': outgoing(108000, { currency: 'USD' }) };
    const foreign: MatchingAnswers = { foreignCurrency: true, onAccount: null };

    it('matches a payment in a foreign currency like any other', () => {
      expect(
        plan(
          payment(108000, 'RE-2026-00001', { currency: 'USD' }),
          usd,
          foreign,
        ),
      ).toEqual({
        kind: 'match',
        ruleId: 'M-EXACT',
        allocations: [{ invoiceNo: 'RE-2026-00001', cents: 108000 }],
        excess: 0,
      });
    });

    it('still refuses dollars for an invoice in EUR', () => {
      expect(
        plan(
          payment(119000, 'RE-2026-00001', { currency: 'USD' }),
          INVOICES,
          foreign,
        ),
      ).toMatchObject({ kind: 'hold', reason: 'currency_differs' });
    });

    it.each([['customer'], ['supplier']] as const)(
      'puts a payment without an invoice number on the account of the %s it was assigned to',
      (partnerType) => {
        expect(
          plan(payment(65046, 'Rechnung'), INVOICES, {
            foreignCurrency: false,
            onAccount: partnerType,
          }),
        ).toEqual({ kind: 'on_account', partnerType });
      },
    );

    it('still reads the invoice number of a payment that has one', () => {
      expect(
        plan(payment(119000, 'RE-2026-00001'), INVOICES, {
          foreignCurrency: false,
          onAccount: 'customer',
        }),
      ).toMatchObject({ kind: 'match', ruleId: 'M-EXACT' });
    });

    it('takes the bank’s charge for a charge, whatever was assigned', () => {
      expect(
        plan(
          payment(-1074, 'Kontoführung', { counterpartyIban: null }),
          INVOICES,
          {
            foreignCurrency: false,
            onAccount: 'customer',
          },
        ),
      ).toEqual({ kind: 'fee' });
    });

    it.each([
      ['RE-2026-09999', 119000, 'unknown_invoice'],
      ['ER-L00101-00001', 11900, 'direction_does_not_fit'],
      ['RE-2026-00001 RE-2026-00002', 100, 'amounts_do_not_add_up'],
    ])(
      'puts a payment that names %s and cannot pay it on the account it was assigned to',
      (reference, amount, reason) => {
        expect(plan(payment(amount, reference))).toMatchObject({
          kind: 'hold',
          reason,
        });
        expect(
          plan(payment(amount, reference), INVOICES, {
            foreignCurrency: false,
            onAccount: 'customer',
          }),
        ).toEqual({ kind: 'on_account', partnerType: 'customer' });
      },
    );

    it.each([
      ['in another currency', { currency: 'USD' }, 'currency_differs'],
      ['with nothing open', { open: cents(0) }, 'nothing_open_on_invoice'],
    ])(
      'puts a payment that names an invoice %s on the account it was assigned to',
      (_label, change, reason) => {
        const invoices = { 'RE-2026-00001': outgoing(119000, change) };
        const candidate = payment(119000, 'RE-2026-00001');

        expect(plan(candidate, invoices)).toMatchObject({
          kind: 'hold',
          reason,
        });
        expect(
          plan(candidate, invoices, {
            foreignCurrency: false,
            onAccount: 'customer',
          }),
        ).toEqual({ kind: 'on_account', partnerType: 'customer' });
      },
    );

    it('does not put a payment on account while its invoice only waits', () => {
      const invoices = { 'RE-2026-00001': outgoing(119000, { booked: false }) };

      expect(
        plan(payment(119000, 'RE-2026-00001'), invoices, {
          foreignCurrency: false,
          onAccount: 'customer',
        }),
      ).toMatchObject({ kind: 'hold', reason: 'invoice_not_booked' });
    });

    it('keeps an assigned payment in a foreign currency waiting for that answer', () => {
      expect(
        plan(payment(65046, 'Rechnung', { currency: 'USD' }), INVOICES, {
          foreignCurrency: false,
          onAccount: 'customer',
        }),
      ).toMatchObject({ kind: 'hold', reason: 'foreign_currency_payment' });
    });

    it('says which currency an assigned payment waits for', () => {
      expect(
        plan(payment(65046, 'Rechnung', { currency: 'USD' }), INVOICES, {
          foreignCurrency: false,
          onAccount: 'supplier',
        }),
      ).toEqual({
        kind: 'hold',
        reason: 'foreign_currency_payment',
        detail: { currency: 'USD' },
      });
    });
  });
});
