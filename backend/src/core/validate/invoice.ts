/**
 * Checks one row of the invoice file, turns it into typed values, and
 * fingerprints its content so a repeated row is recognised. Pure business
 * rules of the Parse and validate stage: no NestJS, no database.
 */

import { createHash } from 'node:crypto';
import {
  parseGermanAmount,
  parsePercentage,
  vatOn,
  type Cents,
} from '../money.js';
import { parseDate, type IsoDate } from '../parse/date.js';
import {
  finding,
  rejected,
  text,
  type Finding,
  type Validated,
} from './issue.js';

/** Whether we sent the invoice (outgoing) or received it (incoming). */
export type InvoiceDirection = 'outgoing' | 'incoming';
/** Whether a row is an invoice or a credit note. */
export type InvoiceKind = 'invoice' | 'credit_note';
/**
 * The status the old system gave a row: 'open', or 'corrected' for a row
 * that replaces an earlier one of the same invoice number.
 */
export type SourceStatus = 'open' | 'corrected';

/** One row of the invoice file, with typed values. */
export interface InvoiceRecord {
  invoiceNo: string;
  /** Read from the form of the invoice number. */
  direction: InvoiceDirection;
  partnerNo: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  currency: string;
  /** In cents of the invoice's own currency; negative for a credit note. */
  net: Cents;
  /** In cents of the invoice's own currency; negative for a credit note. */
  vat: Cents;
  /** In cents of the invoice's own currency; negative for a credit note. */
  gross: Cents;
  /** A whole percentage, such as 19. */
  vatRate: number;
  kind: InvoiceKind;
  /** Null when the row has none, which is reported as a warning. */
  description: string | null;
  sourceStatus: SourceStatus;
}

// RE-2030-00001: an invoice we sent (Rechnung). ER-L00001-00001: one we
// received (Eingangsrechnung), carrying the supplier's number.
const OUTGOING_NO = /^RE-\d{4}-\d{5}$/;
const INCOMING_NO = /^ER-(L\d{5})-\d{5}$/;
const PARTNER_NO = /^[KL]\d{5}$/;
const CURRENCY = /^[A-Z]{3}$/;

const KINDS: Record<string, InvoiceKind> = {
  Rechnung: 'invoice',
  Gutschrift: 'credit_note',
};

function amount(fields: Record<string, unknown>, column: string): Cents | null {
  const parsed = parseGermanAmount(text(fields, column) ?? '');
  return parsed.ok ? parsed.value : null;
}

/**
 * Checks one row of the invoice file. Rejected when a booking could only be
 * made from the row by guessing. What is merely noteworthy is reported and
 * the row is loaded.
 *
 * @param fields The row by the file's German column names.
 * @returns The invoice with its warnings, or a rejection: an unreadable
 *   number, partner, date, currency, amount, VAT rate, kind or status; a
 *   partner that does not fit the direction; a sign that does not fit the
 *   kind; or a gross more than one cent away from net plus VAT.
 */
export function validateInvoice(
  fields: Record<string, unknown>,
): Validated<InvoiceRecord> {
  const invoiceNo = text(fields, 'Rechnungsnr');
  let direction: InvoiceDirection;
  if (invoiceNo !== null && OUTGOING_NO.test(invoiceNo)) {
    direction = 'outgoing';
  } else if (invoiceNo !== null && INCOMING_NO.test(invoiceNo)) {
    direction = 'incoming';
  } else {
    return rejected('invoice_no_invalid', 'Rechnungsnr');
  }

  const partnerNo = text(fields, 'Partnernr');
  if (partnerNo === null || !PARTNER_NO.test(partnerNo)) {
    return rejected('partner_no_invalid', 'Partnernr');
  }
  // We invoice customers (K) and are invoiced by suppliers (L).
  if (partnerNo.startsWith('K') !== (direction === 'outgoing')) {
    return rejected('partner_does_not_fit_direction', 'Partnernr');
  }

  const invoiceDate = parseDate(text(fields, 'Datum') ?? '');
  if (!invoiceDate.ok) {
    return rejected('invoice_date_invalid', 'Datum');
  }
  const dueDate = parseDate(text(fields, 'Faellig') ?? '');
  if (!dueDate.ok) {
    return rejected('due_date_invalid', 'Faellig');
  }

  const currency = text(fields, 'Waehrung');
  if (currency === null || !CURRENCY.test(currency)) {
    return rejected('currency_invalid', 'Waehrung');
  }

  const net = amount(fields, 'Netto');
  if (net === null) {
    return rejected('net_invalid', 'Netto');
  }
  const vat = amount(fields, 'USt');
  if (vat === null) {
    return rejected('vat_invalid', 'USt');
  }
  const gross = amount(fields, 'Brutto');
  if (gross === null) {
    return rejected('gross_invalid', 'Brutto');
  }
  const vatRate = parsePercentage(text(fields, 'USt-Satz') ?? '');
  if (!vatRate.ok) {
    return rejected('vat_rate_invalid', 'USt-Satz');
  }

  const art = text(fields, 'Art') ?? '';
  // Own entries only: "constructor" is a name every object answers to.
  const kind = Object.hasOwn(KINDS, art) ? KINDS[art] : undefined;
  if (kind === undefined) {
    return rejected('kind_unknown', 'Art');
  }
  // A negative invoice or a positive credit note could be booked either way.
  if (
    (kind === 'invoice' && gross < 0) ||
    (kind === 'credit_note' && gross > 0)
  ) {
    return rejected('sign_does_not_fit_kind', 'Brutto');
  }

  const sourceStatus = text(fields, 'Status');
  if (sourceStatus !== 'open' && sourceStatus !== 'corrected') {
    return rejected('status_unknown', 'Status');
  }

  const difference = Math.abs(gross - net - vat);
  if (difference > 1) {
    return rejected('amounts_do_not_add_up', 'Brutto');
  }

  const findings: Finding[] = [];
  if (difference === 1) {
    // Loaded; how the cent is booked is the finance lead's decision.
    findings.push(
      finding('warning', 'gross_off_by_one_cent', { field: 'Brutto' }),
    );
  }
  if (vat !== vatOn(net, vatRate.value)) {
    findings.push(
      finding('warning', 'vat_differs_from_rate', { field: 'USt' }),
    );
  }
  if (dueDate.value < invoiceDate.value) {
    findings.push(
      finding('warning', 'due_before_invoice_date', { field: 'Faellig' }),
    );
  }
  if (gross === 0) {
    findings.push(finding('info', 'zero_amount', { field: 'Brutto' }));
  }
  const description = text(fields, 'Beschreibung');
  if (description === null) {
    findings.push(
      finding('warning', 'description_missing', { field: 'Beschreibung' }),
    );
  }
  const embedded = INCOMING_NO.exec(invoiceNo as string);
  if (embedded !== null && embedded[1] !== partnerNo) {
    findings.push(
      finding('warning', 'number_names_another_partner', {
        field: 'Partnernr',
      }),
    );
  }

  return {
    ok: true,
    value: {
      invoiceNo: invoiceNo as string,
      direction,
      partnerNo,
      invoiceDate: invoiceDate.value,
      dueDate: dueDate.value,
      currency,
      net,
      vat,
      gross,
      vatRate: vatRate.value,
      kind,
      description,
      sourceStatus,
    },
    findings,
  };
}

/**
 * Fingerprints the content of an invoice row, so that the same invoice sent
 * again is recognised as a duplicate. Dates are ISO text and amounts cents
 * here, so rows that differ only in date format or spacing have the same
 * hash.
 *
 * @returns SHA-256 in hex over every field of the record except
 *   `direction`.
 */
export function contentHash(record: InvoiceRecord): string {
  const content = [
    record.invoiceNo,
    record.partnerNo,
    record.invoiceDate,
    record.dueDate,
    record.currency,
    record.net,
    record.vat,
    record.gross,
    record.vatRate,
    record.kind,
    record.description,
    record.sourceStatus,
  ];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}
