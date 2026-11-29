/**
 * Stage 6, decide: turns what waits into questions for the finance lead.
 * One decision per subject, however many invoices or payments wait for it
 * (see D62). The evidence of an open decision is refreshed; an answered one
 * is left as it is.
 */
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import {
  countryKey,
  expenseAccountKey,
  FX_DIFFERENCE_KEY,
  mergeKey,
  ONE_CENT_KEY,
  OVERPAYMENTS_KEY,
  paymentKey,
  partnersNamed,
  proposedCountry,
  proposedExpenseAccount,
  reducedKey,
} from '../core/decisions/kinds.js';
import { ASSIGNABLE_REASONS } from '../core/matching/payment.js';
import { Account, Partner } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import type { StageCounts } from './stage.js';

/** A question the data calls for, before it is stored. */
interface Raised {
  kind: string;
  /**
   * A fact from the data that names what the question is about; one decision
   * per key.
   */
  subjectKey: string;
  /** The evidence shown to the finance lead. */
  subject: Record<string, unknown>;
  /**
   * The answer suggested to the finance lead. Null when the data suggests none.
   */
  proposal: Record<string, unknown> | null;
}

/**
 * Stores a new decision, or refreshes the evidence of one that is still open.
 * Returns true when it is new.
 */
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

/**
 * Raises the decisions the books call for, in one transaction of its own.
 * Safe to run again: there is one decision per subject key.
 *
 * @returns See `raiseDecisionsIn`.
 */
export function raiseDecisions(
  sequelize: Sequelize,
  tenantId: string,
): Promise<StageCounts> {
  return withTenant(sequelize, tenantId, (transaction) =>
    raiseDecisionsIn(sequelize, tenantId, transaction),
  );
}

/**
 * Raises the decisions the books call for, within a transaction the caller
 * already holds (a decision being applied). Four kinds come from what is
 * held: an expense account per supplier description, the one-cent
 * difference, the account for exchange-rate differences, and the partner of
 * each payment that names no invoice. Four kinds hold nothing back (see
 * D69): overpayments, invoices reduced after payment, partners listed twice,
 * and partners without a country.
 *
 * @returns `raised`: decisions created by this call; `open`: all decisions
 *   that wait for an answer now.
 */
export async function raiseDecisionsIn(
  sequelize: Sequelize,
  tenantId: string,
  transaction: Transaction,
): Promise<StageCounts> {
  const accounts = await Account.findAll({ transaction });
  const numbers = new Set(accounts.map((account) => account.number));
  const select = <Row extends object>(sql: string) =>
    sequelize.query<Row>(sql, { type: QueryTypes.SELECT, transaction });
  const raise: Raised[] = [];

  // One per supplier description that has no expense account.
  const descriptions = await select<{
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
  );
  for (const row of descriptions) {
    raise.push({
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
    });
  }

  // One for all invoices whose gross is a cent away from net plus VAT.
  const [cent] = await select<{ invoices: number }>(
    `SELECT count(*)::int AS invoices FROM posting_hold h
     WHERE h.released_at IS NULL AND h.reason = 'gross_off_by_one_cent'`,
  );
  if (cent.invoices > 0) {
    raise.push({
      kind: 'one_cent',
      subjectKey: ONE_CENT_KEY,
      subject: { invoices: cent.invoices, totalCents: cent.invoices },
      proposal: { treatment: 'add_to_net' },
    });
  }

  // One for all payments in a foreign currency: where the exchange-rate
  // difference goes. The chart suggests no account, so nothing is proposed.
  const foreign = await select<{
    currency: string;
    payments: number;
    cents: string;
  }>(
    `SELECT t.currency, count(*)::int AS payments,
            sum(abs(t.amount_cents)) AS cents
     FROM posting_hold h
     JOIN bank_transaction t ON t.id = h.bank_transaction_id
     WHERE h.released_at IS NULL AND h.reason = 'foreign_currency_payment'
     GROUP BY t.currency ORDER BY t.currency`,
  );
  if (foreign.length > 0) {
    raise.push({
      kind: 'fx_difference_account',
      subjectKey: FX_DIFFERENCE_KEY,
      subject: {
        payments: foreign.reduce((sum, row) => sum + row.payments, 0),
        stated: foreign.map((row) => ({
          currency: row.currency,
          cents: Number(row.cents),
        })),
      },
      proposal: null,
    });
  }

  // One per payment no rule can place (it names no invoice, or what it
  // names cannot be paid by it): whose is it?
  const unassigned = await select<{
    tx_id: string;
    booking_date: string;
    amount_cents: string;
    currency: string;
    counterparty_name: string | null;
    reference: string | null;
    reason: string;
  }>(
    `SELECT t.tx_id, t.booking_date, t.amount_cents, t.currency,
            t.counterparty_name, t.reference, h.reason
     FROM posting_hold h
     JOIN bank_transaction t ON t.id = h.bank_transaction_id
     WHERE h.released_at IS NULL
       AND h.reason IN (${ASSIGNABLE_REASONS.map((reason) => `'${reason}'`).join(', ')})
     ORDER BY t.tx_id`,
  );
  const partners = await Partner.findAll({ transaction });
  for (const row of unassigned) {
    const candidates = partnersNamed(row.counterparty_name, partners);
    raise.push({
      kind: 'unassigned_payment',
      subjectKey: paymentKey(row.tx_id),
      subject: {
        txId: row.tx_id,
        bookingDate: row.booking_date,
        amountCents: Number(row.amount_cents),
        currency: row.currency,
        counterpartyName: row.counterparty_name,
        reference: row.reference,
        reason: row.reason,
        candidates,
      },
      // Only where the name fits exactly one partner.
      proposal: candidates.length === 1 ? { partnerNo: candidates[0] } : null,
    });
  }

  // One for all overpayments: they are booked; what happens to the credit?
  const [over] = await select<{ payments: number; cents: string }>(
    `SELECT count(DISTINCT e.id)::int AS payments,
            coalesce(sum(l.debit_cents + l.credit_cents), 0) AS cents
     FROM journal_entry e
     JOIN journal_line l ON l.entry_id = e.id
     WHERE e.rule_id LIKE 'PAY-OVER%' AND e.reverses_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id)
       AND l.partner_id IS NOT NULL AND l.invoice_id IS NULL`,
  );
  if (over.payments > 0) {
    raise.push({
      kind: 'overpayments',
      subjectKey: OVERPAYMENTS_KEY,
      subject: { payments: over.payments, totalCents: Number(over.cents) },
      proposal: null,
    });
  }

  // One per invoice that was reduced after more than that had been paid.
  const reduced = await select<{
    invoice_no: string;
    partner_no: string;
    currency: string;
    overpaid_cents: string;
  }>(
    `SELECT i.invoice_no, p.partner_no, c.currency,
            paid.cents - abs(c.gross_cents) AS overpaid_cents
     FROM invoice_current c
     JOIN invoice i ON i.id = c.invoice_id
     JOIN partner p ON p.id = i.partner_id
     CROSS JOIN LATERAL (SELECT coalesce(sum(m.amount_cents), 0) AS cents
                         FROM payment_match m
                         WHERE m.invoice_id = i.id) paid
     WHERE paid.cents > abs(c.gross_cents)
     ORDER BY i.invoice_no`,
  );
  for (const row of reduced) {
    raise.push({
      kind: 'reduced_after_payment',
      subjectKey: reducedKey(row.invoice_no),
      subject: {
        invoiceNo: row.invoice_no,
        partnerNo: row.partner_no,
        currency: row.currency,
        overpaidCents: Number(row.overpaid_cents),
      },
      proposal: null,
    });
  }

  // One per group of partners with the same VAT id and the same account:
  // are they one? The earliest number is proposed as the one to keep.
  const groups = await select<{ partner_nos: string[] }>(
    `SELECT array_agg(partner_no ORDER BY partner_no) AS partner_nos
     FROM partner
     WHERE vat_id IS NOT NULL AND iban IS NOT NULL
     GROUP BY vat_id, iban HAVING count(*) > 1
     ORDER BY 1`,
  );
  for (const group of groups) {
    raise.push({
      kind: 'partner_merge',
      subjectKey: mergeKey(group.partner_nos),
      subject: { partners: group.partner_nos },
      proposal: { keep: group.partner_nos[0] },
    });
  }

  // One per partner without a country.
  for (const partner of partners.filter((item) => item.country === null)) {
    raise.push({
      kind: 'partner_country',
      subjectKey: countryKey(partner.partnerNo),
      subject: { partnerNo: partner.partnerNo },
      proposal: proposedCountry(partner.vatId),
    });
  }

  let raised = 0;
  for (const decision of raise) {
    const isNew = await upsert(sequelize, tenantId, decision, transaction);
    raised += isNew ? 1 : 0;
  }
  const [open] = await select<{ n: number }>(
    `SELECT count(*)::int AS n FROM decision WHERE status = 'open'`,
  );
  return { raised, open: open.n };
}
