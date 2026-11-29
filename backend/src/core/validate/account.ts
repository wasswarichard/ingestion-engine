import { rejected, text, type Validated } from './issue.js';

export type AccountType = 'asset' | 'liability' | 'revenue' | 'expense';

export interface AccountRecord {
  number: string;
  name: string;
  type: AccountType;
}

// An account number of the SKR04 chart: four digits.
const ACCOUNT_NUMBER = /^\d{4}$/;
const TYPES: string[] = ['asset', 'liability', 'revenue', 'expense'];

// Checks one row of the chart of accounts. An account that cannot be read
// is rejected: a booking must never land on an account nobody can name.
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
