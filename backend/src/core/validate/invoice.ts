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

export type InvoiceDirection = 'outgoing' | 'incoming';
export type InvoiceKind = 'invoice' | 'credit_note';
export type SourceStatus = 'open' | 'corrected';

// One row of an invoice file, read and checked.
export interface InvoiceRecord {
  invoiceNo: string;
  direction: InvoiceDirection;
  partnerNo: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  currency: string;
  // In the invoice's own currency; negative for a credit note.
  net: Cents;
  vat: Cents;
  gross: Cents;
  // A whole percentage.
  vatRate: number;
  kind: InvoiceKind;
  description: string | null;
  sourceStatus: SourceStatus;
}

// RE-2026-00213: an invoice we sent (Rechnung). ER-L00125-01369: one we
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

// Checks one row of an invoice file.
//
// The row is rejected when a booking could not be made from it, or could
// only be made by guessing: no usable number, partner, date, currency,
// amount, rate, kind or status; an amount whose sign contradicts its kind;
// or amounts that do not add up by more than a cent. What is merely
// noteworthy is reported and the row is loaded.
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

  const kind = KINDS[text(fields, 'Art') ?? ''];
  if (kind === undefined) {
    return rejected('kind_unknown', 'Art');
  }
  // An invoice is an amount owed, a credit note an amount given back. A
  // negative invoice or a positive credit note could be booked either way.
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
    // Net plus VAT is a cent away from gross. The row is loaded; how the
    // cent is booked is a decision for the finance lead.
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
    // An incoming invoice's number names a supplier; it should be this one.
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

// The SHA-256 of what an invoice row says, independent of how it says it.
// Dates are already ISO text and amounts already cents here, so two rows
// that differ only in date format or spacing have the same hash, and any
// difference in a value gives a different one.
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
