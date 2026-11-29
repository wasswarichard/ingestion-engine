/**
 * Where a number came from: from a booking back to the line of the file it
 * was read from. A report for the tax advisor; it reads and writes nothing.
 */
import { QueryTypes, type Sequelize } from 'sequelize';
import type { IsoDate } from '../core/parse/date.js';
import { withTenant } from '../db/tenant.js';

/** A place in the export: one line of one file. */
export interface Source {
  file: string;
  line: number;
}

/** One line of a booking. */
export interface TracedLine {
  account: string;
  side: 'debit' | 'credit';
  /** EUR cents. */
  cents: number;
}

/** One booking in the journal. */
export interface TracedEntry {
  entryDate: IsoDate;
  /** The posting rule that made it. */
  rule: string;
  /** False when a later entry has reversed it, or when it is a reversal. */
  stands: boolean;
  lines: TracedLine[];
}

/** One invoice from the export to the books and to the bank. */
export interface InvoiceTrace {
  invoiceNo: string;
  partnerNo: string;
  /** Every version of the invoice, oldest first; the last is current. */
  versions: {
    versionNo: number;
    /** The status the export gave the row: open or corrected. */
    sourceStatus: string;
    currency: string;
    /** Cents of the invoice's own currency. */
    grossCents: number;
    source: Source;
    entries: TracedEntry[];
  }[];
  /** The bank transactions matched to it. */
  payments: {
    txId: string;
    bookingDate: IsoDate;
    /** The share that pays this invoice, in the invoice's currency. */
    cents: number;
    /** The matching rule. */
    rule: string;
    source: Source;
  }[];
  /** Why the current version is not booked, when it is not. */
  waitingFor: string[];
}

/** One line on an account with what caused it. */
export interface AccountLine {
  entryDate: IsoDate;
  rule: string;
  debitCents: number;
  creditCents: number;
  /** The invoice number or the bank transaction's id. */
  subject: string;
  subjectKind: 'invoice' | 'bank_transaction';
  source: Source;
}

/** The lines of one account, a page at a time. */
export interface AccountTrace {
  account: string;
  /** All lines on the account, not only those of this page. */
  total: number;
  lines: AccountLine[];
}

/**
 * Follows one invoice from its rows in the export through every booking
 * to the payments matched to it.
 *
 * @returns Null when the tenant has no invoice of that number.
 */
export function traceInvoice(
  sequelize: Sequelize,
  tenantId: string,
  invoiceNo: string,
): Promise<InvoiceTrace | null> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const select = <Row extends object>(sql: string) =>
      sequelize.query<Row>(sql, {
        bind: [invoiceNo],
        type: QueryTypes.SELECT,
        transaction,
      });

    const versions = await select<{
      version_id: string;
      partner_no: string;
      version_no: number;
      source_status: string;
      currency: string;
      gross_cents: string;
      file: string;
      line: number;
    }>(
      `SELECT v.id AS version_id, p.partner_no, v.version_no, v.source_status,
              v.currency, v.gross_cents, f.name AS file, x.line_no AS line
       FROM invoice i
       JOIN partner p ON p.id = i.partner_id
       JOIN invoice_version v ON v.invoice_id = i.id
       JOIN raw_record x ON x.id = v.raw_record_id
       JOIN source_file f ON f.id = x.source_file_id
       WHERE i.invoice_no = $1
       ORDER BY v.version_no`,
    );
    if (versions.length === 0) {
      return null;
    }
    const lines = await select<{
      version_id: string;
      entry_id: string;
      entry_date: IsoDate;
      rule: string;
      stands: boolean;
      account: string;
      debit_cents: string;
      credit_cents: string;
    }>(
      `SELECT e.invoice_version_id AS version_id, e.id AS entry_id,
              e.entry_date::text AS entry_date, e.rule_id AS rule,
              e.reverses_id IS NULL AND NOT EXISTS (
                SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id) AS stands,
              a.number AS account, l.debit_cents, l.credit_cents
       FROM invoice i
       JOIN invoice_version v ON v.invoice_id = i.id
       JOIN journal_entry e ON e.invoice_version_id = v.id
       JOIN journal_line l ON l.entry_id = e.id
       JOIN account a ON a.id = l.account_id
       WHERE i.invoice_no = $1
       ORDER BY e.created_at, e.id, l.line_no`,
    );
    const payments = await select<{
      tx_id: string;
      booking_date: IsoDate;
      cents: string;
      rule: string;
      file: string;
      line: number;
    }>(
      `SELECT t.tx_id, t.booking_date::text AS booking_date,
              m.amount_cents AS cents, m.rule_id AS rule,
              f.name AS file, x.line_no AS line
       FROM invoice i
       JOIN payment_match m ON m.invoice_id = i.id
       JOIN bank_transaction t ON t.id = m.bank_transaction_id
       JOIN raw_record x ON x.id = t.raw_record_id
       JOIN source_file f ON f.id = x.source_file_id
       WHERE i.invoice_no = $1
       ORDER BY t.booking_date, t.tx_id`,
    );
    const holds = await select<{ reason: string }>(
      `SELECT h.reason FROM invoice i
       JOIN invoice_current c ON c.invoice_id = i.id
       JOIN posting_hold h ON h.invoice_version_id = c.id
       WHERE i.invoice_no = $1 AND h.released_at IS NULL
       ORDER BY h.reason`,
    );

    const entriesOf = (versionId: string): TracedEntry[] => {
      const entries = new Map<string, TracedEntry>();
      for (const line of lines.filter((row) => row.version_id === versionId)) {
        const entry = entries.get(line.entry_id) ?? {
          entryDate: line.entry_date,
          rule: line.rule,
          stands: line.stands,
          lines: [],
        };
        const debit = Number(line.debit_cents);
        entry.lines.push({
          account: line.account,
          side: debit > 0 ? 'debit' : 'credit',
          cents: debit > 0 ? debit : Number(line.credit_cents),
        });
        entries.set(line.entry_id, entry);
      }
      return [...entries.values()];
    };

    return {
      invoiceNo,
      partnerNo: versions[0].partner_no,
      versions: versions.map((version) => ({
        versionNo: version.version_no,
        sourceStatus: version.source_status,
        currency: version.currency,
        grossCents: Number(version.gross_cents),
        source: { file: version.file, line: version.line },
        entries: entriesOf(version.version_id),
      })),
      payments: payments.map((payment) => ({
        txId: payment.tx_id,
        bookingDate: payment.booking_date,
        cents: Number(payment.cents),
        rule: payment.rule,
        source: { file: payment.file, line: payment.line },
      })),
      waitingFor: holds.map((hold) => hold.reason),
    };
  });
}

/** Lines of an account per page, when the caller names no number. */
export const DEFAULT_PAGE = 50;
/** The most lines one page can hold. */
export const MAX_PAGE = 500;

/**
 * Lists the lines booked on one account, each with the invoice or bank
 * transaction that caused it and the line of the file that came from.
 *
 * @param page Which lines: `limit` of them (1 to 500, else 50) after
 *   skipping `offset`, by date and then by invoice or transaction.
 * @returns Null when the tenant's chart has no such account.
 */
export function traceAccount(
  sequelize: Sequelize,
  tenantId: string,
  account: string,
  page: { limit?: number; offset?: number } = {},
): Promise<AccountTrace | null> {
  const limit =
    Number.isInteger(page.limit) &&
    (page.limit as number) >= 1 &&
    (page.limit as number) <= MAX_PAGE
      ? (page.limit as number)
      : DEFAULT_PAGE;
  const offset =
    Number.isInteger(page.offset) && (page.offset as number) > 0
      ? (page.offset as number)
      : 0;
  return withTenant(sequelize, tenantId, async (transaction) => {
    const [found] = await sequelize.query<{ total: number }>(
      `SELECT count(l.id)::int AS total
       FROM account a LEFT JOIN journal_line l ON l.account_id = a.id
       WHERE a.number = $1 GROUP BY a.id`,
      { bind: [account], type: QueryTypes.SELECT, transaction },
    );
    if (found === undefined) {
      return null;
    }
    const rows = await sequelize.query<{
      entry_date: IsoDate;
      rule: string;
      debit_cents: string;
      credit_cents: string;
      invoice_no: string | null;
      tx_id: string | null;
      file: string;
      line: number;
    }>(
      `SELECT e.entry_date::text AS entry_date, e.rule_id AS rule,
              l.debit_cents, l.credit_cents, i.invoice_no, t.tx_id,
              f.name AS file, x.line_no AS line
       FROM journal_line l
       JOIN account a ON a.id = l.account_id
       JOIN journal_entry e ON e.id = l.entry_id
       LEFT JOIN invoice_version v ON v.id = e.invoice_version_id
       LEFT JOIN invoice i ON i.id = v.invoice_id
       LEFT JOIN bank_transaction t ON t.id = e.bank_transaction_id
       JOIN raw_record x ON x.id = coalesce(v.raw_record_id, t.raw_record_id)
       JOIN source_file f ON f.id = x.source_file_id
       WHERE a.number = $1
       ORDER BY e.entry_date, coalesce(i.invoice_no, t.tx_id), e.created_at,
                e.id, l.line_no
       LIMIT $2 OFFSET $3`,
      { bind: [account, limit, offset], type: QueryTypes.SELECT, transaction },
    );
    return {
      account,
      total: found.total,
      lines: rows.map((row) => ({
        entryDate: row.entry_date,
        rule: row.rule,
        debitCents: Number(row.debit_cents),
        creditCents: Number(row.credit_cents),
        subject: (row.invoice_no ?? row.tx_id) as string,
        subjectKind: row.invoice_no === null ? 'bank_transaction' : 'invoice',
        source: { file: row.file, line: row.line },
      })),
    };
  });
}
