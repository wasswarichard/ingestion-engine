/**
 * How good the result is: what was loaded, what was not, what was booked
 * and what waits, as counts. A report; it reads and writes nothing.
 */
import { QueryTypes, type Sequelize } from 'sequelize';
import { withTenant } from '../db/tenant.js';

/** One file of the export and what became of its rows. */
export interface FileQuality {
  batch: string;
  name: string;
  /** The file's fingerprint: the same bytes always give the same one. */
  sha256: string;
  rows: number;
  loaded: number;
  /** Rows that repeat one already loaded. */
  duplicates: number;
  rejected: number;
}

/** A count under a name: a reason, a rule, a kind. */
export interface Tally {
  name: string;
  count: number;
}

/** An amount of the statement in one currency. */
export interface CurrencyTotal {
  currency: string;
  /** Cents of that currency, signed as on the statement. */
  cents: number;
  transactions: number;
}

/** The counts that say how complete and how certain the books are. */
export interface Quality {
  files: FileQuality[];
  /** Findings about rows, by severity and code. */
  findings: { severity: string; code: string; count: number }[];
  invoices: {
    /** Distinct invoice numbers. */
    invoices: number;
    versions: number;
    /** Versions that replace an earlier one. */
    corrections: number;
    booked: number;
    /** Current versions that wait, by reason. */
    waiting: Tally[];
    /** Bookings that stand, by posting rule. */
    byRule: Tally[];
  };
  bank: {
    transactions: number;
    booked: number;
    /** Transactions that wait, by reason. */
    waiting: Tally[];
    /** Bookings that stand, by posting rule. */
    byRule: Tally[];
    /** Payments matched to invoices, by matching rule. */
    matchedBy: Tally[];
    bookedTotals: CurrencyTotal[];
    waitingTotals: CurrencyTotal[];
  };
  /** Questions for the finance lead, by kind. */
  decisions: { kind: string; open: number; decided: number }[];
  /** Journal lines, and how many lead back to a line of a file. */
  lineage: { lines: number; traced: number };
}

const LIVE = `e.reverses_id IS NULL AND NOT EXISTS (
  SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id)`;

/** Counts what was loaded, booked and left waiting for the tenant. */
export function quality(
  sequelize: Sequelize,
  tenantId: string,
): Promise<Quality> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const select = <Row extends object>(sql: string) =>
      sequelize.query<Row>(sql, { type: QueryTypes.SELECT, transaction });
    const tally = (sql: string) => select<Tally>(sql);

    const files = await select<FileQuality>(
      `SELECT r.batch, f.name, f.sha256, f.row_count AS rows,
              count(*) FILTER (WHERE x.outcome = 'loaded')::int AS loaded,
              count(*) FILTER (WHERE x.outcome = 'duplicate')::int AS duplicates,
              count(*) FILTER (WHERE x.outcome = 'rejected')::int AS rejected
       FROM source_file f
       JOIN import_run r ON r.id = f.run_id
       LEFT JOIN raw_record x ON x.source_file_id = f.id
       GROUP BY r.batch, f.id, f.name, f.sha256, f.row_count, f.landed_at
       ORDER BY f.landed_at, f.name`,
    );
    const findings = await select<Quality['findings'][number]>(
      `SELECT severity, code, count(*)::int AS count
       FROM issue GROUP BY severity, code ORDER BY severity, code`,
    );
    const [invoices] = await select<{
      invoices: number;
      versions: number;
      corrections: number;
      booked: number;
    }>(
      `SELECT (SELECT count(*) FROM invoice)::int AS invoices,
              (SELECT count(*) FROM invoice_version)::int AS versions,
              (SELECT count(*) FROM invoice_version
               WHERE supersedes_id IS NOT NULL)::int AS corrections,
              (SELECT count(*) FROM invoice_current c WHERE EXISTS (
                 SELECT 1 FROM journal_entry e
                 WHERE e.invoice_version_id = c.id AND ${LIVE}))::int AS booked`,
    );
    const [bank] = await select<{ transactions: number; booked: number }>(
      `SELECT count(*)::int AS transactions,
              count(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM journal_entry e
                WHERE e.bank_transaction_id = t.id AND ${LIVE}))::int AS booked
       FROM bank_transaction t`,
    );
    const totals = (booked: boolean) =>
      select<{ currency: string; cents: string; transactions: number }>(
        `SELECT t.currency, sum(t.amount_cents) AS cents,
                count(*)::int AS transactions
         FROM bank_transaction t
         WHERE ${booked ? '' : 'NOT'} EXISTS (
           SELECT 1 FROM journal_entry e
           WHERE e.bank_transaction_id = t.id AND ${LIVE})
         GROUP BY t.currency ORDER BY t.currency`,
      ).then((rows) =>
        rows.map((row) => ({ ...row, cents: Number(row.cents) })),
      );
    const [lineage] = await select<{ lines: number; traced: number }>(
      `SELECT count(*)::int AS lines,
              count(f.id)::int AS traced
       FROM journal_line l
       JOIN journal_entry e ON e.id = l.entry_id
       LEFT JOIN invoice_version v ON v.id = e.invoice_version_id
       LEFT JOIN bank_transaction t ON t.id = e.bank_transaction_id
       LEFT JOIN raw_record x ON x.id = coalesce(v.raw_record_id, t.raw_record_id)
       LEFT JOIN source_file f ON f.id = x.source_file_id`,
    );

    return {
      files,
      findings,
      invoices: {
        ...invoices,
        waiting: await tally(
          `SELECT h.reason AS name, count(*)::int AS count
           FROM posting_hold h
           WHERE h.released_at IS NULL AND h.invoice_version_id IS NOT NULL
           GROUP BY h.reason ORDER BY h.reason`,
        ),
        byRule: await tally(
          `SELECT e.rule_id AS name, count(*)::int AS count
           FROM journal_entry e
           WHERE e.invoice_version_id IS NOT NULL AND ${LIVE}
           GROUP BY e.rule_id ORDER BY e.rule_id`,
        ),
      },
      bank: {
        ...bank,
        waiting: await tally(
          `SELECT h.reason AS name, count(*)::int AS count
           FROM posting_hold h
           WHERE h.released_at IS NULL AND h.bank_transaction_id IS NOT NULL
           GROUP BY h.reason ORDER BY h.reason`,
        ),
        byRule: await tally(
          `SELECT e.rule_id AS name, count(*)::int AS count
           FROM journal_entry e
           WHERE e.bank_transaction_id IS NOT NULL AND ${LIVE}
           GROUP BY e.rule_id ORDER BY e.rule_id`,
        ),
        matchedBy: await tally(
          `SELECT m.rule_id AS name, count(DISTINCT m.bank_transaction_id)::int AS count
           FROM payment_match m GROUP BY m.rule_id ORDER BY m.rule_id`,
        ),
        bookedTotals: await totals(true),
        waitingTotals: await totals(false),
      },
      decisions: await select<Quality['decisions'][number]>(
        `SELECT kind,
                count(*) FILTER (WHERE status = 'open')::int AS open,
                count(*) FILTER (WHERE status = 'decided')::int AS decided
         FROM decision GROUP BY kind ORDER BY kind`,
      ),
      lineage,
    };
  });
}
