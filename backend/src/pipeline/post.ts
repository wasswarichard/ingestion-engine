/**
 * Stage 4, post: books every valid invoice version that a posting rule can
 * decide, records a hold where a booking would need a guess, and reverses
 * the booking of a version that was replaced. Also run when the finance
 * lead answers a decision.
 */
import { randomUUID } from 'node:crypto';
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { cents, type RateE4 } from '../core/money.js';
import type { IsoDate } from '../core/parse/date.js';
import {
  planInvoicePosting,
  type PlannedLine,
  type PostingContext,
} from '../core/posting/invoice.js';
import { BUILT_IN_MAPPINGS } from '../core/posting/mappings.js';
import { rateLookup } from '../core/posting/rates.js';
import type {
  InvoiceDirection,
  InvoiceKind,
} from '../core/validate/invoice.js';
import {
  Account,
  FxRate,
  JournalEntry,
  JournalLine,
} from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import type { StageCounts } from './stage.js';
import { insertAll, releaseHoldsOf, type NewRow } from './writes.js';

/**
 * A valid invoice version without a booking that stands, as the query returns
 * it.
 */
interface VersionToPost {
  version_id: string;
  invoice_id: string;
  partner_id: string;
  direction: InvoiceDirection;
  kind: InvoiceKind;
  vat_rate: number;
  /** Net, VAT and gross are in cents of the invoice's own currency. */
  net_cents: string;
  vat_cents: string;
  gross_cents: string;
  currency: string;
  invoice_date: IsoDate;
  description: string | null;
  /**
   * The partner's country as exported or, where the export has none, as
   * decided. Null when neither is known.
   */
  partner_country: string | null;
  /** How often the version has been booked before (and reversed since). */
  bookings: number;
}

/**
 * A booking that is to be cancelled. It is about an invoice version or a
 * bank transaction: one of the two ids is null.
 */
export interface EntryToReverse {
  entry_id: string;
  entry_date: string;
  invoice_version_id: string | null;
  bank_transaction_id: string | null;
}

/**
 * Stores the built-in expense accounts by description. An existing mapping
 * (built in or decided) is never overwritten.
 */
async function seedBuiltInMappings(
  sequelize: Sequelize,
  tenantId: string,
  accountIdByNumber: Map<string, string>,
  transaction: Transaction,
): Promise<void> {
  for (const [description, accountNumber] of Object.entries(
    BUILT_IN_MAPPINGS,
  )) {
    const accountId = accountIdByNumber.get(accountNumber);
    if (accountId === undefined) {
      continue;
    }
    await sequelize.query(
      `INSERT INTO account_mapping (tenant_id, description, account_id, source)
       VALUES ($1, $2, $3, 'built_in')
       ON CONFLICT (tenant_id, description) DO NOTHING`,
      { bind: [tenantId, description, accountId], transaction },
    );
  }
}

/**
 * What the posting rules look up: expense mappings, exchange rates, the chart,
 * and whether the one-cent decision is made.
 */
async function loadContext(
  sequelize: Sequelize,
  accountIdByNumber: Map<string, string>,
  transaction: Transaction,
): Promise<PostingContext> {
  const mappings = await sequelize.query<{
    description: string;
    number: string;
  }>(
    `SELECT m.description, a.number
     FROM account_mapping m JOIN account a ON a.id = m.account_id`,
    { type: QueryTypes.SELECT, transaction },
  );
  const accountByDescription = new Map(
    mappings.map((mapping) => [mapping.description, mapping.number]),
  );
  const rates = await FxRate.findAll({ transaction });
  const rateFor = rateLookup(
    rates.map((rate) => ({
      rateDate: rate.rateDate as IsoDate,
      currency: rate.currency,
      rate: rate.rateE4 as RateE4,
    })),
  );
  const cent = await sequelize.query(
    `SELECT 1 FROM decision
     WHERE subject_key = 'one_cent_difference' AND status = 'decided'`,
    { type: QueryTypes.SELECT, transaction },
  );
  return {
    expenseAccountFor: (description) => accountByDescription.get(description),
    rateFor,
    accountExists: (account) => accountIdByNumber.has(account),
    centTreatment: cent.length === 0 ? null : 'add_to_net',
  };
}

/**
 * Cancels a booking with a reversal entry: the same lines with the sides
 * exchanged, on the same date, so the two cancel exactly (see D53). The
 * original entry is not changed.
 *
 * @throws When the entry already has a reversal: the reversal's key is
 *   unique per entry.
 */
export async function reverseEntry(
  tenantId: string,
  entry: EntryToReverse,
  transaction: Transaction,
): Promise<void> {
  const reversal = await JournalEntry.create(
    {
      tenantId,
      entryDate: entry.entry_date,
      ruleId: 'REVERSAL',
      invoiceVersionId: entry.invoice_version_id,
      bankTransactionId: entry.bank_transaction_id,
      reversesId: entry.entry_id,
      idempotencyKey: `reversal:${entry.entry_id}`,
    },
    { transaction },
  );
  const lines = await JournalLine.findAll({
    where: { entryId: entry.entry_id },
    order: [['lineNo', 'ASC']],
    transaction,
  });
  await JournalLine.bulkCreate(
    lines.map((line) => ({
      tenantId,
      entryId: reversal.id,
      lineNo: line.lineNo,
      accountId: line.accountId,
      debitCents: line.creditCents,
      creditCents: line.debitCents,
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

/** The journal entries and lines of a stage, collected to be written together. */
interface Bookings {
  entries: NewRow<JournalEntry>[];
  lines: NewRow<JournalLine>[];
}

/**
 * Adds the journal entry for one invoice version, from the lines its
 * posting rule planned, to what the stage will write.
 */
function bookEntry(
  bookings: Bookings,
  tenantId: string,
  version: VersionToPost,
  ruleId: string,
  lines: PlannedLine[],
  accountIdByNumber: Map<string, string>,
): void {
  // Made here, so that the lines can name their entry before it is written.
  const entryId = randomUUID();
  bookings.entries.push({
    id: entryId,
    tenantId,
    entryDate: version.invoice_date,
    ruleId,
    invoiceVersionId: version.version_id,
    bankTransactionId: null,
    reversesId: null,
    // Numbered: a version is booked again after a decision was changed.
    idempotencyKey: `invoice-version:${version.version_id}#${version.bookings + 1}`,
  });
  bookings.lines.push(
    ...lines.map((line, index) => ({
      tenantId,
      entryId,
      lineNo: index + 1,
      accountId: accountIdByNumber.get(line.account) as string,
      debitCents: line.side === 'debit' ? String(line.cents) : '0',
      creditCents: line.side === 'credit' ? String(line.cents) : '0',
      originalCurrency: line.original?.currency ?? null,
      originalCents:
        line.original === null ? null : String(line.original.cents),
      fxRateE4: line.original?.rate.rate ?? null,
      fxRateDate: line.original?.rate.rateDate ?? null,
      partnerId: line.openItem ? version.partner_id : null,
      invoiceId: line.openItem ? version.invoice_id : null,
    })),
  );
}

/**
 * Releases the open holds of a version. With `except`, the hold with that
 * reason stays open.
 */
function releaseHolds(
  sequelize: Sequelize,
  versionId: string,
  except: string | null,
  transaction: Transaction,
): Promise<unknown> {
  return sequelize.query(
    `UPDATE posting_hold SET released_at = now()
     WHERE invoice_version_id = $1 AND released_at IS NULL
       AND ($2::text IS NULL OR reason <> $2)`,
    { bind: [versionId, except], transaction },
  );
}

/**
 * Books the invoices that can be booked, in one transaction of its own.
 * Safe to run again: only versions without a booking that stands are looked
 * at, and an entry's key is unique.
 *
 * @returns See `postInvoicesIn`.
 */
export function postInvoices(
  sequelize: Sequelize,
  tenantId: string,
): Promise<StageCounts> {
  return withTenant(sequelize, tenantId, (transaction) =>
    postInvoicesIn(sequelize, tenantId, transaction),
  );
}

/**
 * Books the invoices that can be booked, within a transaction the caller
 * already holds (a decision being applied). First the booking of every
 * replaced version is reversed; then each valid version without a booking is
 * booked by its rule, or held with the reason.
 *
 * @returns `posted`: invoices booked; `reversed`: bookings of replaced
 *   versions cancelled; `held`: invoices that wait, also counted per reason
 *   as `held_<reason>`; `nothing`: invoices with a gross amount of zero,
 *   which need no booking.
 */
export async function postInvoicesIn(
  sequelize: Sequelize,
  tenantId: string,
  transaction: Transaction,
): Promise<StageCounts> {
  const counts: StageCounts = { posted: 0, reversed: 0, held: 0, nothing: 0 };

  const accounts = await Account.findAll({ transaction });
  const accountIdByNumber = new Map(
    accounts.map((account) => [account.number, account.id]),
  );
  await seedBuiltInMappings(
    sequelize,
    tenantId,
    accountIdByNumber,
    transaction,
  );
  const context = await loadContext(sequelize, accountIdByNumber, transaction);

  const replaced = await sequelize.query<EntryToReverse>(
    `SELECT e.id AS entry_id, e.entry_date, e.invoice_version_id,
              e.bank_transaction_id
       FROM journal_entry e
       WHERE e.reverses_id IS NULL
         AND EXISTS (SELECT 1 FROM invoice_version newer
                     WHERE newer.supersedes_id = e.invoice_version_id)
         AND NOT EXISTS (SELECT 1 FROM journal_entry r
                         WHERE r.reverses_id = e.id)
       ORDER BY e.created_at, e.id`,
    { type: QueryTypes.SELECT, transaction },
  );
  for (const entry of replaced) {
    await reverseEntry(tenantId, entry, transaction);
    counts.reversed += 1;
  }
  // A replaced version no longer waits for anything.
  await sequelize.query(
    `UPDATE posting_hold SET released_at = now()
       WHERE released_at IS NULL
         AND EXISTS (SELECT 1 FROM invoice_version newer
                     WHERE newer.supersedes_id = posting_hold.invoice_version_id)`,
    { transaction },
  );

  const versions = await sequelize.query<VersionToPost>(
    `SELECT c.id AS version_id, c.invoice_id, i.partner_id, i.direction,
              c.kind, c.vat_rate, c.net_cents, c.vat_cents, c.gross_cents,
              c.currency, c.invoice_date, c.description,
              coalesce(p.country,
                (SELECT d.choice->>'country' FROM decision d
                 WHERE d.subject_key = 'partner_country:' || p.partner_no
                   AND d.status = 'decided')) AS partner_country,
              (SELECT count(*) FROM journal_entry b
               WHERE b.invoice_version_id = c.id
                 AND b.reverses_id IS NULL)::int AS bookings
       FROM invoice_current c
       JOIN invoice i ON i.id = c.invoice_id
       JOIN partner p ON p.id = i.partner_id
       WHERE NOT EXISTS (
         SELECT 1 FROM journal_entry e
         WHERE e.invoice_version_id = c.id AND e.reverses_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM journal_entry r
                           WHERE r.reverses_id = e.id))
       ORDER BY i.invoice_no`,
    { type: QueryTypes.SELECT, transaction },
  );
  const bookings: Bookings = { entries: [], lines: [] };
  const posted: string[] = [];
  for (const version of versions) {
    const plan = planInvoicePosting(
      {
        direction: version.direction,
        kind: version.kind,
        vatRate: version.vat_rate,
        net: cents(Number(version.net_cents)),
        vat: cents(Number(version.vat_cents)),
        gross: cents(Number(version.gross_cents)),
        currency: version.currency,
        invoiceDate: version.invoice_date,
        description: version.description,
        partnerCountry: version.partner_country,
      },
      context,
    );

    if (plan.kind === 'nothing') {
      counts.nothing += 1;
      continue;
    }
    if (plan.kind === 'hold') {
      await releaseHolds(
        sequelize,
        version.version_id,
        plan.reason,
        transaction,
      );
      // Reopened if it had been released.
      await sequelize.query(
        `INSERT INTO posting_hold
             (tenant_id, invoice_version_id, reason, detail)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (invoice_version_id, reason)
           DO UPDATE SET released_at = NULL`,
        {
          bind: [
            tenantId,
            version.version_id,
            plan.reason,
            JSON.stringify(plan.detail),
          ],
          transaction,
        },
      );
      counts.held += 1;
      const key = `held_${plan.reason}`;
      counts[key] = (counts[key] ?? 0) + 1;
      continue;
    }
    bookEntry(
      bookings,
      tenantId,
      version,
      plan.ruleId,
      plan.lines,
      accountIdByNumber,
    );
    posted.push(version.version_id);
    counts.posted += 1;
  }
  // Planned one by one above; written here with a few statements.
  await insertAll(JournalEntry, bookings.entries, transaction);
  await insertAll(JournalLine, bookings.lines, transaction);
  await releaseHoldsOf(sequelize, 'invoice_version_id', posted, transaction);
  return counts;
}
