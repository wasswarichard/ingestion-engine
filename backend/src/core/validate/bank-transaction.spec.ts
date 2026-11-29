import { validateBankTransaction } from './bank-transaction.js';

const GOOD = {
  id: 'TX000001',
  booking_date: '2026-04-01',
  value_date: '2026-04-02',
  amount: '1190.00',
  currency: 'EUR',
  counterparty_name: 'Prüfstand Süd GmbH',
  counterparty_iban: 'DE00000000000000000001',
  reference: 'RE-2026-00001',
};

describe('validateBankTransaction', () => {
  it('reads a transaction and reports nothing', () => {
    expect(validateBankTransaction(GOOD)).toEqual({
      ok: true,
      value: {
        txId: 'TX000001',
        bookingDate: '2026-04-01',
        valueDate: '2026-04-02',
        amount: 119000,
        currency: 'EUR',
        counterpartyName: 'Prüfstand Süd GmbH',
        counterpartyIban: 'DE00000000000000000001',
        reference: 'RE-2026-00001',
      },
      findings: [],
    });
  });

  it('reads money paid as a negative amount', () => {
    const result = validateBankTransaction({ ...GOOD, amount: '-10.74' });

    expect(result.ok && result.value.amount).toBe(-1074);
  });

  it('loads a transaction without counterparty or reference', () => {
    const result = validateBankTransaction({
      ...GOOD,
      counterparty_name: '',
      counterparty_iban: '',
      reference: ' ',
    });

    expect(result.ok && result.value).toMatchObject({
      counterpartyName: null,
      counterpartyIban: null,
      reference: null,
    });
    expect(result.findings).toEqual([]);
  });

  it.each([
    [{ id: '' }, 'transaction_id_missing', 'id'],
    [{ id: 7 }, 'transaction_id_missing', 'id'],
    [{ booking_date: '' }, 'booking_date_invalid', 'booking_date'],
    [{ booking_date: '2026-02-30' }, 'booking_date_invalid', 'booking_date'],
    [{ value_date: '' }, 'value_date_invalid', 'value_date'],
    [{ value_date: 'soon' }, 'value_date_invalid', 'value_date'],
    [{ amount: '' }, 'amount_invalid', 'amount'],
    [{ amount: '1.190,00' }, 'amount_invalid', 'amount'],
    [{ amount: 1190 }, 'amount_invalid', 'amount'],
    [{ amount: '0.00' }, 'amount_zero', 'amount'],
    [{ currency: '' }, 'currency_invalid', 'currency'],
    [{ currency: 'eur' }, 'currency_invalid', 'currency'],
    [{ currency: 'XEUR' }, 'currency_invalid', 'currency'],
    [{ currency: 'EUR1' }, 'currency_invalid', 'currency'],
  ])('rejects %j as %s', (change, reason, field) => {
    expect(validateBankTransaction({ ...GOOD, ...change })).toEqual({
      ok: false,
      reason,
      findings: [{ code: reason, severity: 'error', detail: { field } }],
    });
  });

  it('reports a value date before the booking date and loads the row', () => {
    const result = validateBankTransaction({
      ...GOOD,
      value_date: '2026-03-31',
    });

    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([
      {
        code: 'value_before_booking_date',
        severity: 'warning',
        detail: { field: 'value_date' },
      },
    ]);
  });

  it('accepts the two dates on the same day', () => {
    expect(
      validateBankTransaction({ ...GOOD, value_date: '2026-04-01' }).findings,
    ).toEqual([]);
  });
});
