import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { validateChoice, type Choice } from '../core/decisions/kinds.js';
import {
  Account,
  AccountMapping,
  Decision,
  DecisionAnswer,
  JournalEntry,
  JournalLine,
  Partner,
} from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import { matchBankIn } from '../pipeline/bank.js';
import { raiseDecisionsIn } from '../pipeline/decide.js';
import {
  postInvoicesIn,
  reverseEntry,
  type EntryToReverse,
} from '../pipeline/post.js';

// Applying a decision: store the answer, then let the pipeline's own Post
// and Match steps book what it unlocks, all in one transaction. There is no
// second way a booking comes into existence.

export class DecisionError extends Error {
  constructor(
    readonly code: 'not_found' | 'invalid_choice' | 'same_answer',
    message: string,
  ) {
    super(message);
    this.name = 'DecisionError';
  }
}

export interface AccountChange {
  account: string;
  name: string;
  // Debits minus credits, in EUR cents.
  before: number;
  after: number;
}

// What a decision does to the books.
export interface DecisionEffect {
  invoicesBooked: number;
  invoicesReversed: number;
  paymentsBooked: number;
  paymentsReversed: number;
  accounts: AccountChange[];
}

async function balances(
  sequelize: Sequelize,
  transaction: Transaction,
): Promise<Map<string, { name: string; balance: number }>> {
  const rows = await sequelize.query<{
    number: string;
    name: string;
    balance: string;
  }>(
    `SELECT a.number, a.name,
            coalesce(sum(l.debit_cents) - sum(l.credit_cents), 0) AS balance
     FROM account a LEFT JOIN journal_line l ON l.account_id = a.id
     GROUP BY a.number, a.name`,
    { type: QueryTypes.SELECT, transaction },
  );
  return new Map(
    rows.map((row) => [
      row.number,
      { name: row.name, balance: Number(row.balance) },
    ]),
  );
}

// Reverses every booking that still stands and fits the condition, so that
// it is booked again under the new answer. `e` is the entry.
async function reverseLive(
  sequelize: Sequelize,
  tenantId: string,
  condition: string,
  bind: unknown[],
  transaction: Transaction,
): Promise<EntryToReverse[]> {
  const entries = await sequelize.query<EntryToReverse>(
    `SELECT e.id AS entry_id, e.entry_date, e.invoice_version_id,
            e.bank_transaction_id
     FROM journal_entry e
     WHERE e.reverses_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id)
       AND ${condition}
     ORDER BY e.created_at, e.id`,
    { bind, type: QueryTypes.SELECT, transaction },
  );
  for (const entry of entries) {
    await reverseEntry(tenantId, entry, transaction);
  }
  return entries;
}

const INVOICES_DESCRIBED = `EXISTS (
  SELECT 1 FROM invoice_current c JOIN invoice i ON i.id = c.invoice_id
  WHERE c.id = e.invoice_version_id AND i.direction = 'incoming'
    AND c.description = $1)`;

// Zero-rated invoices are booked by the partner's country.
const ZERO_RATED_OF_PARTNER = `e.rule_id IN ('OUT-EU0', 'OUT-X0') AND EXISTS (
  SELECT 1 FROM invoice_current c
  JOIN invoice i ON i.id = c.invoice_id
  JOIN partner p ON p.id = i.partner_id
  WHERE c.id = e.invoice_version_id AND p.partner_no = $1)`;

const PAYMENT_OF = `EXISTS (
  SELECT 1 FROM bank_transaction t
  WHERE t.id = e.bank_transaction_id AND t.tx_id = $1)`;

// In a foreign-currency payment, the one line that states no original
// amount is the exchange-rate difference.
const WITH_DIFFERENCE_ON = `e.rule_id LIKE '%+FX' AND EXISTS (
  SELECT 1 FROM journal_line l
  WHERE l.entry_id = e.id AND l.account_id = $1
    AND l.original_currency IS NULL)`;

// A changed account for exchange-rate differences: each payment that has
// one is reversed and booked again, the same but for that account. The
// matching is not repeated, so what a payment paid stays as it was.
async function moveDifferences(
  sequelize: Sequelize,
  tenantId: string,
  fromAccountId: string,
  toAccountId: string,
  transaction: Transaction,
): Promise<number> {
  const entries = await reverseLive(
    sequelize,
    tenantId,
    WITH_DIFFERENCE_ON,
    [fromAccountId],
    transaction,
  );
  for (const reversed of entries) {
    const old = (await JournalEntry.findByPk(reversed.entry_id, {
      transaction,
    })) as JournalEntry;
    const bookings = await JournalEntry.count({
      where: {
        bankTransactionId: reversed.bank_transaction_id,
        reversesId: null,
      },
      transaction,
    });
    const entry = await JournalEntry.create(
      {
        tenantId,
        entryDate: old.entryDate,
        ruleId: old.ruleId,
        invoiceVersionId: null,
        bankTransactionId: old.bankTransactionId,
        reversesId: null,
        idempotencyKey: `bank-transaction:${old.bankTransactionId}#${bookings + 1}`,
      },
      { transaction },
    );
    const lines = await JournalLine.findAll({
      where: { entryId: old.id },
      order: [['lineNo', 'ASC']],
      transaction,
    });
    await JournalLine.bulkCreate(
      lines.map((line) => ({
        tenantId,
        entryId: entry.id,
        lineNo: line.lineNo,
        accountId:
          line.originalCurrency === null ? toAccountId : line.accountId,
        debitCents: line.debitCents,
        creditCents: line.creditCents,
        originalCurrency: line.originalCurrency,
        originalCents: line.originalCents,
        fxRateE4: line.fxRateE4,
        fxRateDate: line.fxRateDate,
        partnerId: line.partnerId,
        invoiceId: line.invoiceId,
      })),
      { transaction },
    );
  }
  return entries.length;
}

// The others of the group point to the one that is kept; with no merge,
// none points anywhere.
async function mergePartners(
  sequelize: Sequelize,
  partnerNos: string[],
  keep: string | null,
  transaction: Transaction,
): Promise<void> {
  await sequelize.query(
    `UPDATE partner SET merged_into_id =
       CASE WHEN $2::text IS NULL OR partner_no = $2 THEN NULL
            ELSE (SELECT k.id FROM partner k WHERE k.partner_no = $2) END
     WHERE partner_no = ANY($1::text[])`,
    { bind: [partnerNos, keep], transaction },
  );
}

async function storeMapping(
  tenantId: string,
  decision: Decision,
  accountId: string,
  transaction: Transaction,
): Promise<void> {
  const description = decision.subject.description as string;
  const existing = await AccountMapping.findOne({
    where: { description },
    transaction,
  });
  if (existing === null) {
    await AccountMapping.create(
      {
        tenantId,
        description,
        accountId,
        source: 'decision',
        decisionId: decision.id,
      },
      { transaction },
    );
  } else {
    await existing.update(
      { accountId, source: 'decision', decisionId: decision.id },
      { transaction },
    );
  }
}

async function applyIn(
  sequelize: Sequelize,
  tenantId: string,
  decisionId: string,
  answer: unknown,
  decidedBy: string,
  transaction: Transaction,
): Promise<DecisionEffect> {
  const decision = await Decision.findByPk(decisionId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (decision === null) {
    throw new DecisionError('not_found', 'This decision does not exist.');
  }
  const accounts = await Account.findAll({ transaction });
  const partners = await Partner.findAll({
    attributes: ['partnerNo'],
    transaction,
  });
  const validated = validateChoice(decision.kind, answer, {
    expenseAccounts: accounts
      .filter((account) => account.type === 'expense')
      .map((account) => account.number),
    partnerNos: partners.map((partner) => partner.partnerNo),
    subject: decision.subject,
  });
  if (!validated.ok) {
    throw new DecisionError(
      'invalid_choice',
      `This answer cannot be used: ${validated.reason}.`,
    );
  }
  const choice: Choice = validated.choice;
  const { kind: _kind, ...stored } = choice;
  if (JSON.stringify(decision.choice) === JSON.stringify(stored)) {
    throw new DecisionError('same_answer', 'This is already the answer.');
  }

  const previous = decision.choice;
  const before = await balances(sequelize, transaction);
  const answers = await DecisionAnswer.count({
    where: { decisionId },
    transaction,
  });
  await DecisionAnswer.create(
    { tenantId, decisionId, answerNo: answers + 1, choice: stored, decidedBy },
    { transaction },
  );
  await decision.update(
    { status: 'decided', choice: stored, decidedBy, decidedAt: new Date() },
    { transaction },
  );

  // A changed answer: what stands under the old one is reversed first; the
  // Post and Match steps below book it again under the new one.
  const changed = answers > 0;
  const accountId = (number: unknown) =>
    (accounts.find((item) => item.number === number) as Account).id;
  let invoicesReversed = 0;
  let paymentsReversed = 0;
  let paymentsRebooked = 0;
  if (choice.kind === 'expense_account') {
    if (changed) {
      const reversed = await reverseLive(
        sequelize,
        tenantId,
        INVOICES_DESCRIBED,
        [decision.subject.description],
        transaction,
      );
      invoicesReversed = reversed.length;
    }
    await storeMapping(
      tenantId,
      decision,
      accountId(choice.account),
      transaction,
    );
  } else if (choice.kind === 'fx_difference_account' && changed) {
    paymentsReversed = await moveDifferences(
      sequelize,
      tenantId,
      accountId((previous as Record<string, unknown>).account),
      accountId(choice.account),
      transaction,
    );
    paymentsRebooked = paymentsReversed;
  } else if (choice.kind === 'unassigned_payment' && changed) {
    const reversed = await reverseLive(
      sequelize,
      tenantId,
      PAYMENT_OF,
      [decision.subject.txId],
      transaction,
    );
    paymentsReversed = reversed.length;
  } else if (choice.kind === 'partner_country' && changed) {
    const reversed = await reverseLive(
      sequelize,
      tenantId,
      ZERO_RATED_OF_PARTNER,
      [decision.subject.partnerNo],
      transaction,
    );
    invoicesReversed = reversed.length;
  } else if (choice.kind === 'partner_merge') {
    await mergePartners(
      sequelize,
      decision.subject.partners as string[],
      choice.keep,
      transaction,
    );
  }

  const posted = await postInvoicesIn(sequelize, tenantId, transaction);
  const matched = await matchBankIn(sequelize, tenantId, transaction);
  await raiseDecisionsIn(sequelize, tenantId, transaction);

  const after = await balances(sequelize, transaction);
  const moved: AccountChange[] = [];
  for (const [account, { name, balance }] of after) {
    // Both maps list every account of the chart.
    const was = (before.get(account) as { balance: number }).balance;
    if (was !== balance) {
      moved.push({ account, name, before: was, after: balance });
    }
  }
  moved.sort((a, b) => a.account.localeCompare(b.account));
  return {
    invoicesBooked: posted.posted,
    invoicesReversed,
    paymentsBooked: matched.matched + matched.onAccount + paymentsRebooked,
    paymentsReversed,
    accounts: moved,
  };
}

// Applies a decision and returns what it did to the books.
export function decide(
  sequelize: Sequelize,
  tenantId: string,
  decisionId: string,
  answer: unknown,
  decidedBy: string,
): Promise<DecisionEffect> {
  return withTenant(sequelize, tenantId, (transaction) =>
    applyIn(sequelize, tenantId, decisionId, answer, decidedBy, transaction),
  );
}

class RollBack extends Error {}

// What a decision would do, without doing it: the decision is applied by
// the same code and the transaction is then rolled back. A preview can
// therefore not differ from the real effect.
export async function previewDecision(
  sequelize: Sequelize,
  tenantId: string,
  decisionId: string,
  answer: unknown,
): Promise<DecisionEffect> {
  let effect: DecisionEffect | undefined;
  try {
    await withTenant(sequelize, tenantId, async (transaction) => {
      effect = await applyIn(
        sequelize,
        tenantId,
        decisionId,
        answer,
        'preview',
        transaction,
      );
      throw new RollBack();
    });
  } catch (error) {
    if (!(error instanceof RollBack)) {
      throw error;
    }
  }
  return effect as DecisionEffect;
}
