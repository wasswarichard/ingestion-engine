import { contentHash, validateInvoice, type InvoiceRecord } from './invoice.js';

// An outgoing invoice with nothing to report: 1,000.00 net, 19 percent.
const GOOD = {
  Rechnungsnr: 'RE-2026-00001',
  Partnernr: 'K00001',
  Datum: '17.03.2026',
  Faellig: '01.05.2026',
  Waehrung: 'EUR',
  Netto: '1.000,00',
  'USt-Satz': '19',
  USt: '190,00',
  Brutto: '1.190,00',
  Art: 'Rechnung',
  Beschreibung: 'Testleistung',
  Status: 'open',
};

function record(change: Record<string, string> = {}): InvoiceRecord {
  const result = validateInvoice({ ...GOOD, ...change });
  if (!result.ok) {
    throw new Error(`expected a record, got ${result.reason}`);
  }
  return result.value;
}

function codes(change: Record<string, string>): string[] {
  return validateInvoice({ ...GOOD, ...change }).findings.map(
    (item) => `${item.severity}:${item.code}`,
  );
}

describe('validateInvoice', () => {
  it('reads an outgoing invoice and reports nothing', () => {
    expect(validateInvoice(GOOD)).toEqual({
      ok: true,
      value: {
        invoiceNo: 'RE-2026-00001',
        direction: 'outgoing',
        partnerNo: 'K00001',
        invoiceDate: '2026-03-17',
        dueDate: '2026-05-01',
        currency: 'EUR',
        net: 100000,
        vat: 19000,
        gross: 119000,
        vatRate: 19,
        kind: 'invoice',
        description: 'Testleistung',
        sourceStatus: 'open',
      },
      findings: [],
    });
  });

  it('reads an incoming invoice from its number', () => {
    const value = record({
      Rechnungsnr: 'ER-L00101-00001',
      Partnernr: 'L00101',
    });

    expect(value.direction).toBe('incoming');
    expect(value.partnerNo).toBe('L00101');
  });

  it('reads a credit note with its negative amounts', () => {
    const value = record({
      Art: 'Gutschrift',
      Netto: '-1.000,00',
      USt: '-190,00',
      Brutto: '-1.190,00',
    });

    expect(value).toMatchObject({
      kind: 'credit_note',
      net: -100000,
      vat: -19000,
      gross: -119000,
    });
    expect(
      codes({
        Art: 'Gutschrift',
        Netto: '-1.000,00',
        USt: '-190,00',
        Brutto: '-1.190,00',
      }),
    ).toEqual([]);
  });

  it('reads a zero-rated invoice in another currency', () => {
    const value = record({
      Waehrung: 'USD',
      'USt-Satz': '0',
      USt: '0,00',
      Brutto: '1.000,00',
    });

    expect(value).toMatchObject({
      currency: 'USD',
      vatRate: 0,
      vat: 0,
      gross: 100000,
    });
  });

  it('reads the date in either spelling and the corrected status', () => {
    const value = record({ Datum: '2026-03-17', Status: 'corrected' });

    expect(value.invoiceDate).toBe('2026-03-17');
    expect(value.sourceStatus).toBe('corrected');
  });

  it.each([
    [{ Rechnungsnr: '' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 'RE-2026-0001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 'RE2026-00001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 're-2026-00001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 'XX-2026-00001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 'ER-K00001-00001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 'ER-L0010-00001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    // Something before or after a number that would otherwise be good.
    [{ Rechnungsnr: 'XRE-2026-00001' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [{ Rechnungsnr: 'RE-2026-000011' }, 'invoice_no_invalid', 'Rechnungsnr'],
    [
      { Rechnungsnr: 'XER-L00101-00001', Partnernr: 'L00101' },
      'invoice_no_invalid',
      'Rechnungsnr',
    ],
    [
      { Rechnungsnr: 'ER-L00101-000011', Partnernr: 'L00101' },
      'invoice_no_invalid',
      'Rechnungsnr',
    ],
    [{ Partnernr: '' }, 'partner_no_invalid', 'Partnernr'],
    [{ Partnernr: 'K0001' }, 'partner_no_invalid', 'Partnernr'],
    [{ Partnernr: 'X00001' }, 'partner_no_invalid', 'Partnernr'],
    [{ Partnernr: 'XK00001' }, 'partner_no_invalid', 'Partnernr'],
    [{ Partnernr: 'K000011' }, 'partner_no_invalid', 'Partnernr'],
    [{ Partnernr: 'L00101' }, 'partner_does_not_fit_direction', 'Partnernr'],
    [
      { Rechnungsnr: 'ER-L00101-00001', Partnernr: 'K00001' },
      'partner_does_not_fit_direction',
      'Partnernr',
    ],
    [{ Datum: '' }, 'invoice_date_invalid', 'Datum'],
    [{ Datum: '31.02.2026' }, 'invoice_date_invalid', 'Datum'],
    [{ Datum: '17/03/2026' }, 'invoice_date_invalid', 'Datum'],
    [{ Faellig: '' }, 'due_date_invalid', 'Faellig'],
    [{ Faellig: 'bald' }, 'due_date_invalid', 'Faellig'],
    [{ Waehrung: '' }, 'currency_invalid', 'Waehrung'],
    [{ Waehrung: 'eur' }, 'currency_invalid', 'Waehrung'],
    [{ Waehrung: 'EURO' }, 'currency_invalid', 'Waehrung'],
    [{ Waehrung: '€' }, 'currency_invalid', 'Waehrung'],
    [{ Netto: '' }, 'net_invalid', 'Netto'],
    [{ Netto: '1000.00' }, 'net_invalid', 'Netto'],
    [{ USt: '' }, 'vat_invalid', 'USt'],
    [{ USt: '190' }, 'vat_invalid', 'USt'],
    [{ Brutto: '' }, 'gross_invalid', 'Brutto'],
    [{ Brutto: 'viel' }, 'gross_invalid', 'Brutto'],
    [{ 'USt-Satz': '' }, 'vat_rate_invalid', 'USt-Satz'],
    [{ 'USt-Satz': '19%' }, 'vat_rate_invalid', 'USt-Satz'],
    [{ 'USt-Satz': '19,0' }, 'vat_rate_invalid', 'USt-Satz'],
    [{ Art: '' }, 'kind_unknown', 'Art'],
    [{ Art: 'Angebot' }, 'kind_unknown', 'Art'],
    [{ Art: 'rechnung' }, 'kind_unknown', 'Art'],
    // Names every object has, which are not kinds of document.
    [{ Art: 'constructor' }, 'kind_unknown', 'Art'],
    [{ Art: 'toString' }, 'kind_unknown', 'Art'],
    [{ Status: '' }, 'status_unknown', 'Status'],
    [{ Status: 'paid' }, 'status_unknown', 'Status'],
    [{ Status: 'Open' }, 'status_unknown', 'Status'],
    // A negative invoice, and a positive credit note.
    [
      { Netto: '-1.000,00', USt: '-190,00', Brutto: '-1.190,00' },
      'sign_does_not_fit_kind',
      'Brutto',
    ],
    [{ Art: 'Gutschrift' }, 'sign_does_not_fit_kind', 'Brutto'],
    // Net plus VAT is 1,190.00; gross is two cents or more away.
    [{ Brutto: '1.190,02' }, 'amounts_do_not_add_up', 'Brutto'],
    [{ Brutto: '1.189,98' }, 'amounts_do_not_add_up', 'Brutto'],
    [{ Brutto: '1.000,00' }, 'amounts_do_not_add_up', 'Brutto'],
  ])('rejects %j as %s', (change, reason, field) => {
    expect(validateInvoice({ ...GOOD, ...change })).toEqual({
      ok: false,
      reason,
      findings: [{ code: reason, severity: 'error', detail: { field } }],
    });
  });

  it('rejects a row without any fields for its number', () => {
    expect(validateInvoice({})).toMatchObject({
      ok: false,
      reason: 'invoice_no_invalid',
    });
  });

  it.each([
    // Gross one cent above, and one cent below, net plus VAT.
    [{ Brutto: '1.190,01' }, ['warning:gross_off_by_one_cent']],
    [{ Brutto: '1.189,99' }, ['warning:gross_off_by_one_cent']],
    // 19 percent of 1,000.00 is 190.00, not 189.99; gross follows the VAT.
    [{ USt: '189,99', Brutto: '1.189,99' }, ['warning:vat_differs_from_rate']],
    [{ Faellig: '16.03.2026' }, ['warning:due_before_invoice_date']],
    [{ Beschreibung: '' }, ['warning:description_missing']],
    [{ Netto: '0,00', USt: '0,00', Brutto: '0,00' }, ['info:zero_amount']],
    [
      { Rechnungsnr: 'ER-L00999-00001', Partnernr: 'L00101' },
      ['warning:number_names_another_partner'],
    ],
  ])('loads the invoice with %j and reports %j', (change, expected) => {
    expect(validateInvoice({ ...GOOD, ...change }).ok).toBe(true);
    expect(codes(change)).toEqual(expected);
  });

  it.each([
    [{ Brutto: '1.190,01' }, 'Brutto'],
    [{ USt: '189,99', Brutto: '1.189,99' }, 'USt'],
    [{ Faellig: '16.03.2026' }, 'Faellig'],
    [{ Netto: '0,00', USt: '0,00', Brutto: '0,00' }, 'Brutto'],
    [{ Beschreibung: '' }, 'Beschreibung'],
    [{ Rechnungsnr: 'ER-L00999-00001', Partnernr: 'L00101' }, 'Partnernr'],
  ])('names the field of what it reports for %j: %s', (change, field) => {
    const result = validateInvoice({ ...GOOD, ...change });

    expect(result.findings.map((item) => item.detail)).toEqual([{ field }]);
  });

  it('reports nothing when an incoming number names its own supplier', () => {
    expect(
      codes({ Rechnungsnr: 'ER-L00101-00001', Partnernr: 'L00101' }),
    ).toEqual([]);
  });

  it('accepts a due date on the invoice date', () => {
    expect(codes({ Faellig: '17.03.2026' })).toEqual([]);
  });

  it('checks the VAT of a credit note against its negative net', () => {
    expect(
      codes({
        Art: 'Gutschrift',
        Netto: '-33,35',
        'USt-Satz': '19',
        USt: '-6,34',
        Brutto: '-39,69',
      }),
    ).toEqual([]);
  });

  it('accepts the VAT rounded to the cent', () => {
    // 19 percent of 33.35 is 6.3365, which is 6.34.
    expect(codes({ Netto: '33,35', USt: '6,34', Brutto: '39,69' })).toEqual([]);
    // 7 percent of 0.50 is 0.035, half a cent, which goes up to 0.04.
    expect(
      codes({ Netto: '0,50', 'USt-Satz': '7', USt: '0,04', Brutto: '0,54' }),
    ).toEqual([]);
  });

  it('stores an empty description as nothing', () => {
    expect(record({ Beschreibung: '  ' }).description).toBeNull();
  });
});

describe('contentHash', () => {
  it('is a SHA-256 in hexadecimal', () => {
    expect(contentHash(record())).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is the same for rows that differ only in date spelling or spacing', () => {
    const iso = record({ Datum: '2026-03-17', Beschreibung: ' Testleistung ' });

    expect(contentHash(iso)).toBe(contentHash(record()));
  });

  it.each([
    [{ Datum: '18.03.2026' }],
    [{ Faellig: '02.05.2026' }],
    [{ Waehrung: 'USD' }],
    [{ Netto: '1.000,01', Brutto: '1.190,01' }],
    [{ USt: '190,01', Brutto: '1.190,01' }],
    [{ Brutto: '1.190,01' }],
    [{ 'USt-Satz': '7', USt: '70,00', Brutto: '1.070,00' }],
    [{ Beschreibung: 'Andere Leistung' }],
    [{ Beschreibung: '' }],
    [{ Status: 'corrected' }],
    [{ Rechnungsnr: 'RE-2026-00002' }],
    [{ Partnernr: 'K00002' }],
  ])('changes when %j changes', (change) => {
    expect(contentHash(record(change))).not.toBe(contentHash(record()));
  });

  it('changes between an invoice and a credit note of the same size', () => {
    const invoice = record({ Netto: '0,00', USt: '0,00', Brutto: '0,00' });
    const creditNote = record({
      Art: 'Gutschrift',
      Netto: '0,00',
      USt: '0,00',
      Brutto: '0,00',
    });

    expect(contentHash(creditNote)).not.toBe(contentHash(invoice));
  });
});
