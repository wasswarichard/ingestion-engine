/**
 * Checks one row of the partner file (customers and suppliers), turns it
 * into typed values, and points out partners listed under two numbers.
 * Pure business rules of the Parse and validate stage: no NestJS, no
 * database.
 */

import { parseDate, type IsoDate } from '../parse/date.js';
import {
  finding,
  rejected,
  text,
  type Finding,
  type Validated,
} from './issue.js';

/** Whether a partner buys from us (customer) or sells to us (supplier). */
export type PartnerType = 'customer' | 'supplier';

/**
 * One row of the partner file. Validated, not corrected: a value that looks
 * wrong is kept and reported. A field is null when the row leaves it blank;
 * `createdOn` is also null when its date cannot be read.
 */
export interface PartnerRecord {
  partnerNo: string;
  name: string;
  type: PartnerType;
  country: string | null;
  vatId: string | null;
  iban: string | null;
  email: string | null;
  contactPerson: string | null;
  city: string | null;
  createdOn: IsoDate | null;
}

// K for a customer (Kunde), L for a supplier (Lieferant), five digits.
const PARTNER_NO = /^[KL]\d{5}$/;
const COUNTRY = /^[A-Z]{2}$/;
// Plausibility only (country letters, then 8 to 12 characters), not each
// country's own format.
const VAT_ID = /^[A-Z]{2}[A-Z0-9]{8,12}$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

const NO_VALUE = ['n/a', 'na', '-', 'none'];

/**
 * Tells whether a bank account number passes the IBAN checksum (ISO 13616):
 * move the first four characters to the end, replace each letter by its
 * position in the alphabet plus 9, and the resulting number must leave a
 * remainder of 1 when divided by 97.
 *
 * @param iban Capital letters and digits only, without spaces.
 * @example
 * ibanChecksumHolds('GB82WEST12345698765432') // true
 */
export function ibanChecksumHolds(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let digits = '';
  for (const char of rearranged) {
    digits += /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
  }
  return BigInt(digits) % 97n === 1n;
}

/**
 * Checks one row of the partner file. Rejected only when the row cannot be
 * identified or used. An invoice can be booked for a partner with a wrong
 * VAT id, not for one thrown away.
 *
 * @param fields The row by the file's column names.
 * @returns The partner with its findings, or a rejection:
 *   'partner_no_invalid', 'name_missing' or 'partner_type_unknown'.
 */
export function validatePartner(
  fields: Record<string, unknown>,
): Validated<PartnerRecord> {
  const partnerNo = text(fields, 'partner_no');
  if (partnerNo === null || !PARTNER_NO.test(partnerNo)) {
    return rejected('partner_no_invalid', 'partner_no');
  }
  const name = text(fields, 'name');
  if (name === null) {
    return rejected('name_missing', 'name');
  }
  const type = text(fields, 'type');
  if (type !== 'customer' && type !== 'supplier') {
    return rejected('partner_type_unknown', 'type');
  }

  const findings: Finding[] = [];
  const expectedType = partnerNo.startsWith('K') ? 'customer' : 'supplier';
  if (type !== expectedType) {
    findings.push(
      finding('warning', 'partner_type_mismatch', { field: 'type' }),
    );
  }

  const country = text(fields, 'country');
  if (country === null) {
    findings.push(finding('warning', 'country_missing', { field: 'country' }));
  } else if (!COUNTRY.test(country)) {
    findings.push(finding('warning', 'country_invalid', { field: 'country' }));
  }

  const vatId = text(fields, 'vat_id');
  if (vatId === null || NO_VALUE.includes(vatId.toLowerCase())) {
    findings.push(finding('warning', 'vat_id_missing', { field: 'vat_id' }));
  } else if (!VAT_ID.test(vatId)) {
    findings.push(finding('warning', 'vat_id_invalid', { field: 'vat_id' }));
  } else if (
    country !== null &&
    COUNTRY.test(country) &&
    !vatId.startsWith(country)
  ) {
    findings.push(
      finding('warning', 'vat_id_country_mismatch', { field: 'vat_id' }),
    );
  }

  const iban = text(fields, 'iban');
  if (iban === null) {
    findings.push(finding('warning', 'iban_missing', { field: 'iban' }));
  } else if (!IBAN.test(iban)) {
    findings.push(finding('warning', 'iban_invalid', { field: 'iban' }));
  } else if (!ibanChecksumHolds(iban)) {
    // Info only: almost every account number in this export fails it.
    findings.push(finding('info', 'iban_checksum_failed', { field: 'iban' }));
  }

  let createdOn: IsoDate | null = null;
  const created = text(fields, 'created');
  if (created !== null) {
    const parsed = parseDate(created);
    if (parsed.ok) {
      createdOn = parsed.value;
    } else {
      findings.push(
        finding('warning', 'created_date_invalid', { field: 'created' }),
      );
    }
  }

  return {
    ok: true,
    value: {
      partnerNo,
      name,
      type,
      country,
      vatId,
      iban,
      email: text(fields, 'email'),
      contactPerson: text(fields, 'contact_person'),
      city: text(fields, 'city'),
      createdOn,
    },
    findings,
  };
}

/** A sign that two partner numbers stand for the same company. */
export interface DuplicateHint {
  /** The partner the hint is about. */
  partnerNo: string;
  /** The lowest partner number that carries the same value. */
  sameAs: string;
  /** The field in which the two agree. */
  sharedField: 'vat_id' | 'iban';
}

/**
 * Finds partners that appear under two numbers: the same VAT id or the same
 * bank account. Never the same name: this export has different companies
 * that share one. Nothing is merged.
 *
 * @returns At most one hint per partner, in order of partner number.
 */
export function findDuplicatePartners(
  partners: Pick<PartnerRecord, 'partnerNo' | 'vatId' | 'iban'>[],
): DuplicateHint[] {
  const hints: DuplicateHint[] = [];
  const seen = {
    vat_id: new Map<string, string>(),
    iban: new Map<string, string>(),
  };
  const sorted = [...partners].sort((a, b) =>
    a.partnerNo.localeCompare(b.partnerNo),
  );
  for (const partner of sorted) {
    const keys: ['vat_id' | 'iban', string | null][] = [
      // A VAT id that is not plausible ("n/a") identifies nobody.
      [
        'vat_id',
        partner.vatId !== null && VAT_ID.test(partner.vatId)
          ? partner.vatId
          : null,
      ],
      ['iban', partner.iban],
    ];
    let hinted = false;
    for (const [field, value] of keys) {
      if (value === null) {
        continue;
      }
      const first = seen[field].get(value);
      if (first === undefined) {
        seen[field].set(value, partner.partnerNo);
      } else if (!hinted) {
        // One hint per partner is enough, even when both fields agree.
        hints.push({
          partnerNo: partner.partnerNo,
          sameAs: first,
          sharedField: field,
        });
        hinted = true;
      }
    }
  }
  return hints;
}
