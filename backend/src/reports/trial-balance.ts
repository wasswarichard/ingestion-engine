/**
 * The trial balance: what stands on every account of the chart. A report;
 * it reads the journal and writes nothing.
 */
import { QueryTypes, type Sequelize } from 'sequelize';
import { withTenant } from '../db/tenant.js';

/** One account of the chart with everything booked on it. */
export interface AccountBalance {
  number: string;
  name: string;
  /** asset, liability, revenue or expense, as the chart says. */
  type: string;
  /** EUR cents booked on the debit side. */
  debitCents: number;
  /** EUR cents booked on the credit side. */
  creditCents: number;
  /** Debits less credits, in EUR cents. Negative: a credit balance. */
  balanceCents: number;
}

/** The balances of all accounts and their totals. */
export interface TrialBalance {
  accounts: AccountBalance[];
  /** Sum of all debits, in EUR cents. Equal to `creditCents`. */
  debitCents: number;
  creditCents: number;
}

/**
 * Reads the balance of every account of the tenant's chart, also of those
 * nothing is booked on, ordered by account number.
 */
export function trialBalance(
  sequelize: Sequelize,
  tenantId: string,
): Promise<TrialBalance> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const rows = await sequelize.query<{
      number: string;
      name: string;
      type: string;
      debit_cents: string;
      credit_cents: string;
    }>(
      `SELECT a.number, a.name, a.type,
              coalesce(sum(l.debit_cents), 0) AS debit_cents,
              coalesce(sum(l.credit_cents), 0) AS credit_cents
       FROM account a LEFT JOIN journal_line l ON l.account_id = a.id
       GROUP BY a.id, a.number, a.name, a.type
       ORDER BY a.number`,
      { type: QueryTypes.SELECT, transaction },
    );
    const accounts = rows.map((row) => ({
      number: row.number,
      name: row.name,
      type: row.type,
      debitCents: Number(row.debit_cents),
      creditCents: Number(row.credit_cents),
      balanceCents: Number(row.debit_cents) - Number(row.credit_cents),
    }));
    return {
      accounts,
      debitCents: accounts.reduce((sum, row) => sum + row.debitCents, 0),
      creditCents: accounts.reduce((sum, row) => sum + row.creditCents, 0),
    };
  });
}
