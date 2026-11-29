import {
  expenseAccountKey,
  ONE_CENT_KEY,
  proposedExpenseAccount,
  validateChoice,
} from './kinds.js';

const EXPENSE_ACCOUNTS = ['6300', '6825', '6837'];

describe('subject keys', () => {
  it('are facts from the data, not ids', () => {
    expect(expenseAccountKey('Schulung + Reise')).toBe(
      'expense_account:Schulung + Reise',
    );
    expect(ONE_CENT_KEY).toBe('one_cent_difference');
  });
});

describe('proposedExpenseAccount', () => {
  const inChart = (account: string) => EXPENSE_ACCOUNTS.includes(account);

  it.each([
    ['Beratung Digitalisierung', '6825'],
    ['Wartung und Lizenz Paket', '6837'],
    ['Schulung + Reise', '6300'],
  ])('proposes for %s the account %s', (description, account) => {
    expect(proposedExpenseAccount(description, inChart)).toEqual({ account });
  });

  it.each([
    ['AWS Cloud Services Rechnung'],
    ['Hetzner Server Miete'],
    ['Etwas Neues'],
  ])(
    'proposes nothing for %s, where no account is more plausible than another',
    (description) => {
      expect(proposedExpenseAccount(description, inChart)).toBeNull();
    },
  );

  it('proposes nothing when the chart lacks the account', () => {
    expect(proposedExpenseAccount('Schulung + Reise', () => false)).toBeNull();
  });
});

describe('validateChoice', () => {
  it('accepts an expense account of the chart', () => {
    expect(
      validateChoice('expense_account', { account: '6825' }, EXPENSE_ACCOUNTS),
    ).toEqual({
      ok: true,
      choice: { kind: 'expense_account', account: '6825' },
    });
  });

  it.each([
    [{ account: '1200' }],
    [{ account: '9999' }],
    [{ account: 6825 }],
    [{ account: '' }],
    [{}],
    [null],
    ['6825'],
    [undefined],
  ])('refuses %j as an expense account', (answer) => {
    expect(validateChoice('expense_account', answer, EXPENSE_ACCOUNTS)).toEqual(
      {
        ok: false,
        reason: 'not_an_expense_account',
      },
    );
  });

  it('accepts the one treatment of the cent', () => {
    expect(
      validateChoice('one_cent', { treatment: 'add_to_net' }, EXPENSE_ACCOUNTS),
    ).toEqual({
      ok: true,
      choice: { kind: 'one_cent', treatment: 'add_to_net' },
    });
  });

  it.each([[{ treatment: 'ignore' }], [{}], [null]])(
    'refuses %j as a treatment of the cent',
    (answer) => {
      expect(validateChoice('one_cent', answer, EXPENSE_ACCOUNTS)).toEqual({
        ok: false,
        reason: 'unknown_treatment',
      });
    },
  );

  it('refuses a kind it does not know', () => {
    expect(validateChoice('merge_everything', {}, EXPENSE_ACCOUNTS)).toEqual({
      ok: false,
      reason: 'unknown_kind',
    });
  });

  it('keeps nothing but the fields of the kind', () => {
    const result = validateChoice(
      'expense_account',
      { account: '6825', note: 'SECRET' },
      EXPENSE_ACCOUNTS,
    );

    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
});
