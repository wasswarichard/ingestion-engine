import {
  findDuplicatePartners,
  ibanChecksumHolds,
  validatePartner,
} from './partner.js';

// A partner with nothing to report. DE89370400440532013000 is the example
// account number of the IBAN standard; its checksum holds.
const GOOD = {
  partner_no: 'K00001',
  name: 'Prüfstand Süd GmbH',
  type: 'customer',
  country: 'DE',
  vat_id: 'DE123456789',
  iban: 'DE89370400440532013000',
  email: 'a@test.example',
  contact_person: 'Änne Test',
  city: 'Köln',
  created: '01.02.2024',
};

function codes(fields: Record<string, unknown>): string[] {
  return validatePartner(fields).findings.map(
    (item) => `${item.severity}:${item.code}`,
  );
}

describe('ibanChecksumHolds', () => {
  it.each([
    ['DE89370400440532013000'],
    ['GB82WEST12345698765432'],
    ['AT611904300234573201'],
    ['FR1420041010050500013M02606'],
    ['NL91ABNA0417164300'],
  ])('holds for the published example %s', (iban) => {
    expect(ibanChecksumHolds(iban)).toBe(true);
  });

  it.each([
    ['DE89370400440532013001'],
    ['DE88370400440532013000'],
    ['DE00000000000000000001'],
    ['GB82WEST12345698765433'],
  ])('fails for %s', (iban) => {
    expect(ibanChecksumHolds(iban)).toBe(false);
  });
});

describe('validatePartner', () => {
  it('reads a complete partner and reports nothing', () => {
    expect(validatePartner(GOOD)).toEqual({
      ok: true,
      value: {
        partnerNo: 'K00001',
        name: 'Prüfstand Süd GmbH',
        type: 'customer',
        country: 'DE',
        vatId: 'DE123456789',
        iban: 'DE89370400440532013000',
        email: 'a@test.example',
        contactPerson: 'Änne Test',
        city: 'Köln',
        createdOn: '2024-02-01',
      },
      findings: [],
    });
  });

  it('trims the name, so a trailing space does not make a different partner', () => {
    const result = validatePartner({ ...GOOD, name: 'Prüfstand Süd GmbH ' });

    expect(result.ok && result.value.name).toBe('Prüfstand Süd GmbH');
  });

  it('reads a supplier', () => {
    const result = validatePartner({
      ...GOOD,
      partner_no: 'L00101',
      type: 'supplier',
    });

    expect(result.ok && result.value.type).toBe('supplier');
    expect(result.findings).toEqual([]);
  });

  it.each([
    [{ ...GOOD, partner_no: '' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, partner_no: 'K0001' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, partner_no: 'K000001' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, partner_no: 'X00001' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, partner_no: 'k00001' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, partner_no: 'XK00001' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, partner_no: 'K0000A' }, 'partner_no_invalid', 'partner_no'],
    [{ ...GOOD, name: '' }, 'name_missing', 'name'],
    [{ ...GOOD, name: '   ' }, 'name_missing', 'name'],
    [{ ...GOOD, type: '' }, 'partner_type_unknown', 'type'],
    [{ ...GOOD, type: 'Customer' }, 'partner_type_unknown', 'type'],
    [{ ...GOOD, type: 'both' }, 'partner_type_unknown', 'type'],
  ])('rejects %j as %s', (fields, reason, field) => {
    expect(validatePartner(fields)).toEqual({
      ok: false,
      reason,
      findings: [{ code: reason, severity: 'error', detail: { field } }],
    });
  });

  it('checks the partner number before the name, and the name before the type', () => {
    const empty = validatePartner({});
    expect(empty.ok ? '' : empty.reason).toBe('partner_no_invalid');
    const noName = validatePartner({ partner_no: 'K00001' });
    expect(noName.ok ? '' : noName.reason).toBe('name_missing');
  });

  it.each([
    [{ type: 'supplier' }, ['warning:partner_type_mismatch']],
    [{ partner_no: 'L00101' }, ['warning:partner_type_mismatch']],
    [{ country: '' }, ['warning:country_missing']],
    [{ country: 'Germany' }, ['warning:country_invalid']],
    [{ country: 'de' }, ['warning:country_invalid']],
    [{ country: 'D' }, ['warning:country_invalid']],
    [{ country: 'DEU' }, ['warning:country_invalid']],
    [{ country: 'xDE' }, ['warning:country_invalid']],
    [{ vat_id: '' }, ['warning:vat_id_missing']],
    [{ vat_id: 'n/a' }, ['warning:vat_id_missing']],
    [{ vat_id: 'N/A' }, ['warning:vat_id_missing']],
    [{ vat_id: 'na' }, ['warning:vat_id_missing']],
    [{ vat_id: '-' }, ['warning:vat_id_missing']],
    [{ vat_id: 'none' }, ['warning:vat_id_missing']],
    [{ vat_id: 'DE12345' }, ['warning:vat_id_invalid']],
    [{ vat_id: 'DE1234567' }, ['warning:vat_id_invalid']],
    [{ vat_id: 'DE1234567890123' }, ['warning:vat_id_invalid']],
    [{ vat_id: '123456789' }, ['warning:vat_id_invalid']],
    [{ vat_id: 'DE 123456789' }, ['warning:vat_id_invalid']],
    [{ vat_id: '-DE123456789' }, ['warning:vat_id_invalid']],
    [{ vat_id: 'ATU12345678' }, ['warning:vat_id_country_mismatch']],
    [{ iban: '' }, ['warning:iban_missing']],
    [{ iban: 'DE89' }, ['warning:iban_invalid']],
    [{ iban: 'de89370400440532013000' }, ['warning:iban_invalid']],
    [{ iban: 'DE89 3704 0044 0532 0130 00' }, ['warning:iban_invalid']],
    [{ iban: '89DE370400440532013000' }, ['warning:iban_invalid']],
    [{ iban: 'DE89370400440532013000-' }, ['warning:iban_invalid']],
    // A letter where the second check digit belongs.
    [{ iban: 'DE8X370400440532013000' }, ['warning:iban_invalid']],
    [{ iban: 'DE00000000000000000001' }, ['info:iban_checksum_failed']],
    [{ created: '31.02.2024' }, ['warning:created_date_invalid']],
    [{ created: 'last year' }, ['warning:created_date_invalid']],
  ])('loads the partner with %j and reports %j', (change, expected) => {
    const result = validatePartner({ ...GOOD, ...change });

    expect(result.ok).toBe(true);
    expect(codes({ ...GOOD, ...change })).toEqual(expected);
  });

  it('names the field in every finding', () => {
    const result = validatePartner({
      ...GOOD,
      country: '',
      vat_id: 'n/a',
      iban: '',
      created: 'x',
    });

    expect(result.findings.map((item) => item.detail)).toEqual([
      { field: 'country' },
      { field: 'vat_id' },
      { field: 'iban' },
      { field: 'created' },
    ]);
  });

  it.each([
    [{ type: 'supplier' }, 'type'],
    [{ country: 'Germany' }, 'country'],
    [{ vat_id: 'DE12345' }, 'vat_id'],
    [{ vat_id: 'ATU12345678' }, 'vat_id'],
    [{ iban: 'DE89' }, 'iban'],
    [{ iban: 'DE00000000000000000001' }, 'iban'],
  ])('names the field of what it reports for %j: %s', (change, field) => {
    const result = validatePartner({ ...GOOD, ...change });

    expect(result.findings.map((item) => item.detail)).toEqual([{ field }]);
  });

  it('keeps a value that looks wrong exactly as exported', () => {
    const result = validatePartner({
      ...GOOD,
      country: 'Germany',
      vat_id: 'n/a',
      iban: 'not-an-iban',
    });

    expect(result.ok && result.value).toMatchObject({
      country: 'Germany',
      vatId: 'n/a',
      iban: 'not-an-iban',
    });
  });

  it('stores what the export leaves empty as nothing', () => {
    const result = validatePartner({
      partner_no: 'K00001',
      name: 'A',
      type: 'customer',
      country: '',
      vat_id: '',
      iban: '',
      email: '',
      contact_person: ' ',
      city: '',
      created: '',
    });

    expect(result.ok && result.value).toEqual({
      partnerNo: 'K00001',
      name: 'A',
      type: 'customer',
      country: null,
      vatId: null,
      iban: null,
      email: null,
      contactPerson: null,
      city: null,
      createdOn: null,
    });
  });

  it('does not report a missing creation date, city, e-mail or contact', () => {
    expect(
      codes({ ...GOOD, created: '', city: '', email: '', contact_person: '' }),
    ).toEqual([]);
  });

  it('does not compare the VAT id with a country that is missing or invalid', () => {
    expect(codes({ ...GOOD, country: '', vat_id: 'ATU12345678' })).toEqual([
      'warning:country_missing',
    ]);
    expect(
      codes({ ...GOOD, country: 'Austria', vat_id: 'ATU12345678' }),
    ).toEqual(['warning:country_invalid']);
  });

  it('accepts a VAT id of another EU country for a partner of that country', () => {
    expect(
      codes({
        ...GOOD,
        country: 'AT',
        vat_id: 'ATU12345678',
        iban: 'AT611904300234573201',
      }),
    ).toEqual([]);
  });

  it('never puts the offending value into a finding', () => {
    const result = validatePartner({
      ...GOOD,
      vat_id: 'SECRET',
      iban: 'SECRET2',
    });

    expect(JSON.stringify(result.findings)).not.toContain('SECRET');
  });
});

describe('findDuplicatePartners', () => {
  const partner = (
    partnerNo: string,
    vatId: string | null,
    iban: string | null,
  ) => ({
    partnerNo,
    vatId,
    iban,
  });

  it('finds nothing among partners that share nothing', () => {
    expect(
      findDuplicatePartners([
        partner('K00001', 'DE111111111', 'DE01'),
        partner('K00002', 'DE222222222', 'DE02'),
      ]),
    ).toEqual([]);
  });

  it('points the later partner at the earlier one with the same VAT id', () => {
    expect(
      findDuplicatePartners([
        partner('K00161', 'DE111111111', 'DE99'),
        partner('K00004', 'DE111111111', 'DE01'),
      ]),
    ).toEqual([
      { partnerNo: 'K00161', sameAs: 'K00004', sharedField: 'vat_id' },
    ]);
  });

  it('points at the same bank account when the VAT ids differ', () => {
    expect(
      findDuplicatePartners([
        partner('K00001', 'DE111111111', 'DE01'),
        partner('L00101', 'DE222222222', 'DE01'),
      ]),
    ).toEqual([{ partnerNo: 'L00101', sameAs: 'K00001', sharedField: 'iban' }]);
  });

  it('gives one hint when both the VAT id and the account agree', () => {
    expect(
      findDuplicatePartners([
        partner('K00001', 'DE111111111', 'DE01'),
        partner('K00002', 'DE111111111', 'DE01'),
      ]),
    ).toEqual([
      { partnerNo: 'K00002', sameAs: 'K00001', sharedField: 'vat_id' },
    ]);
  });

  it('points every later copy at the first', () => {
    expect(
      findDuplicatePartners([
        partner('K00003', 'DE111111111', null),
        partner('K00001', 'DE111111111', null),
        partner('K00002', 'DE111111111', null),
      ]).map((hint) => [hint.partnerNo, hint.sameAs]),
    ).toEqual([
      ['K00002', 'K00001'],
      ['K00003', 'K00001'],
    ]);
  });

  it('does not treat a missing or implausible VAT id as shared', () => {
    expect(
      findDuplicatePartners([
        partner('K00001', 'n/a', 'DE01'),
        partner('K00002', 'n/a', 'DE02'),
        partner('K00003', null, null),
        partner('K00004', null, null),
        partner('K00005', 'DE12345', 'DE05'),
        partner('K00006', 'DE12345', 'DE06'),
      ]),
    ).toEqual([]);
  });
});
