/**
 * A small export with known numbers, written by hand for the tests of the
 * reports and of the API. Every value is invented.
 *
 * Two customer invoices of 1,190.00 (the customer is listed twice, as
 * K00001 and K00005), one supplier invoice of 119.00 for rent, and one
 * payment of 1,200.00 for the first invoice: 10.00 too much.
 */
import type { SyntheticExport } from './synthetic-export.js';

export const lines = (rows: string[]) => rows.join('\r\n') + '\r\n';

export const CHART = lines([
  'account,name,type',
  '1200,Forderungen,asset',
  '1406,Vorsteuer 19,asset',
  '1800,Bank,asset',
  '3300,Verbindlichkeiten,liability',
  '3806,USt 19,liability',
  '4400,Erlöse 19,revenue',
  '6310,Miete,expense',
]);

// K00001 and K00005 are one company listed twice.
export const PARTNERS = lines([
  'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created',
  'K00001,Pruefstand Sued GmbH,customer,DE,DE000000001,DE00000000000000000001,,,,',
  'K00005,Pruefstand Sued,customer,DE,DE000000001,DE00000000000000000001,,,,',
  'L00101,Lieferant KG,supplier,DE,DE000000007,DE00000000000000000007,,,,',
]);

// Two customer invoices of 1,190.00 and a supplier's of 119.00 (rent, which
// has an account).
export const INVOICES = lines([
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status',
  'RE-2026-00001;K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'RE-2026-00002;K00005;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'ER-L00101-00001;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Miete Lagerhalle;open',
]);

// The first invoice is paid with 10.00 too much.
export const BANK = JSON.stringify(
  {
    transactions: [
      {
        id: 'TX1',
        booking_date: '2026-04-01',
        value_date: '2026-04-01',
        amount: '1200.00',
        currency: 'EUR',
        counterparty_name: 'Pruefstand Sued GmbH',
        counterparty_iban: 'DE00000000000000000001',
        reference: 'RE-2026-00001',
      },
    ],
  },
  null,
  1,
);

/** Writes the four files of the small export into the folder. */
export function writeSmallBooks(files: SyntheticExport): void {
  files.write('chart_of_accounts.csv', CHART);
  files.write('partners.csv', PARTNERS);
  files.write('invoices.csv', INVOICES);
  files.write('bank_transactions.json', BANK);
}
