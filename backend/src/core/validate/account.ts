/**
 * Checks one row of the chart of accounts and turns it into typed values.
 * A pure business rule of the Parse and validate stage: no NestJS, no
 * database.
 */

import { rejected, text, type Validated } from './issue.js';

/** The four kinds of account in the chart. */
export type AccountType = 'asset' | 'liability' | 'revenue' | 'expense';

/** One account of the customer's chart of accounts. */
export interface AccountRecord {
  /** Four digits. */
  number: string;
  name: string;
  type: AccountType;
}

const ACCOUNT_NUMBER = /^\d{4}$/;
const TYPES: string[] = ['asset', 'liability', 'revenue', 'expense'];

/**
 * Checks one row of the chart of accounts. Rejected if unreadable: no
 * booking may land on an account nobody can name.
 *
 * @param fields The row by column name: `account`, `name`, `type`.
 * @returns The account, or a rejection: 'account_number_invalid' (not four
 *   digits), 'name_missing' or 'account_type_unknown'.
 */
export function validateAccount(
  fields: Record<string, unknown>,
): Validated<AccountRecord> {
  const number = text(fields, 'account');
  if (number === null || !ACCOUNT_NUMBER.test(number)) {
    return rejected('account_number_invalid', 'account');
  }
  const name = text(fields, 'name');
  if (name === null) {
    return rejected('name_missing', 'name');
  }
  const type = text(fields, 'type');
  if (type === null || !TYPES.includes(type)) {
    return rejected('account_type_unknown', 'type');
  }
  return {
    ok: true,
    value: { number, name, type: type as AccountType },
    findings: [],
  };
}
