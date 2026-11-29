/**
 * The checks of verify: each one is a statement that counts what breaks an
 * invariant of the books (entries balance, every row has an outcome, the
 * bank account agrees with the statement), and the comparison that shows a
 * second load changes nothing.
 */
import { QueryTypes, type Sequelize } from 'sequelize';
import { ASSIGNABLE_REASONS } from '../core/matching/payment.js';

/** The outcome of one check, as printed in the report. */
export interface CheckResult {
  /** The invariant, as a sentence. */
  name: string;
  ok: boolean;
  /**
   * The numbers behind the result: totals when it passed, the count of
   * violations when it failed.
   */
  detail: string;
}

/** One invariant and the statement that checks it. */
interface Check {
  name: string;
  /**
   * Returns one row: `violations`, the number of cases that break the
   * invariant, and `detail`, a line of numbers.
   */
  sql: string;
}

/** The `to_char` format for an amount in a detail line. */
const AMOUNT = `'FM999,999,999,990.00'`;

/**
 * Counts the live bookings of the invoice version `c`. Live: not a reversal,
 * and not reversed.
 */
const LIVE_ENTRIES = `
  (SELECT count(*) FROM journal_entry e
   WHERE e.invoice_version_id = c.id AND e.reverses_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id))`;

/** The invariants of the books, in the order they are reported. */
const CHECKS: Check[] = [
  {
    name: 'Every landed file has all of its rows',
    sql: `
      SELECT count(*) FILTER (WHERE f.row_count <> stored.n)::int AS violations,
             count(*) || ' files, ' || coalesce(sum(stored.n), 0) || ' rows' AS detail
      FROM source_file f
      CROSS JOIN LATERAL (SELECT count(*) AS n FROM raw_record r
                          WHERE r.source_file_id = f.id) stored`,
  },
  {
    name: 'Every row has an outcome',
    sql: `
      SELECT count(*) FILTER (WHERE r.outcome IS NULL)::int AS violations,
             count(*) FILTER (WHERE r.outcome = 'loaded') || ' loaded, '
             || count(*) FILTER (WHERE r.outcome = 'duplicate') || ' duplicates, '
             || count(*) FILTER (WHERE r.outcome = 'rejected') || ' rejected' AS detail
      FROM raw_record r`,
  },
  {
    name: 'Every journal entry balances',
    sql: `
      SELECT ((SELECT count(*) FROM (
                 SELECT entry_id FROM journal_line GROUP BY entry_id
                 HAVING sum(debit_cents) <> sum(credit_cents)) unbalanced)
              + CASE WHEN coalesce(sum(debit_cents), 0) <> coalesce(sum(credit_cents), 0)
                     THEN 1 ELSE 0 END)::int AS violations,
             (SELECT count(*) FROM journal_entry) || ' entries; debits '
             || to_char(coalesce(sum(debit_cents), 0) / 100.0, ${AMOUNT})
             || ', credits '
             || to_char(coalesce(sum(credit_cents), 0) / 100.0, ${AMOUNT}) AS detail
      FROM journal_line`,
  },
  {
    name: 'Every journal entry has at least two lines',
    sql: `
      SELECT count(*) FILTER (WHERE lines.n < 2)::int AS violations,
             coalesce(sum(lines.n), 0) || ' lines' AS detail
      FROM journal_entry e
      CROSS JOIN LATERAL (SELECT count(*) AS n FROM journal_line l
                          WHERE l.entry_id = e.id) lines`,
  },
  {
    name: 'Every valid invoice version is booked once, or held, or zero',
    sql: `
      WITH state AS (
        SELECT c.gross_cents, ${LIVE_ENTRIES} AS live,
               EXISTS (SELECT 1 FROM posting_hold h
                       WHERE h.invoice_version_id = c.id
                         AND h.released_at IS NULL) AS held
        FROM invoice_current c)
      SELECT count(*) FILTER (WHERE NOT (
               (live = 1 AND NOT held)
               OR (live = 0 AND held)
               OR (live = 0 AND NOT held AND gross_cents = 0)))::int AS violations,
             count(*) || ' invoices: '
             || count(*) FILTER (WHERE live = 1) || ' booked, '
             || count(*) FILTER (WHERE held) || ' held, '
             || count(*) FILTER (WHERE live = 0 AND NOT held) || ' zero' AS detail
      FROM state`,
  },
  {
    name: 'Every replaced version has had its booking reversed',
    sql: `
      SELECT count(*) FILTER (WHERE NOT EXISTS (
               SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id))::int AS violations,
             count(*) || ' replaced bookings' AS detail
      FROM journal_entry e
      WHERE e.reverses_id IS NULL
        AND EXISTS (SELECT 1 FROM invoice_version newer
                    WHERE newer.supersedes_id = e.invoice_version_id)`,
  },
  {
    name: 'Every reversal is the mirror image of its entry',
    sql: `
      SELECT count(*) FILTER (WHERE mirror.account_id IS NULL
                                 OR mirror.debit_cents <> l.credit_cents
                                 OR mirror.credit_cents <> l.debit_cents)::int AS violations,
             count(DISTINCT r.id) || ' reversals' AS detail
      FROM journal_entry r
      JOIN journal_line l ON l.entry_id = r.reverses_id
      LEFT JOIN journal_line mirror
        ON mirror.entry_id = r.id AND mirror.line_no = l.line_no
       AND mirror.account_id = l.account_id
      WHERE r.reverses_id IS NOT NULL`,
  },
  {
    name: 'Every bank transaction is booked once, or held',
    sql: `
      WITH state AS (
        SELECT (SELECT count(*) FROM journal_entry e
                WHERE e.bank_transaction_id = t.id AND e.reverses_id IS NULL
                  AND NOT EXISTS (SELECT 1 FROM journal_entry r
                                  WHERE r.reverses_id = e.id)) AS entries,
               EXISTS (SELECT 1 FROM posting_hold h
                       WHERE h.bank_transaction_id = t.id
                         AND h.released_at IS NULL) AS held
        FROM bank_transaction t)
      SELECT count(*) FILTER (WHERE NOT ((entries = 1 AND NOT held)
                                      OR (entries = 0 AND held)))::int AS violations,
             count(*) || ' transactions: '
             || count(*) FILTER (WHERE entries = 1) || ' booked, '
             || count(*) FILTER (WHERE held) || ' held' AS detail
      FROM state`,
  },
  {
    // What is not booked waits; it is shown per currency. A payment in a
    // foreign currency counts at the rate of its booking date, worked out
    // here again from the rate table.
    name: 'The bank account in the books agrees with the statement',
    sql: `
      WITH booked AS (
        SELECT coalesce(sum(CASE WHEN t.currency = 'EUR' THEN t.amount_cents
                 ELSE sign(t.amount_cents) * round(abs(t.amount_cents) * 10000.0 / (
                   SELECT f.rate_e4 FROM fx_rate f
                   WHERE f.tenant_id = t.tenant_id AND f.currency = t.currency
                     AND f.rate_date <= t.booking_date
                   ORDER BY f.rate_date DESC LIMIT 1)) END), 0) AS total
        FROM bank_transaction t
        WHERE EXISTS (SELECT 1 FROM journal_entry e
                      WHERE e.bank_transaction_id = t.id AND e.reverses_id IS NULL
                        AND NOT EXISTS (SELECT 1 FROM journal_entry r
                                        WHERE r.reverses_id = e.id))),
      ledger AS (
        SELECT coalesce(sum(l.debit_cents) - sum(l.credit_cents), 0) AS balance
        FROM journal_line l JOIN account a ON a.id = l.account_id
        WHERE a.number = '1800'),
      waiting AS (
        SELECT coalesce(string_agg(currency || ' ' || to_char(total / 100.0, ${AMOUNT}),
                                   ', ' ORDER BY currency), 'nothing') AS text
        FROM (SELECT t.currency, sum(t.amount_cents) AS total
              FROM bank_transaction t
              WHERE NOT EXISTS (SELECT 1 FROM journal_entry e
                      WHERE e.bank_transaction_id = t.id AND e.reverses_id IS NULL
                        AND NOT EXISTS (SELECT 1 FROM journal_entry r
                                        WHERE r.reverses_id = e.id))
              GROUP BY t.currency) per_currency)
      SELECT (CASE WHEN booked.total <> ledger.balance THEN 1 ELSE 0 END)::int AS violations,
             'booked ' || to_char(booked.total / 100.0, ${AMOUNT})
             || ', account 1800 ' || to_char(ledger.balance / 100.0, ${AMOUNT})
             || '; waiting: ' || waiting.text AS detail
      FROM booked, ledger, waiting`,
  },
  {
    // What a transaction pays, plus any excess, is all of the transaction.
    name: 'Every matched payment is booked in full',
    sql: `
      SELECT count(*) FILTER (WHERE abs(t.amount_cents) <> bank.total
                                 OR matched.total > abs(t.amount_cents))::int AS violations,
             count(*) || ' payments matched to '
             || coalesce(sum(matched.n), 0) || ' invoices' AS detail
      FROM bank_transaction t
      CROSS JOIN LATERAL (SELECT count(*) AS n, sum(m.amount_cents) AS total
                          FROM payment_match m
                          WHERE m.bank_transaction_id = t.id) matched
      CROSS JOIN LATERAL (SELECT sum(coalesce(l.original_cents,
                                              l.debit_cents + l.credit_cents)) AS total
                          FROM journal_entry e
                          JOIN journal_line l ON l.entry_id = e.id
                          JOIN account a ON a.id = l.account_id
                          WHERE e.bank_transaction_id = t.id
                            AND e.reverses_id IS NULL
                            AND NOT EXISTS (SELECT 1 FROM journal_entry r
                                            WHERE r.reverses_id = e.id)
                            AND a.number = '1800') bank
      WHERE matched.n > 0`,
  },
  {
    // In a foreign currency, the EUR value of an invoice and of its payment
    // differ; the difference must be booked, not left on the invoice.
    name: 'An invoice paid in full has nothing left open in the books',
    sql: `
      SELECT count(*) FILTER (WHERE ledger.balance <> 0)::int AS violations,
             count(*) || ' invoices paid in full' AS detail
      FROM invoice_current c
      JOIN invoice i ON i.id = c.invoice_id
      CROSS JOIN LATERAL (SELECT coalesce(sum(m.amount_cents), 0) AS cents
                          FROM payment_match m
                          WHERE m.invoice_id = i.id) paid
      CROSS JOIN LATERAL (SELECT coalesce(sum(l.debit_cents) - sum(l.credit_cents), 0) AS balance
                          FROM journal_line l JOIN account a ON a.id = l.account_id
                          WHERE l.invoice_id = i.id
                            AND a.number IN ('1200', '3300')) ledger
      WHERE c.gross_cents > 0 AND paid.cents = c.gross_cents`,
  },
  {
    // Every waiting item is one of three things: a question in front of
    // the finance lead, a payment whose invoice waits, or something the
    // export itself lacks (a rate, an account). Anything else is a fault.
    name: 'Everything that waits is accounted for',
    sql: `
      WITH waiting AS (
        SELECT h.tenant_id, CASE
                 WHEN h.reason = 'gross_off_by_one_cent' THEN 'one_cent_difference'
                 WHEN h.reason = 'no_account_mapping' AND c.description IS NOT NULL
                   THEN 'expense_account:' || c.description
                 WHEN h.reason = 'zero_rate_needs_foreign_country' AND p.country IS NULL
                   THEN 'partner_country:' || p.partner_no
               END AS subject_key,
               h.reason IN ('no_exchange_rate', 'account_not_in_chart',
                            'zero_rate_needs_foreign_country', 'no_account_mapping') AS export_lacks,
               false AS invoice_waits
        FROM posting_hold h
        JOIN invoice_current c ON c.id = h.invoice_version_id
        JOIN invoice i ON i.id = c.invoice_id
        JOIN partner p ON p.id = i.partner_id
        WHERE h.released_at IS NULL
        UNION ALL
        SELECT h.tenant_id, CASE
                 WHEN h.reason = 'foreign_currency_payment' THEN 'fx_difference_account'
                 WHEN h.reason IN (${ASSIGNABLE_REASONS.map((reason) => `'${reason}'`).join(', ')})
                   THEN 'payment:' || t.tx_id
               END,
               h.reason IN ('no_exchange_rate', 'account_not_in_chart'),
               h.reason = 'invoice_not_booked' AND EXISTS (
                 SELECT 1 FROM invoice i
                 JOIN invoice_current c ON c.invoice_id = i.id
                 JOIN posting_hold ih ON ih.invoice_version_id = c.id
                 WHERE i.tenant_id = h.tenant_id
                   AND i.invoice_no = h.detail->>'invoiceNo'
                   AND ih.released_at IS NULL)
        FROM posting_hold h
        JOIN bank_transaction t ON t.id = h.bank_transaction_id
        WHERE h.released_at IS NULL),
      sorted AS (
        SELECT w.*, w.subject_key IS NOT NULL AND EXISTS (
                 SELECT 1 FROM decision d
                 WHERE d.tenant_id = w.tenant_id
                   AND d.subject_key = w.subject_key) AS asked
        FROM waiting w)
      SELECT count(*) FILTER (WHERE NOT (asked OR invoice_waits
                                         OR (subject_key IS NULL AND export_lacks)))::int AS violations,
             count(*) || ' items wait: '
             || count(*) FILTER (WHERE asked) || ' for a decision, '
             || count(*) FILTER (WHERE NOT asked AND invoice_waits) || ' for their invoice, '
             || count(*) FILTER (WHERE NOT asked AND NOT invoice_waits AND export_lacks)
             || ' for what the export lacks; '
             || (SELECT count(*) FROM decision WHERE status = 'open') || ' decisions open, '
             || (SELECT count(*) FROM decision WHERE status = 'decided') || ' decided' AS detail
      FROM sorted`,
  },
  {
    name: 'Every line on receivables or payables names its partner',
    sql: `
      SELECT count(*) FILTER (WHERE l.partner_id IS NULL)::int AS violations,
             count(*) || ' open-item lines' AS detail
      FROM journal_line l JOIN account a ON a.id = l.account_id
      WHERE a.number IN ('1200', '3300')`,
  },
];

/**
 * Checks every invariant of the books and reports each one. Run with the
 * owner's connection: the checks look at the whole database, not at one
 * tenant.
 *
 * @returns One result per check; a failed one states how many cases break
 *   the invariant.
 */
export async function runChecks(sequelize: Sequelize): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const check of CHECKS) {
    const [row] = await sequelize.query<{ violations: number; detail: string }>(
      check.sql,
      { type: QueryTypes.SELECT },
    );
    results.push({
      name: check.name,
      ok: row.violations === 0,
      detail:
        row.violations === 0
          ? row.detail
          : `${row.violations} violations (${row.detail})`,
    });
  }
  return results;
}

/**
 * Describes the state of the database as one line of text: for every table
 * the number of its rows and a fingerprint of their content. This is what
 * must be identical before and after a second run, so a row changed in
 * place is seen as well as a row added.
 */
export async function snapshot(sequelize: Sequelize): Promise<string> {
  const tables = await sequelize.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> 'SequelizeMeta'
     ORDER BY tablename`,
    { type: QueryTypes.SELECT },
  );
  const parts: string[] = [];
  for (const { tablename } of tables) {
    // Ordered by the row's own fingerprint, so the order rows are read in
    // does not matter.
    const [row] = await sequelize.query<{ n: string; content: string }>(
      `SELECT count(*) AS n,
              coalesce(md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))), '-') AS content
       FROM ${tablename} t`,
      { type: QueryTypes.SELECT },
    );
    parts.push(`${tablename}=${row.n}:${row.content}`);
  }
  return parts.join(' ');
}

/**
 * Turns two snapshots, taken before and after loading everything a second
 * time, into the check that the second load changed nothing. When it did,
 * the detail names the tables and their row counts, never their content.
 */
export function compareSnapshots(before: string, after: string): CheckResult {
  const same = before === after;
  const counts = (text: string) =>
    new Map(
      text.split(' ').map((part) => {
        const [table, state] = part.split('=');
        return [table, { rows: state.split(':')[0], state }];
      }),
    );
  const was = counts(before);
  const changed = [...counts(after)]
    .filter(([table, now]) => was.get(table)?.state !== now.state)
    .map(
      ([table, now]) =>
        `${table} (${was.get(table)?.rows ?? '0'} rows before, ${now.rows} after)`,
    );
  return {
    name: 'Loading everything a second time changes nothing',
    ok: same,
    detail: same
      ? 'every table has the same rows with the same content'
      : `changed: ${changed.join(', ')}`,
  };
}
