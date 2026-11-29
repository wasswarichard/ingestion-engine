import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import {
  planPayment,
  type InvoiceToPay,
  type PaymentPlan,
} from '../core/matching/payment.js';
import { cents, type Cents, type RateE4 } from '../core/money.js';
import type { IsoDate } from '../core/parse/date.js';
import {
  planPaymentPosting,
  type ForeignPayment,
  type PaymentLine,
} from '../core/posting/payment.js';
import { rateLookup } from '../core/posting/rates.js';
import {
  validateBankTransaction,
  type BankTransactionRecord,
} from '../core/validate/bank-transaction.js';
import { finding } from '../core/validate/issue.js';
import type { InvoiceDirection } from '../core/validate/invoice.js';
import type { PartnerType } from '../core/validate/partner.js';
import {
  Account,
  BankTransaction,
  FxRate,
  JournalEntry,
  JournalLine,
  PaymentMatch,
} from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import { storeFindings } from './findings.js';
import { contentOf, loadKind, type Loader } from './master-data.js';
import type { StageCounts } from './stage.js';

// Stage 5: load the bank statement, match each transaction, book it, or
// record a hold with the reason. Idempotent: a transaction is booked under a
// unique key and only unbooked transactions are looked at.

const bankLoader: Loader<BankTransactionRecord> = {
  kind: 'bank_transactions',
  validate: validateBankTransaction,
  keyOf: (record) => record.txId,
  async existing(transaction) {
    const rows = await BankTransaction.findAll({ transaction });
    return new Map(
      rows.map((row) => [
        row.txId,
        {
          rawRecordId: row.rawRecordId,
          content: contentOf({
            txId: row.txId,
            bookingDate: row.bookingDate,
            valueDate: row.valueDate,
            amount: Number(row.amountCents),
            currency: row.currency,
            counterpartyName: row.counterpartyName,
            counterpartyIban: row.counterpartyIban,
            reference: row.reference,
          }),
        },
      ]),
    );
  },
  insert: (record, tenantId, rawRecordId, transaction) =>
    BankTransaction.create(
      {
        tenantId,
        rawRecordId,
        txId: record.txId,
        bookingDate: record.bookingDate,
        valueDate: record.valueDate,
        amountCents: String(record.amount),
        currency: record.currency,
        counterpartyName: record.counterpartyName,
        counterpartyIban: record.counterpartyIban,
        reference: record.reference,
      },
      { transaction },
    ),
};

interface KnownInvoice extends InvoiceToPay {
  invoiceId: string;
  partnerId: string;
  // What the books still hold for it on receivables or payables, in EUR.
  openEur: Cents;
}

interface InvoiceRow {
  invoice_no: string;
  invoice_id: string;
  partner_id: string;
  direction: InvoiceDirection;
  currency: string;
  gross_cents: string;
  matched_cents: string;
  open_eur_cents: string;
  booked: boolean;
}

interface TransactionRow {
  id: string;
  raw_record_id: string;
  booking_date: IsoDate;
  // How often it has been booked before (and reversed since).
  bookings: number;
  // The partner a decision assigned it to, when it names no invoice.
  decided_partner_id: string | null;
  decided_partner_type: PartnerType | null;
  amount_cents: string;
  currency: string;
  reference: string | null;
  counterparty_iban: string | null;
}

// Open: the valid amount less what earlier payments were matched to it.
async function loadInvoices(
  sequelize: Sequelize,
  transaction: Transaction,
): Promise<Map<string, KnownInvoice>> {
  const rows = await sequelize.query<InvoiceRow>(
    `SELECT i.invoice_no, i.id AS invoice_id, i.partner_id, i.direction,
            c.currency, c.gross_cents,
            coalesce((SELECT sum(m.amount_cents) FROM payment_match m
                      WHERE m.invoice_id = i.id), 0) AS matched_cents,
            coalesce((SELECT abs(sum(l.debit_cents) - sum(l.credit_cents))
                      FROM journal_line l JOIN account a ON a.id = l.account_id
                      WHERE l.invoice_id = i.id
                        AND a.number IN ('1200', '3300')), 0) AS open_eur_cents,
            EXISTS (SELECT 1 FROM journal_entry e
                    WHERE e.invoice_version_id = c.id
                      AND e.reverses_id IS NULL
                      AND NOT EXISTS (SELECT 1 FROM journal_entry r
                                      WHERE r.reverses_id = e.id)) AS booked
     FROM invoice_current c JOIN invoice i ON i.id = c.invoice_id`,
    { type: QueryTypes.SELECT, transaction },
  );
  return new Map(
    rows.map((row) => [
      row.invoice_no,
      {
        invoiceId: row.invoice_id,
        partnerId: row.partner_id,
        direction: row.direction,
        currency: row.currency,
        open: cents(Number(row.gross_cents) - Number(row.matched_cents)),
        openEur: cents(Number(row.open_eur_cents)),
        booked: row.booked,
      },
    ]),
  );
}

async function bookTransaction(
  tenantId: string,
  row: TransactionRow,
  ruleId: string,
  lines: PaymentLine[],
  // Null for a fee.
  partnerId: string | null,
  invoices: Map<string, KnownInvoice>,
  accountIdByNumber: Map<string, string>,
  transaction: Transaction,
): Promise<void> {
  const entry = await JournalEntry.create(
    {
      tenantId,
      entryDate: row.booking_date,
      ruleId,
      invoiceVersionId: null,
      bankTransactionId: row.id,
      reversesId: null,
      // Numbered: a transaction is booked again after a decision changed.
      idempotencyKey: `bank-transaction:${row.id}#${row.bookings + 1}`,
    },
    { transaction },
  );
  await JournalLine.bulkCreate(
    lines.map((line, index) => ({
      tenantId,
      entryId: entry.id,
      lineNo: index + 1,
      accountId: accountIdByNumber.get(line.account) as string,
      debitCents: line.side === 'debit' ? String(line.cents) : '0',
      creditCents: line.side === 'credit' ? String(line.cents) : '0',
      originalCurrency: line.original?.currency ?? null,
      originalCents:
        line.original === null ? null : String(line.original.cents),
      fxRateE4: line.original?.rate.rate ?? null,
      fxRateDate: line.original?.rate.rateDate ?? null,
      partnerId: line.openItem ? partnerId : null,
      invoiceId:
        line.invoiceNo === null
          ? null
          : (invoices.get(line.invoiceNo) as KnownInvoice).invoiceId,
    })),
    { transaction },
  );
}

function recordHold(
  sequelize: Sequelize,
  tenantId: string,
  transactionId: string,
  reason: string,
  detail: Record<string, string>,
  transaction: Transaction,
): Promise<unknown> {
  // One open hold per transaction: an earlier reason is released.
  return sequelize.query(
    `WITH released AS (
       UPDATE posting_hold SET released_at = now()
       WHERE bank_transaction_id = $2 AND released_at IS NULL AND reason <> $3)
     INSERT INTO posting_hold (tenant_id, bank_transaction_id, reason, detail)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (bank_transaction_id, reason)
     DO UPDATE SET released_at = NULL`,
    {
      bind: [tenantId, transactionId, reason, JSON.stringify(detail)],
      transaction,
    },
  );
}

export function matchBank(
  sequelize: Sequelize,
  tenantId: string,
): Promise<StageCounts> {
  return withTenant(sequelize, tenantId, (transaction) =>
    matchBankIn(sequelize, tenantId, transaction),
  );
}

// The same within a transaction the caller already holds (a decision).
export async function matchBankIn(
  sequelize: Sequelize,
  tenantId: string,
  transaction: Transaction,
): Promise<StageCounts> {
  const loaded = await loadKind(sequelize, bankLoader, tenantId, transaction);
  const counts: StageCounts = {
    rows: loaded.rows,
    loaded: loaded.loaded,
    duplicates: loaded.duplicates,
    rejected: loaded.rejected,
    matched: 0,
    onAccount: 0,
    fees: 0,
    held: 0,
  };
  const add = (key: string) => {
    counts[key] = (counts[key] ?? 0) + 1;
  };

  const accounts = await Account.findAll({ transaction });
  const accountIdByNumber = new Map(
    accounts.map((account) => [account.number, account.id]),
  );
  const invoices = await loadInvoices(sequelize, transaction);
  const rates = await FxRate.findAll({ transaction });
  const rateFor = rateLookup(
    rates.map((rate) => ({
      rateDate: rate.rateDate as IsoDate,
      currency: rate.currency,
      rate: rate.rateE4 as RateE4,
    })),
  );
  const [fx] = await sequelize.query<{ account: string }>(
    `SELECT choice->>'account' AS account FROM decision
     WHERE subject_key = 'fx_difference_account' AND status = 'decided'`,
    { type: QueryTypes.SELECT, transaction },
  );
  const differenceAccount = fx?.account ?? null;

  // Pending: no booking that still stands.
  const pending = await sequelize.query<TransactionRow>(
    `SELECT t.id, t.raw_record_id, t.booking_date, t.amount_cents,
            t.currency, t.reference, t.counterparty_iban,
            (SELECT count(*) FROM journal_entry b
             WHERE b.bank_transaction_id = t.id
               AND b.reverses_id IS NULL)::int AS bookings,
            p.id AS decided_partner_id, p.type AS decided_partner_type
     FROM bank_transaction t
     LEFT JOIN decision d ON d.subject_key = 'payment:' || t.tx_id
                         AND d.status = 'decided'
     LEFT JOIN partner p ON p.partner_no = d.choice->>'partnerNo'
     WHERE NOT EXISTS (
       SELECT 1 FROM journal_entry e
       WHERE e.bank_transaction_id = t.id AND e.reverses_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM journal_entry r
                         WHERE r.reverses_id = e.id))
     ORDER BY t.booking_date, t.tx_id`,
    { type: QueryTypes.SELECT, transaction },
  );

  for (const row of pending) {
    const amount: Cents = cents(Number(row.amount_cents));
    let plan: PaymentPlan = planPayment(
      {
        amount,
        currency: row.currency,
        reference: row.reference,
        counterpartyIban: row.counterparty_iban,
      },
      (invoiceNo) => invoices.get(invoiceNo),
      {
        foreignCurrency: differenceAccount !== null,
        onAccount: row.decided_partner_type,
      },
    );

    if (plan.kind !== 'hold') {
      const foreign: ForeignPayment | null =
        row.currency === 'EUR'
          ? null
          : {
              currency: row.currency,
              rate: rateFor(row.currency, row.booking_date),
              differenceAccount: differenceAccount as string,
              invoice: (invoiceNo) => invoices.get(invoiceNo) as KnownInvoice,
            };
      const posting = planPaymentPosting(
        amount,
        plan,
        (account) => accountIdByNumber.has(account),
        foreign,
      );
      if (posting.kind === 'hold') {
        plan = posting;
      } else {
        const first =
          plan.kind === 'match'
            ? (invoices.get(plan.allocations[0].invoiceNo) as KnownInvoice)
            : null;
        await bookTransaction(
          tenantId,
          row,
          posting.ruleId,
          posting.lines,
          first?.partnerId ?? row.decided_partner_id,
          invoices,
          accountIdByNumber,
          transaction,
        );
        if (plan.kind === 'fee') {
          counts.fees += 1;
        } else if (plan.kind === 'on_account') {
          counts.onAccount += 1;
        } else {
          for (const [index, allocation] of plan.allocations.entries()) {
            const invoice = invoices.get(allocation.invoiceNo) as KnownInvoice;
            await PaymentMatch.create(
              {
                tenantId,
                bankTransactionId: row.id,
                invoiceId: invoice.invoiceId,
                amountCents: String(allocation.cents),
                ruleId: plan.ruleId,
              },
              { transaction },
            );
            // A later transaction in this run sees what is left.
            invoice.open = cents(invoice.open - allocation.cents);
            // Line 1 is the bank; the allocations follow in order.
            invoice.openEur = cents(
              invoice.openEur - posting.lines[index + 1].cents,
            );
          }
          counts.matched += 1;
          add(`matched_${plan.ruleId}`);
          if (plan.excess > 0) {
            // Booked as the partner's credit; what happens to it is the
            // finance lead's decision.
            await storeFindings(
              sequelize,
              tenantId,
              row.raw_record_id,
              [finding('warning', 'overpayment')],
              transaction,
            );
          }
        }
        await sequelize.query(
          `UPDATE posting_hold SET released_at = now()
             WHERE bank_transaction_id = $1 AND released_at IS NULL`,
          { bind: [row.id], transaction },
        );
        continue;
      }
    }

    await recordHold(
      sequelize,
      tenantId,
      row.id,
      plan.reason,
      plan.detail,
      transaction,
    );
    counts.held += 1;
    add(`held_${plan.reason}`);
  }
  return counts;
}
