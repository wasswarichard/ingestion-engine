import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import {
  expenseAccountKey,
  ONE_CENT_KEY,
  proposedExpenseAccount,
} from '../core/decisions/kinds.js';
import { Account } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import type { StageCounts } from './stage.js';

// Stage 6, Decide: turn what waits into questions for the finance lead.
// One decision per subject, however many invoices wait for it. The evidence
// of an open decision is refreshed; an answered one is left as it is.

interface Raised {
  kind: string;
  subjectKey: string;
  subject: Record<string, unknown>;
  proposal: Record<string, unknown> | null;
}

async function upsert(
  sequelize: Sequelize,
  tenantId: string,
  decision: Raised,
  transaction: Transaction,
): Promise<boolean> {
  const rows = await sequelize.query<{ inserted: boolean }>(
    `INSERT INTO decision (tenant_id, kind, subject_key, status, subject, proposal)
     VALUES ($1, $2, $3, 'open', $4, $5)
     ON CONFLICT (tenant_id, subject_key) DO UPDATE
       SET subject = EXCLUDED.subject
       WHERE decision.status = 'open'
     RETURNING (xmax = 0) AS inserted`,
    {
      bind: [
        tenantId,
        decision.kind,
        decision.subjectKey,
        JSON.stringify(decision.subject),
        decision.proposal === null ? null : JSON.stringify(decision.proposal),
      ],
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return rows.length > 0 && rows[0].inserted;
}

export function raiseDecisions(
  sequelize: Sequelize,
  tenantId: string,
): Promise<StageCounts> {
  return withTenant(sequelize, tenantId, (transaction) =>
    raiseDecisionsIn(sequelize, tenantId, transaction),
  );
}

export async function raiseDecisionsIn(
  sequelize: Sequelize,
  tenantId: string,
  transaction: Transaction,
): Promise<StageCounts> {
  const accounts = await Account.findAll({ transaction });
  const numbers = new Set(accounts.map((account) => account.number));
  let raised = 0;

  // One per supplier description that has no expense account.
  const descriptions = await sequelize.query<{
    description: string;
    invoices: number;
    net_cents: string;
  }>(
    `SELECT c.description, count(*)::int AS invoices,
            sum(abs(c.net_cents)) AS net_cents
     FROM posting_hold h
     JOIN invoice_current c ON c.id = h.invoice_version_id
     WHERE h.released_at IS NULL AND h.reason = 'no_account_mapping'
       AND c.description IS NOT NULL
     GROUP BY c.description
     ORDER BY c.description`,
    { type: QueryTypes.SELECT, transaction },
  );
  for (const row of descriptions) {
    const isNew = await upsert(
      sequelize,
      tenantId,
      {
        kind: 'expense_account',
        subjectKey: expenseAccountKey(row.description),
        subject: {
          description: row.description,
          invoices: row.invoices,
          netCents: Number(row.net_cents),
        },
        proposal: proposedExpenseAccount(row.description, (account) =>
          numbers.has(account),
        ),
      },
      transaction,
    );
    raised += isNew ? 1 : 0;
  }

  // One for all invoices whose gross is a cent away from net plus VAT.
  const [cent] = await sequelize.query<{ invoices: number }>(
    `SELECT count(*)::int AS invoices FROM posting_hold h
     WHERE h.released_at IS NULL AND h.reason = 'gross_off_by_one_cent'`,
    { type: QueryTypes.SELECT, transaction },
  );
  if (cent.invoices > 0) {
    const isNew = await upsert(
      sequelize,
      tenantId,
      {
        kind: 'one_cent',
        subjectKey: ONE_CENT_KEY,
        subject: { invoices: cent.invoices, totalCents: cent.invoices },
        proposal: { treatment: 'add_to_net' },
      },
      transaction,
    );
    raised += isNew ? 1 : 0;
  }

  const [open] = await sequelize.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM decision WHERE status = 'open'`,
    { type: QueryTypes.SELECT, transaction },
  );
  return { raised, open: open.n };
}
