import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A small export written by hand for the tests, in the format of the real
// one: same file names, same columns, same encodings and line endings.
// Every value is invented; nothing here is taken from a customer's export.

const CRLF = '\r\n';

export const PARTNERS = [
  'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created',
  'K00001,Prüfstand Süd GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,Änne Test,Köln,01.02.2024',
  'L00101,Lieferant Größe KG,supplier,DE,DE000000002,DE00000000000000000002,b@test.example,Jörg Test,Ulm,03.04.2023',
];

export const INVOICES = [
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status',
  'RE-2026-00001;K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'RE-2026-00002;K00001;2026-03-18;02.05.2026;EUR;200,00;7;14,00;214,00;Rechnung;Testleistung;open',
  'ER-L00101-00001;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Testmaterial;open',
];

// The later export: the header, one invoice repeated unchanged from the
// first export, and one new invoice.
export const INVOICES_DELTA = [
  INVOICES[0],
  INVOICES[1],
  'RE-2026-00003;K00001;05.10.2026;19.10.2026;EUR;50,00;19;9,50;59,50;Rechnung;Testleistung;open',
];

export const FX_RATES = ['date,currency,rate', '2026-03-17,USD,1.0900'];

export const CHART = [
  'account,name,type',
  '1200,Forderungen,asset',
  '1800,Bank,asset',
];

export const BANK = JSON.stringify(
  {
    account_iban: 'DE00000000000000000000',
    currency: 'EUR',
    transactions: [
      {
        id: 'TX000001',
        booking_date: '2026-04-01',
        value_date: '2026-04-01',
        amount: '1190.00',
        currency: 'EUR',
        counterparty_name: 'Prüfstand Süd GmbH',
        counterparty_iban: 'DE00000000000000000001',
        reference: 'RE-2026-00001',
      },
      {
        id: 'TX000002',
        booking_date: '2026-04-02',
        value_date: '2026-04-03',
        amount: '-119.00',
        currency: 'EUR',
        counterparty_name: 'Lieferant Größe KG',
        counterparty_iban: 'DE00000000000000000002',
        reference: 'ER-L00101-00001',
      },
    ],
  },
  null,
  1,
);

export interface SyntheticExport {
  dir: string;
  // Replaces or adds a file. Text is written as UTF-8 unless told otherwise.
  write(name: string, content: string | Buffer): void;
  remove(): void;
}

function csv(lines: string[]): string {
  return lines.join(CRLF) + CRLF;
}

// Creates a folder holding a complete first export.
export function createSyntheticExport(): SyntheticExport {
  const dir = mkdtempSync(join(tmpdir(), 'export-'));
  const write = (name: string, content: string | Buffer) => {
    writeFileSync(join(dir, name), content);
  };
  // As in the real export, the partner file is Windows-1252, not UTF-8.
  write('partners.csv', Buffer.from(csv(PARTNERS), 'latin1'));
  write('invoices.csv', csv(INVOICES));
  write('fx_rates.csv', csv(FX_RATES));
  write('chart_of_accounts.csv', csv(CHART));
  write('bank_transactions.json', BANK);
  write('README.md', '# not part of the data');
  return {
    dir,
    write,
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export function deltaCsv(): string {
  return csv(INVOICES_DELTA);
}
