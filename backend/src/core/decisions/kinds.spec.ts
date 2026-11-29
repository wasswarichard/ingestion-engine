import {
  countryKey,
  expenseAccountKey,
  FX_DIFFERENCE_KEY,
  mergeKey,
  ONE_CENT_KEY,
  OVERPAYMENTS_KEY,
  partnersNamed,
  paymentKey,
  proposedCountry,
  proposedExpenseAccount,
  reducedKey,
  validateChoice,
  type ChoiceContext,
} from './kinds.js';

const CONTEXT: ChoiceContext = {
  expenseAccounts: ['6300', '6825', '6837'],
  partnerNos: ['K00001', 'K00004', 'K00161', 'L00101'],
  subject: { partners: ['K00004', 'K00161'] },
};

describe('subject keys', () => {
  it('are facts from the data, not ids', () => {
    expect(expenseAccountKey('Schulung + Reise')).toBe(
      'expense_account:Schulung + Reise',
    );
    expect(ONE_CENT_KEY).toBe('one_cent_difference');
    expect(FX_DIFFERENCE_KEY).toBe('fx_difference_account');
    expect(OVERPAYMENTS_KEY).toBe('overpayments');
    expect(paymentKey('TX-0042')).toBe('payment:TX-0042');
    expect(reducedKey('RE-2026-00007')).toBe(
      'reduced_after_payment:RE-2026-00007',
    );
    expect(countryKey('K00018')).toBe('partner_country:K00018');
  });

  it('name a group of partners the same way in whatever order they come', () => {
    const numbers = ['K00161', 'K00004'];

    expect(mergeKey(numbers)).toBe('partner_merge:K00004+K00161');
    expect(numbers).toEqual(['K00161', 'K00004']);
  });
});

describe('proposedExpenseAccount', () => {
  const inChart = (account: string) =>
    CONTEXT.expenseAccounts.includes(account);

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
    ['constructor'],
  ])(
    'proposes nothing for %s, where no account is more plausible than another',
    (description) => {
      expect(proposedExpenseAccount(description, inChart)).toBeNull();
    },
  );

  it('proposes nothing for a description it does not know, whatever the chart has', () => {
    expect(proposedExpenseAccount('Etwas Neues', () => true)).toBeNull();
  });

  it('proposes nothing when the chart lacks the account', () => {
    expect(proposedExpenseAccount('Schulung + Reise', () => false)).toBeNull();
  });
});

describe('partnersNamed', () => {
  const partners = [
    { partnerNo: 'K00002', name: 'Weber Systeme GmbH' },
    { partnerNo: 'K00001', name: 'Becker Service GmbH & Co. KG' },
    { partnerNo: 'K00003', name: 'Becker Service  AG ' },
    { partnerNo: 'K00004', name: 'Becker Servicepartner GmbH' },
    { partnerNo: 'L00101', name: 'Müller Montage e.K.' },
  ];

  it.each([
    // The statement dropped the legal form.
    ['Weber Systeme', ['K00002']],
    // The full name, in other case and spacing.
    ['  müller  montage E.K.', ['L00101']],
    // Two partners begin with it; a longer word does not count.
    ['Becker Service', ['K00001', 'K00003']],
    ['Fischer Logistik', []],
    ['Weber', ['K00002']],
    ['', []],
    [null, []],
  ])('for %j finds %j', (name, expected) => {
    expect(partnersNamed(name, partners)).toEqual(expected);
  });
});

describe('partnersNamed, in detail', () => {
  it('gives the partner numbers sorted, whatever the order of the partners', () => {
    expect(
      partnersNamed('Nord Bau', [
        { partnerNo: 'L00102', name: 'Nord Bau GmbH' },
        { partnerNo: 'K00007', name: 'Nord Bau AG' },
      ]),
    ).toEqual(['K00007', 'L00102']);
  });

  it.each([[null], [''], ['  ']])(
    'does not take the missing name %j for a partner without a name',
    (name) => {
      expect(
        partnersNamed(name, [{ partnerNo: 'K00009', name: '  ' }]),
      ).toEqual([]);
    },
  );

  it('does not take ss for ß', () => {
    expect(
      partnersNamed('Gross Bau', [
        { partnerNo: 'K00010', name: 'Groß Bau GmbH' },
      ]),
    ).toEqual([]);
  });
});

describe('proposedCountry', () => {
  it.each([['DE123456789'], ['DE 123 456 789']])(
    'proposes Germany for the VAT id %s',
    (vatId) => {
      expect(proposedCountry(vatId)).toEqual({ country: 'DE' });
    },
  );

  it.each([
    ['ATU12345678'],
    ['DE12345678'],
    ['DE1234567890'],
    ['XDE123456789'],
    ['n/a'],
    [''],
    [null],
  ])('proposes nothing for the VAT id %j', (vatId) => {
    expect(proposedCountry(vatId)).toBeNull();
  });
});

describe('validateChoice', () => {
  it.each([['expense_account'], ['fx_difference_account']] as const)(
    'accepts an expense account of the chart for %s',
    (kind) => {
      expect(validateChoice(kind, { account: '6825' }, CONTEXT)).toEqual({
        ok: true,
        choice: { kind, account: '6825' },
      });
    },
  );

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
    for (const kind of ['expense_account', 'fx_difference_account']) {
      expect(validateChoice(kind, answer, CONTEXT)).toEqual({
        ok: false,
        reason: 'not_an_expense_account',
      });
    }
  });

  it('accepts the one treatment of the cent', () => {
    expect(
      validateChoice('one_cent', { treatment: 'add_to_net' }, CONTEXT),
    ).toEqual({
      ok: true,
      choice: { kind: 'one_cent', treatment: 'add_to_net' },
    });
  });

  it.each([[{ treatment: 'ignore' }], [{}], [null]])(
    'refuses %j as a treatment of the cent',
    (answer) => {
      expect(validateChoice('one_cent', answer, CONTEXT)).toEqual({
        ok: false,
        reason: 'unknown_treatment',
      });
    },
  );

  it('accepts a partner the customer has for a payment', () => {
    expect(
      validateChoice('unassigned_payment', { partnerNo: 'K00001' }, CONTEXT),
    ).toEqual({
      ok: true,
      choice: { kind: 'unassigned_payment', partnerNo: 'K00001' },
    });
  });

  it.each([[{ partnerNo: 'K99999' }], [{ partnerNo: 1 }], [{}], [null]])(
    'refuses %j as the partner of a payment',
    (answer) => {
      expect(validateChoice('unassigned_payment', answer, CONTEXT)).toEqual({
        ok: false,
        reason: 'unknown_partner',
      });
    },
  );

  it.each([
    ['overpayments', 'keep_as_credit'],
    ['overpayments', 'refund'],
    ['reduced_after_payment', 'keep_as_credit'],
    ['reduced_after_payment', 'refund'],
  ] as const)('accepts for %s the treatment %s', (kind, treatment) => {
    expect(validateChoice(kind, { treatment }, CONTEXT)).toEqual({
      ok: true,
      choice: { kind, treatment },
    });
  });

  it.each([[{ treatment: 'add_to_net' }], [{ treatment: null }], [{}]])(
    'refuses %j as what happens to a credit',
    (answer) => {
      for (const kind of ['overpayments', 'reduced_after_payment']) {
        expect(validateChoice(kind, answer, CONTEXT)).toEqual({
          ok: false,
          reason: 'unknown_treatment',
        });
      }
    },
  );

  it.each([['K00004'], ['K00161'], [null]])(
    'accepts %j as the partner to keep: one of the group, or none',
    (keep) => {
      expect(validateChoice('partner_merge', { keep }, CONTEXT)).toEqual({
        ok: true,
        choice: { kind: 'partner_merge', keep },
      });
    },
  );

  it.each([[{ keep: 'K00001' }], [{ keep: 4 }], [{}], [null]])(
    'refuses %j as the partner to keep',
    (answer) => {
      expect(validateChoice('partner_merge', answer, CONTEXT)).toEqual({
        ok: false,
        reason: 'not_one_of_the_partners',
      });
    },
  );

  it('refuses a partner to keep that is not text, even when the decision lists it', () => {
    expect(
      validateChoice(
        'partner_merge',
        { keep: 7 },
        { ...CONTEXT, subject: { partners: [7, 'K00004'] } },
      ),
    ).toEqual({ ok: false, reason: 'not_one_of_the_partners' });
  });

  it('refuses any partner to keep when the decision lists none', () => {
    expect(
      validateChoice(
        'partner_merge',
        { keep: 'K00004' },
        { ...CONTEXT, subject: {} },
      ),
    ).toEqual({ ok: false, reason: 'not_one_of_the_partners' });
  });

  it('accepts a country code', () => {
    expect(
      validateChoice('partner_country', { country: 'DE' }, CONTEXT),
    ).toEqual({
      ok: true,
      choice: { kind: 'partner_country', country: 'DE' },
    });
  });

  it.each([
    [{ country: 'Germany' }],
    [{ country: 'de' }],
    [{ country: 'DE1' }],
    [{ country: '1DE' }],
    [{ country: ['DE'] }],
    [{ country: 49 }],
    [{}],
  ])('refuses %j as a country', (answer) => {
    expect(validateChoice('partner_country', answer, CONTEXT)).toEqual({
      ok: false,
      reason: 'not_a_country_code',
    });
  });

  it('refuses a kind it does not know', () => {
    expect(validateChoice('merge_everything', {}, CONTEXT)).toEqual({
      ok: false,
      reason: 'unknown_kind',
    });
  });

  it('keeps nothing but the fields of the kind', () => {
    const result = validateChoice(
      'expense_account',
      { account: '6825', note: 'SECRET' },
      CONTEXT,
    );

    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
});
