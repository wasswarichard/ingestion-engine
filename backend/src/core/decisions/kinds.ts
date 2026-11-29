// The kinds of decision, what each is about, and which answers are valid.

export type DecisionKind =
  | 'expense_account'
  | 'one_cent'
  | 'fx_difference_account'
  | 'unassigned_payment'
  | 'overpayments'
  | 'reduced_after_payment'
  | 'partner_merge'
  | 'partner_country';

export const ONE_CENT_KEY = 'one_cent_difference';
export const FX_DIFFERENCE_KEY = 'fx_difference_account';
export const OVERPAYMENTS_KEY = 'overpayments';

export function expenseAccountKey(description: string): string {
  return `expense_account:${description}`;
}

export function paymentKey(txId: string): string {
  return `payment:${txId}`;
}

export function reducedKey(invoiceNo: string): string {
  return `reduced_after_payment:${invoiceNo}`;
}

export function mergeKey(partnerNos: string[]): string {
  return `partner_merge:${[...partnerNos].sort().join('+')}`;
}

export function countryKey(partnerNo: string): string {
  return `partner_country:${partnerNo}`;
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

const normalised = (name: string) =>
  name.trim().replaceAll(/\s+/g, ' ').toLowerCase();

// The partners a statement's counterparty name could be: the same name, or
// the name without what follows it ("Weber Systeme" for "Weber Systeme
// GmbH"). The statement often drops the legal form.
export function partnersNamed(
  counterpartyName: string | null,
  partners: { partnerNo: string; name: string }[],
): string[] {
  const wanted = normalised(counterpartyName ?? '');
  if (wanted === '') {
    return [];
  }
  return partners
    .filter((partner) => {
      const name = normalised(partner.name);
      return name === wanted || name.startsWith(`${wanted} `);
    })
    .map((partner) => partner.partnerNo)
    .sort();
}

const GERMAN_VAT_ID = /^DE\d{9}$/;

// Only where the VAT id has the German form (docs/data-findings.md, Q6).
export function proposedCountry(
  vatId: string | null,
): { country: string } | null {
  return GERMAN_VAT_ID.test((vatId ?? '').replaceAll(' ', ''))
    ? { country: 'DE' }
    : null;
}

type CreditTreatment = 'keep_as_credit' | 'refund';
const CREDIT_TREATMENTS: unknown[] = ['keep_as_credit', 'refund'];

export type Choice =
  | { kind: 'expense_account'; account: string }
  | { kind: 'one_cent'; treatment: 'add_to_net' }
  | { kind: 'fx_difference_account'; account: string }
  | { kind: 'unassigned_payment'; partnerNo: string }
  | { kind: 'overpayments'; treatment: CreditTreatment }
  | { kind: 'reduced_after_payment'; treatment: CreditTreatment }
  | { kind: 'partner_merge'; keep: string | null }
  | { kind: 'partner_country'; country: string };

export type ValidatedChoice =
  { ok: true; choice: Choice } | { ok: false; reason: string };

// What an answer is checked against: the customer's own chart and
// partners, and the decision's subject.
export interface ChoiceContext {
  expenseAccounts: string[];
  partnerNos: string[];
  subject: Record<string, unknown>;
}

const COUNTRY = /^[A-Z]{2}$/;

// Checks an answer before anything is stored, and keeps nothing of it but
// the fields of its kind.
export function validateChoice(
  kind: string,
  answer: unknown,
  context: ChoiceContext,
): ValidatedChoice {
  const fields =
    typeof answer === 'object' && answer !== null
      ? (answer as Record<string, unknown>)
      : {};
  const refused = (reason: string): ValidatedChoice => ({ ok: false, reason });

  if (kind === 'expense_account' || kind === 'fx_difference_account') {
    const account = fields.account;
    if (
      typeof account !== 'string' ||
      !context.expenseAccounts.includes(account)
    ) {
      return refused('not_an_expense_account');
    }
    return { ok: true, choice: { kind, account } };
  }
  if (kind === 'one_cent') {
    if (fields.treatment !== 'add_to_net') {
      return refused('unknown_treatment');
    }
    return { ok: true, choice: { kind, treatment: 'add_to_net' } };
  }
  if (kind === 'unassigned_payment') {
    const partnerNo = fields.partnerNo;
    if (
      typeof partnerNo !== 'string' ||
      !context.partnerNos.includes(partnerNo)
    ) {
      return refused('unknown_partner');
    }
    return { ok: true, choice: { kind, partnerNo } };
  }
  if (kind === 'overpayments' || kind === 'reduced_after_payment') {
    if (!CREDIT_TREATMENTS.includes(fields.treatment)) {
      return refused('unknown_treatment');
    }
    return {
      ok: true,
      choice: { kind, treatment: fields.treatment as CreditTreatment },
    };
  }
  if (kind === 'partner_merge') {
    // Null: they are two partners and stay two.
    const keep = fields.keep;
    const listed = Array.isArray(context.subject.partners)
      ? (context.subject.partners as unknown[])
      : [];
    if (keep !== null && !(typeof keep === 'string' && listed.includes(keep))) {
      return refused('not_one_of_the_partners');
    }
    return { ok: true, choice: { kind, keep } };
  }
  if (kind === 'partner_country') {
    const country = fields.country;
    if (typeof country !== 'string' || !COUNTRY.test(country)) {
      return refused('not_a_country_code');
    }
    return { ok: true, choice: { kind, country } };
  }
  return refused('unknown_kind');
}
