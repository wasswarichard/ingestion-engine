// The kinds of decision, what each is about, and which answers are valid.

export type DecisionKind = 'expense_account' | 'one_cent';

export const ONE_CENT_KEY = 'one_cent_difference';

export function expenseAccountKey(description: string): string {
  return `expense_account:${description}`;
}

// Where the chart suggests one account more than another. A description
// with two equally plausible accounts gets no proposal
// (docs/data-findings.md, Q7).
const EXPENSE_PROPOSALS: Record<string, string> = {
  'Beratung Digitalisierung': '6825',
  'Wartung und Lizenz Paket': '6837',
  'Schulung + Reise': '6300',
};

export function proposedExpenseAccount(
  description: string,
  // The proposal is only made when the chart has the account.
  accountExists: (account: string) => boolean,
): { account: string } | null {
  const account = EXPENSE_PROPOSALS[description];
  return account !== undefined && accountExists(account) ? { account } : null;
}

export type Choice =
  | { kind: 'expense_account'; account: string }
  | { kind: 'one_cent'; treatment: 'add_to_net' };

export type ValidatedChoice =
  { ok: true; choice: Choice } | { ok: false; reason: string };

// Checks an answer before anything is stored. `expenseAccounts` are the
// expense accounts of the customer's chart: an answer cannot name an
// account they do not have, or one of another type.
export function validateChoice(
  kind: string,
  answer: unknown,
  expenseAccounts: string[],
): ValidatedChoice {
  const fields =
    typeof answer === 'object' && answer !== null
      ? (answer as Record<string, unknown>)
      : {};
  if (kind === 'expense_account') {
    const account = fields.account;
    if (typeof account !== 'string' || !expenseAccounts.includes(account)) {
      return { ok: false, reason: 'not_an_expense_account' };
    }
    return { ok: true, choice: { kind, account } };
  }
  if (kind === 'one_cent') {
    if (fields.treatment !== 'add_to_net') {
      return { ok: false, reason: 'unknown_treatment' };
    }
    return { ok: true, choice: { kind, treatment: 'add_to_net' } };
  }
  return { ok: false, reason: 'unknown_kind' };
}
