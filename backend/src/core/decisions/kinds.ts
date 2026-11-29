/**
 * The decisions the finance lead is asked for: their kinds, the key each
 * is filed under, the answers the system proposes, and which answers are
 * valid. Pure business rules of the Decide stage: no NestJS, no database.
 */

/**
 * The questions the finance lead can be asked.
 *
 * - `expense_account`: the expense account for a supplier invoice
 *   description.
 * - `one_cent`: how a gross a cent away from net plus VAT is booked.
 * - `fx_difference_account`: where exchange-rate differences go.
 * - `unassigned_payment`: the partner of a payment that names no invoice.
 * - `overpayments`: what happens to amounts paid beyond an invoice.
 * - `reduced_after_payment`: what happens to the excess on an invoice that
 *   was reduced after it had been paid.
 * - `partner_merge`: whether partners listed twice are one.
 * - `partner_country`: the country of a partner without one.
 */
export type DecisionKind =
  | 'expense_account'
  | 'one_cent'
  | 'fx_difference_account'
  | 'unassigned_payment'
  | 'overpayments'
  | 'reduced_after_payment'
  | 'partner_merge'
  | 'partner_country';

/** Subject key of the one decision that covers every one-cent difference. */
export const ONE_CENT_KEY = 'one_cent_difference';
/** Subject key of the one decision on the exchange-rate difference account. */
export const FX_DIFFERENCE_KEY = 'fx_difference_account';
/** Subject key of the one decision that covers every overpayment. */
export const OVERPAYMENTS_KEY = 'overpayments';

/** Subject key of the expense-account decision for one invoice description. */
export function expenseAccountKey(description: string): string {
  return `expense_account:${description}`;
}

/** Subject key of the decision on one payment that names no invoice. */
export function paymentKey(txId: string): string {
  return `payment:${txId}`;
}

/** Subject key of the decision on one invoice reduced after payment. */
export function reducedKey(invoiceNo: string): string {
  return `reduced_after_payment:${invoiceNo}`;
}

/**
 * Subject key of the decision on partners listed twice: the same key
 * whatever the order of the numbers.
 *
 * @example
 * mergeKey(['K00002', 'K00001']) // 'partner_merge:K00001+K00002'
 */
export function mergeKey(partnerNos: string[]): string {
  return `partner_merge:${[...partnerNos].sort().join('+')}`;
}

/** Subject key of the decision on one partner's country. */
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

/**
 * Proposes an expense account for a supplier invoice description, where the
 * chart suggests one.
 *
 * @param accountExists Whether the customer's chart has the account; the
 *   proposal is only made when it does.
 * @returns Null when there is nothing to propose.
 */
export function proposedExpenseAccount(
  description: string,
  accountExists: (account: string) => boolean,
): { account: string } | null {
  const account = Object.hasOwn(EXPENSE_PROPOSALS, description)
    ? EXPENSE_PROPOSALS[description]
    : undefined;
  return account !== undefined && accountExists(account) ? { account } : null;
}

const normalised = (name: string) =>
  name.trim().replaceAll(/\s+/g, ' ').toLowerCase();

/**
 * Finds the partners a statement's counterparty name could be: the same
 * name, or the name without what follows it. The statement often drops the
 * legal form. Capitals and repeated spaces make no difference.
 *
 * @returns The partner numbers, sorted; empty when the statement gives no
 *   name.
 * @example
 * partnersNamed('Muster Technik', [
 *   { partnerNo: 'K00001', name: 'Muster Technik GmbH' },
 * ]) // ['K00001']
 */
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

/**
 * Proposes Germany as a partner's country, only where the VAT id has the
 * German form: DE and nine digits, spaces ignored (docs/data-findings.md,
 * Q6).
 *
 * @returns Null when there is nothing to propose.
 */
export function proposedCountry(
  vatId: string | null,
): { country: string } | null {
  return GERMAN_VAT_ID.test((vatId ?? '').replaceAll(' ', ''))
    ? { country: 'DE' }
    : null;
}

type CreditTreatment = 'keep_as_credit' | 'refund';
const CREDIT_TREATMENTS: unknown[] = ['keep_as_credit', 'refund'];

/**
 * A valid answer to a decision, by kind. For `partner_merge`, `keep` is the
 * partner number that stands for all of them, or null: they are separate
 * partners and stay so.
 */
export type Choice =
  | { kind: 'expense_account'; account: string }
  | { kind: 'one_cent'; treatment: 'add_to_net' }
  | { kind: 'fx_difference_account'; account: string }
  | { kind: 'unassigned_payment'; partnerNo: string }
  | { kind: 'overpayments'; treatment: CreditTreatment }
  | { kind: 'reduced_after_payment'; treatment: CreditTreatment }
  | { kind: 'partner_merge'; keep: string | null }
  | { kind: 'partner_country'; country: string };

/** An answer that passed the check, or the reason it was refused. */
export type ValidatedChoice =
  { ok: true; choice: Choice } | { ok: false; reason: string };

/**
 * What an answer is checked against: the customer's own chart and partners,
 * and the decision's subject.
 */
export interface ChoiceContext {
  /** The account numbers an account answer may name. */
  expenseAccounts: string[];
  /** The partner numbers a payment may be assigned to. */
  partnerNos: string[];
  /**
   * What the decision is about. For a partner merge, its `partners` lists
   * the numbers to choose from.
   */
  subject: Record<string, unknown>;
}

const COUNTRY = /^[A-Z]{2}$/;

/**
 * Checks the finance lead's answer to a decision before anything is stored,
 * and keeps nothing of it but the fields of its kind.
 *
 * @param kind The decision's kind; an unknown one is refused.
 * @param answer The answer as it was sent, unchecked.
 * @returns The answer, or the refusal: 'not_an_expense_account',
 *   'unknown_treatment', 'unknown_partner', 'not_one_of_the_partners',
 *   'not_a_country_code' or 'unknown_kind'.
 */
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
