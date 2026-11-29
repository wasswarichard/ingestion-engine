import { validateAccount } from './account.js';

describe('validateAccount', () => {
  it.each([
    [{ account: '1200', name: 'Forderungen', type: 'asset' }],
    [{ account: '3300', name: 'Verbindlichkeiten', type: 'liability' }],
    [{ account: '4400', name: 'Erlöse 19 % USt', type: 'revenue' }],
    [{ account: '6310', name: 'Miete', type: 'expense' }],
    [{ account: ' 0420 ', name: ' Büro ', type: ' asset ' }],
  ])('reads %j', (fields) => {
    const result = validateAccount(fields);

    expect(result).toEqual({
      ok: true,
      value: {
        number: fields.account.trim(),
        name: fields.name.trim(),
        type: fields.type.trim(),
      },
      findings: [],
    });
  });

  it('keeps a leading zero: the number is a label, not a quantity', () => {
    const result = validateAccount({
      account: '0420',
      name: 'A',
      type: 'asset',
    });

    expect(result.ok && result.value.number).toBe('0420');
  });

  it.each([
    [
      { account: '', name: 'A', type: 'asset' },
      'account_number_invalid',
      'account',
    ],
    [
      { account: '120', name: 'A', type: 'asset' },
      'account_number_invalid',
      'account',
    ],
    [
      { account: '12000', name: 'A', type: 'asset' },
      'account_number_invalid',
      'account',
    ],
    [
      { account: '12A0', name: 'A', type: 'asset' },
      'account_number_invalid',
      'account',
    ],
    [{ name: 'A', type: 'asset' }, 'account_number_invalid', 'account'],
    [{ account: '1200', name: '', type: 'asset' }, 'name_missing', 'name'],
    [{ account: '1200', type: 'asset' }, 'name_missing', 'name'],
    [{ account: '1200', name: 'A', type: '' }, 'account_type_unknown', 'type'],
    [
      { account: '1200', name: 'A', type: 'Asset' },
      'account_type_unknown',
      'type',
    ],
    [
      { account: '1200', name: 'A', type: 'equity' },
      'account_type_unknown',
      'type',
    ],
    [{ account: '1200', name: 'A' }, 'account_type_unknown', 'type'],
  ])('rejects %j as %s', (fields, reason, field) => {
    expect(validateAccount(fields)).toEqual({
      ok: false,
      reason,
      findings: [{ code: reason, severity: 'error', detail: { field } }],
    });
  });
});
