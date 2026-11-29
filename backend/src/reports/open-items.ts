/**
 * The open items: who owes the company, and whom the company owes. A
 * report; it reads the journal and writes nothing.
 *
 * An open item is not stored anywhere. It is the balance of the journal
 * lines on receivables (1200) or payables (3300) that name one invoice, or,
 * without an invoice, one partner. So the open items always add up to the
 * two accounts.
 */
import { QueryTypes, type Sequelize } from 'sequelize';
import {
  AGEING_BUCKETS,
  ageingBucket,
  type AgeingBucket,
} from '../core/ageing.js';
import type { IsoDate } from '../core/parse/date.js';
import { withTenant } from '../db/tenant.js';

/** One open amount: of an invoice, or of a partner without an invoice. */
export interface OpenItem {
  /** receivable: they owe us. payable: we owe them. */
  side: 'receivable' | 'payable';
  /** The partner the item belongs to; for a merged partner, the one kept. */
  partnerNo: string;
  partnerName: string;
  /** Null for an amount on the partner's account that names no invoice. */
  invoiceNo: string | null;
  dueDate: IsoDate | null;
  /** Days from the due date to the report's day; null without a due date. */
  daysOverdue: number | null;
  bucket: AgeingBucket;
  /**
   * EUR cents still open. Negative when the partner is in credit: paid
   * more than was owed, or paid without an invoice.
   */
  openCents: number;
}

/** The open amounts of one side, in total and by age. */
export interface OpenSide {
  /** EUR cents; equal to the balance of the side's account. */
  totalCents: number;
  /** EUR cents per age group. */
  byBucket: Record<AgeingBucket, number>;
  /** How many partners have something open. */
  partners: number;
  /** How many open items the side has, whatever `items` holds of them. */
  count: number;
  items: OpenItem[];
}

/** Everything that is open on one day. */
export interface OpenItems {
  /** The day the ages are counted to. */
  asOf: IsoDate;
  receivables: OpenSide;
  payables: OpenSide;
}

function sideOf(items: OpenItem[]): OpenSide {
  const byBucket = Object.fromEntries(
    AGEING_BUCKETS.map((bucket) => [bucket, 0]),
  ) as Record<AgeingBucket, number>;
  for (const item of items) {
    byBucket[item.bucket] += item.openCents;
  }
  return {
    totalCents: items.reduce((sum, item) => sum + item.openCents, 0),
    byBucket,
    partners: new Set(items.map((item) => item.partnerNo)).size,
    count: items.length,
    items,
  };
}

/**
 * Lists every open amount of the tenant, oldest first within a partner.
 *
 * @param asOf The day ages are counted to. Without it, the day of the last
 *   bank transaction: the last day the books know anything about.
 */
export function openItems(
  sequelize: Sequelize,
  tenantId: string,
  asOf?: IsoDate,
): Promise<OpenItems> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const [day] = await sequelize.query<{ day: IsoDate }>(
      `SELECT coalesce($1::date,
                (SELECT max(booking_date) FROM bank_transaction),
                (SELECT max(invoice_date) FROM invoice_version),
                current_date)::text AS day`,
      { bind: [asOf ?? null], type: QueryTypes.SELECT, transaction },
    );
    // A partner merged into another is shown as the one that is kept.
    const rows = await sequelize.query<{
      account: string;
      partner_no: string;
      partner_name: string;
      invoice_no: string | null;
      due_date: IsoDate | null;
      days_overdue: number | null;
      balance_cents: string;
    }>(
      `SELECT a.number AS account, keep.partner_no, keep.name AS partner_name,
              i.invoice_no, c.due_date::text AS due_date,
              ($1::date - c.due_date)::int AS days_overdue,
              sum(l.debit_cents) - sum(l.credit_cents) AS balance_cents
       FROM journal_line l
       JOIN account a ON a.id = l.account_id AND a.number IN ('1200', '3300')
       JOIN partner p ON p.id = l.partner_id
       JOIN partner keep ON keep.id = coalesce(p.merged_into_id, p.id)
       LEFT JOIN invoice i ON i.id = l.invoice_id
       LEFT JOIN invoice_current c ON c.invoice_id = i.id
       GROUP BY a.number, keep.partner_no, keep.name, i.invoice_no, c.due_date
       HAVING sum(l.debit_cents) - sum(l.credit_cents) <> 0
       ORDER BY keep.partner_no, c.due_date NULLS LAST, i.invoice_no`,
      { bind: [day.day], type: QueryTypes.SELECT, transaction },
    );
    const items = rows.map((row): OpenItem => {
      const receivable = row.account === '1200';
      return {
        side: receivable ? 'receivable' : 'payable',
        partnerNo: row.partner_no,
        partnerName: row.partner_name,
        invoiceNo: row.invoice_no,
        dueDate: row.due_date,
        daysOverdue: row.days_overdue,
        bucket: ageingBucket(row.days_overdue),
        // Payables stand on the credit side: turned, so "open" is positive.
        openCents: Number(row.balance_cents) * (receivable ? 1 : -1),
      };
    });
    return {
      asOf: day.day,
      receivables: sideOf(items.filter((item) => item.side === 'receivable')),
      payables: sideOf(items.filter((item) => item.side === 'payable')),
    };
  });
}

/** Which part of the open items a caller wants to read. */
export interface OpenItemsPage {
  side: OpenItem['side'];
  limit: number;
  offset: number;
}

/**
 * Cuts one page out of the open items of one side. The totals, the ages
 * and the counts stay those of everything; only `items` is cut, and the
 * other side's `items` are left out.
 */
export function pageOf(report: OpenItems, page: OpenItemsPage): OpenItems {
  const cut = (side: OpenSide, wanted: boolean): OpenSide => ({
    ...side,
    items: wanted
      ? side.items.slice(page.offset, page.offset + page.limit)
      : [],
  });
  return {
    asOf: report.asOf,
    receivables: cut(report.receivables, page.side === 'receivable'),
    payables: cut(report.payables, page.side === 'payable'),
  };
}
