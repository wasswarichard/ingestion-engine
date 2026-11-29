import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { validateChoice, type Choice } from '../core/decisions/kinds.js';
import {
  Account,
  AccountMapping,
  Decision,
  DecisionAnswer,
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

// Reverses the live booking of every invoice with this description, so
// that they are booked again under the new answer.
async function reverseBookingsOf(
  sequelize: Sequelize,
  tenantId: string,
  description: string,
  transaction: Transaction,
): Promise<number> {
  const entries = await sequelize.query<EntryToReverse>(
    `SELECT e.id AS entry_id, e.entry_date, e.invoice_version_id
     FROM journal_entry e
     JOIN invoice_current c ON c.id = e.invoice_version_id
     JOIN invoice i ON i.id = c.invoice_id
     WHERE i.direction = 'incoming' AND c.description = $1
       AND e.reverses_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id)
     ORDER BY e.created_at, e.id`,
    { bind: [description], type: QueryTypes.SELECT, transaction },
  );
  for (const entry of entries) {
    await reverseEntry(tenantId, entry, transaction);
  }
  return entries.length;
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
  const validated = validateChoice(
    decision.kind,
    answer,
    accounts
      .filter((account) => account.type === 'expense')
      .map((account) => account.number),
  );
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

  let reversed = 0;
  if (choice.kind === 'expense_account') {
    const account = accounts.find((item) => item.number === choice.account);
    // A changed answer: what was booked under the old account is reversed
    // first; the Post step below books it again under the new one.
    if (answers > 0) {
      reversed = await reverseBookingsOf(
        sequelize,
        tenantId,
        decision.subject.description as string,
        transaction,
      );
    }
    await storeMapping(
      tenantId,
      decision,
      (account as Account).id,
      transaction,
    );
  }

  const posted = await postInvoicesIn(sequelize, tenantId, transaction);
  const matched = await matchBankIn(sequelize, tenantId, transaction);
  await raiseDecisionsIn(sequelize, tenantId, transaction);

  const after = await balances(sequelize, transaction);
  const changed: AccountChange[] = [];
  for (const [account, { name, balance }] of after) {
    // Both maps list every account of the chart.
    const was = (before.get(account) as { balance: number }).balance;
    if (was !== balance) {
      changed.push({ account, name, before: was, after: balance });
    }
  }
  changed.sort((a, b) => a.account.localeCompare(b.account));
  return {
    invoicesBooked: posted.posted,
    invoicesReversed: reversed,
    paymentsBooked: matched.matched,
    accounts: changed,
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
