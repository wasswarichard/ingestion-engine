import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { buildRecords, type RecordIds } from './support/records.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';

const HASH = (char: string) => char.repeat(64);

describe('what the database itself refuses in the books', () => {
  let db: ScratchDatabase;
  let tenantA: string;
  let tenantB: string;
  let a: RecordIds;
  let b: RecordIds;
  let key = 0;

  beforeAll(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantA = await ensureTenant(db.sequelize, 'a', 'A');
    tenantB = await ensureTenant(db.sequelize, 'b', 'B');
    a = await withTenant(db.sequelize, tenantA, (transaction) =>
      buildRecords(db.sequelize, tenantA, transaction),
    );
    b = await withTenant(db.sequelize, tenantB, (transaction) =>
      buildRecords(db.sequelize, tenantB, transaction),
    );
  });

  afterAll(async () => {
    await db.drop();
  });

  // One statement as tenant A, in a transaction of its own.
  function asA(sql: string, bind: unknown[]) {
    return withTenant(db.sequelize, tenantA, (transaction) =>
      db.sequelize.query(sql, { bind, transaction }),
    );
  }

  function asB(sql: string, bind: unknown[]) {
    return withTenant(db.sequelize, tenantB, (transaction) =>
      db.sequelize.query(sql, { bind, transaction }),
    );
  }

  // Books an entry for tenant A with the given [account, debit, credit]
  // lines, all in one transaction.
  function book(lines: [string, number, number][]) {
    key += 1;
    return withTenant(db.sequelize, tenantA, async (transaction) => {
      const [entry] = await db.sequelize.query<{ id: string }>(
        `INSERT INTO journal_entry
           (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key)
         VALUES ($1, '2026-03-17', 'OUT-EU0', $2, $3) RETURNING id`,
        {
          type: QueryTypes.SELECT,
          bind: [tenantA, a.version, `key-${key}`],
          transaction,
        },
      );
      let lineNo = 0;
      for (const [account, debit, credit] of lines) {
        lineNo += 1;
        await db.sequelize.query(
          `INSERT INTO journal_line
             (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          {
            bind: [tenantA, entry.id, lineNo, account, debit, credit],
            transaction,
          },
        );
      }
    });
  }

  async function entryCount() {
    const [row] = await db.sequelize.query<{ n: string }>(
      'SELECT count(*) AS n FROM journal_entry',
      { type: QueryTypes.SELECT },
    );
    return Number(row.n);
  }

  describe('an entry must balance', () => {
    it('accepts equal debits and credits', async () => {
      const before = await entryCount();

      await book([
        [a.receivables, 250, 0],
        [a.revenue, 0, 200],
        [a.revenue, 0, 50],
      ]);

      expect(await entryCount()).toBe(before + 1);
    });

    it.each([
      [
        'debits above credits',
        [
          [1, 100, 0],
          [2, 0, 99],
        ],
      ],
      [
        'credits above debits',
        [
          [1, 100, 0],
          [2, 0, 101],
        ],
      ],
      ['one line only', [[1, 100, 0]]],
      ['no lines at all', []],
    ] as [string, [number, number, number][]][])(
      'refuses %s, and stores nothing of it',
      async (_label, shape) => {
        const before = await entryCount();
        const lines = shape.map(
          ([account, debit, credit]) =>
            [account === 1 ? a.receivables : a.revenue, debit, credit] as [
              string,
              number,
              number,
            ],
        );

        await expect(book(lines)).rejects.toThrow(/journal_entry:/);

        expect(await entryCount()).toBe(before);
      },
    );

    it('refuses a line added later that would unbalance a booked entry', async () => {
      await expect(
        asA(
          `INSERT INTO journal_line
             (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
           VALUES ($1, $2, 3, $3, 5, 0)`,
          [tenantA, a.entry, a.revenue],
        ),
      ).rejects.toThrow(/debits \(105\) do not equal credits \(100\)/);
    });
  });

  describe('a line is one side, above zero', () => {
    it.each([
      ['both sides', 100, 100],
      ['zero', 0, 0],
      ['a negative debit', -5, 0],
      ['a negative credit', 0, -5],
    ])('refuses %s', async (_label, debit, credit) => {
      await expect(
        book([
          [a.receivables, debit, credit],
          [a.revenue, credit, debit],
        ]),
      ).rejects.toThrow(/journal_line_one_side_check/);
    });

    it('refuses an invoice on a line without a partner', async () => {
      await expect(
        asA(
          `INSERT INTO journal_line
             (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents, invoice_id)
           VALUES ($1, $2, 3, $3, 5, 0, $4)`,
          [tenantA, a.entry, a.receivables, a.invoice],
        ),
      ).rejects.toThrow(/journal_line_invoice_needs_partner_check/);
    });

    it('refuses a foreign currency without its amount, rate and day', async () => {
      await expect(
        asA(
          `INSERT INTO journal_line
             (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents,
              original_currency, original_cents)
           VALUES ($1, $2, 3, $3, 5, 0, 'USD', 6)`,
          [tenantA, a.entry, a.revenue],
        ),
      ).rejects.toThrow(/journal_line_original_check/);
    });
  });

  describe('what is booked stays booked', () => {
    it('refuses to change a line', async () => {
      await expect(
        asA('UPDATE journal_line SET debit_cents = 1 WHERE entry_id = $1', [
          a.entry,
        ]),
      ).rejects.toThrow(/cannot be changed, only reversed/);
    });

    it('refuses to change an entry', async () => {
      await expect(
        asA(`UPDATE journal_entry SET rule_id = 'X' WHERE id = $1`, [a.entry]),
      ).rejects.toThrow(/cannot be changed, only reversed/);
    });

    it.each([
      ['journal_line', 'entry_id'],
      ['journal_entry', 'id'],
    ])('does not let the application delete from %s', async (table, column) => {
      await expect(
        asA(`DELETE FROM ${table} WHERE ${column} = $1`, [a.entry]),
      ).rejects.toThrow(/permission denied/);
    });

    it('refuses the same idempotency key a second time', async () => {
      await expect(
        asA(
          `INSERT INTO journal_entry
             (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key)
           VALUES ($1, '2026-03-17', 'OUT-EU0', $2, 'first')`,
          [tenantA, a.version],
        ),
      ).rejects.toThrow(/journal_entry_key_unique/);
    });

    it('refuses an entry without a rule', async () => {
      await expect(
        asA(
          `INSERT INTO journal_entry
             (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key)
           VALUES ($1, '2026-03-17', '', $2, 'no-rule')`,
          [tenantA, a.version],
        ),
      ).rejects.toThrow(/journal_entry_rule_check/);
    });
  });

  describe('account mappings', () => {
    it('refuses a source it does not know, and a second mapping of a description', async () => {
      await expect(
        asA(
          `INSERT INTO account_mapping (tenant_id, description, account_id, source)
           VALUES ($1, 'x', $2, 'guess')`,
          [tenantA, a.revenue],
        ),
      ).rejects.toThrow(/account_mapping_source_check/);
      await asA(
        `INSERT INTO account_mapping (tenant_id, description, account_id, source)
         VALUES ($1, 'x', $2, 'built_in')`,
        [tenantA, a.revenue],
      );
      await expect(
        asA(
          `INSERT INTO account_mapping (tenant_id, description, account_id, source)
           VALUES ($1, 'x', $2, 'built_in')`,
          [tenantA, a.receivables],
        ),
      ).rejects.toThrow(/account_mapping_description_unique/);
    });
  });

  describe('decisions', () => {
    const insertDecision = (key: string, rest: string, values: string) =>
      asA(
        `INSERT INTO decision (tenant_id, kind, subject_key, ${rest})
         VALUES ($1, 'expense_account', $2, ${values})`,
        [tenantA, key],
      );

    it('refuses a status it does not know, and a second decision about one subject', async () => {
      await expect(insertDecision('k1', 'status', `'maybe'`)).rejects.toThrow(
        /decision_status_check/,
      );
      await expect(
        insertDecision('expense_account:x', 'status', `'open'`),
      ).rejects.toThrow(/decision_subject_unique/);
    });

    it.each([
      ['decided without an answer', 'status', `'decided'`],
      [
        'decided without a name',
        'status, choice, decided_at',
        `'decided', '{}', now()`,
      ],
      [
        'decided without a time',
        'status, choice, decided_by',
        `'decided', '{}', 'x'`,
      ],
      ['open with an answer', 'status, choice', `'open', '{}'`],
    ])('refuses a decision %s', async (_what, rest, values) => {
      await expect(insertDecision('k2', rest, values)).rejects.toThrow(
        /decision_answer_check/,
      );
    });

    it.each([[`kind = 'one_cent'`], [`subject_key = 'expense_account:other'`]])(
      'refuses to change what a decision is about: %s',
      async (change) => {
        await expect(
          asA(`UPDATE decision SET ${change} WHERE id = $1`, [a.decision]),
        ).rejects.toThrow(/what a decision is about cannot be changed/);
      },
    );

    it('lets an answer be replaced, and refuses to reopen the decision', async () => {
      // As tenant B, whose decision no other test reads.
      await asB(
        `UPDATE decision SET status = 'decided', decided_by = 'x', decided_at = now(),
           choice = '{"account":"6300"}' WHERE id = $1`,
        [b.decision],
      );
      await asB(
        `UPDATE decision SET choice = '{"account":"6825"}' WHERE id = $1`,
        [b.decision],
      );

      await expect(
        asB(
          `UPDATE decision SET status = 'open', choice = NULL, decided_by = NULL,
             decided_at = NULL WHERE id = $1`,
          [b.decision],
        ),
      ).rejects.toThrow(/an answered decision cannot be reopened/);
    });

    it('keeps answers in order and refuses to change one', async () => {
      const add = (answerNo: number) =>
        asA(
          `INSERT INTO decision_answer (tenant_id, decision_id, answer_no, choice, decided_by)
           VALUES ($1, $2, $3, '{}', 'x')`,
          [tenantA, a.decision, answerNo],
        );
      await add(1);

      await expect(add(1)).rejects.toThrow(/decision_answer_no_unique/);
      await expect(add(0)).rejects.toThrow(/decision_answer_no_check/);
      await expect(
        asA(
          `UPDATE decision_answer SET decided_by = 'y' WHERE decision_id = $1`,
          [a.decision],
        ),
      ).rejects.toThrow(/an answer given cannot be changed/);
      await expect(
        asA(`DELETE FROM decision_answer WHERE decision_id = $1`, [a.decision]),
      ).rejects.toThrow(/permission denied/);
    });

    it('refuses a decided mapping without its decision, and a built-in one with one', async () => {
      await expect(
        asA(
          `INSERT INTO account_mapping (tenant_id, description, account_id, source)
           VALUES ($1, 'y', $2, 'decision')`,
          [tenantA, a.revenue],
        ),
      ).rejects.toThrow(/account_mapping_decision_check/);
      await expect(
        asA(
          `INSERT INTO account_mapping (tenant_id, description, account_id, source, decision_id)
           VALUES ($1, 'y', $2, 'built_in', $3)`,
          [tenantA, a.revenue, a.decision],
        ),
      ).rejects.toThrow(/account_mapping_decision_check/);
    });
  });

  // Row-level security checks the row that is written, not what it points
  // to. Each statement below is written by tenant B, with B's own records
  // everywhere except the one column under test, which names A's record.
  describe('a record cannot refer to another tenant', () => {
    const VERSION = `INSERT INTO invoice_version
      (tenant_id, invoice_id, version_no, raw_record_id, content_hash,
       invoice_date, due_date, currency, net_cents, vat_cents, gross_cents,
       vat_rate, kind, source_status, supersedes_id)
      VALUES ($1, $2, 2, $3, $4, '2026-03-17', '2026-05-01', 'EUR',
              1, 0, 1, 0, 'invoice', 'corrected', $5)`;
    const LINES = `INSERT INTO journal_line
      (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents,
       partner_id, invoice_id)
      VALUES ($1, $2, 3, $3, 5, 0, $4, $5), ($1, $2, 4, $3, 0, 5, $4, $5)`;
    const ENTRY = `WITH e AS (
        INSERT INTO journal_entry
          (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key, reverses_id)
        VALUES ($1, '2026-03-17', 'X', $2, $3, $4) RETURNING id)
      INSERT INTO journal_line
        (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
      SELECT $1, e.id, n, $5::uuid,
             CASE n WHEN 1 THEN 5 ELSE 0 END, CASE n WHEN 1 THEN 0 ELSE 5 END
      FROM e, generate_series(1, 2) n`;

    const MATCH = `INSERT INTO payment_match
      (tenant_id, bank_transaction_id, invoice_id, amount_cents, rule_id)
      VALUES ($1, $2, $3, 5, 'M-EXACT')`;
    const BANK_ENTRY = `WITH e AS (
        INSERT INTO journal_entry
          (tenant_id, entry_date, rule_id, bank_transaction_id, idempotency_key)
        VALUES ($1, '2026-04-01', 'PAY-IN', $2, 'bank-x') RETURNING id)
      INSERT INTO journal_line
        (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
      SELECT $1, e.id, n, $3::uuid,
             CASE n WHEN 1 THEN 5 ELSE 0 END, CASE n WHEN 1 THEN 0 ELSE 5 END
      FROM e, generate_series(1, 2) n`;

    const attempts: [string, () => [string, unknown[]]][] = [
      [
        'run_stage.run_id',
        () => [
          `INSERT INTO run_stage (tenant_id, run_id, stage, status) VALUES ($1, $2, 'land', 'pending')`,
          [tenantB, a.run],
        ],
      ],
      [
        'source_file.run_id',
        () => [
          `INSERT INTO source_file (tenant_id, run_id, name, kind, sha256, size_bytes, encoding, row_count) VALUES ($1, $2, 'g', 'invoices', $3, 1, 'utf-8', 1)`,
          [tenantB, a.run, HASH('c')],
        ],
      ],
      [
        'raw_record.source_file_id',
        () => [
          `INSERT INTO raw_record (tenant_id, source_file_id, line_no, raw, row_hash) VALUES ($1, $2, 99, 'x', $3)`,
          [tenantB, a.file, HASH('a')],
        ],
      ],
      [
        'raw_record.duplicate_of_id',
        () => [
          `UPDATE raw_record SET outcome = 'duplicate', duplicate_of_id = $2 WHERE id = $1`,
          [b.freeRaw, a.raw],
        ],
      ],
      [
        'partner.raw_record_id',
        () => [
          `INSERT INTO partner (tenant_id, partner_no, name, type, raw_record_id) VALUES ($1, 'K00002', 'n', 'customer', $2)`,
          [tenantB, a.raw],
        ],
      ],
      [
        'partner.merged_into_id',
        () => [
          `UPDATE partner SET merged_into_id = $2 WHERE id = $1`,
          [b.partner, a.partner],
        ],
      ],
      [
        'account.raw_record_id',
        () => [
          `INSERT INTO account (tenant_id, number, name, type, raw_record_id) VALUES ($1, '9999', 'n', 'asset', $2)`,
          [tenantB, a.raw],
        ],
      ],
      [
        'fx_rate.raw_record_id',
        () => [
          `INSERT INTO fx_rate (tenant_id, rate_date, currency, rate_e4, raw_record_id) VALUES ($1, '2026-01-01', 'USD', 10000, $2)`,
          [tenantB, a.raw],
        ],
      ],
      [
        'issue.raw_record_id',
        () => [
          `INSERT INTO issue (tenant_id, raw_record_id, code, severity) VALUES ($1, $2, 'c', 'info')`,
          [tenantB, a.raw],
        ],
      ],
      [
        'invoice.partner_id',
        () => [
          `INSERT INTO invoice (tenant_id, invoice_no, direction, partner_id) VALUES ($1, 'RE-2026-00002', 'outgoing', $2)`,
          [tenantB, a.partner],
        ],
      ],
      [
        'invoice_version.invoice_id',
        () => [VERSION, [tenantB, a.invoice, b.freeRaw, HASH('d'), null]],
      ],
      [
        'invoice_version.raw_record_id',
        () => [VERSION, [tenantB, b.invoice, a.raw, HASH('d'), null]],
      ],
      [
        'invoice_version.supersedes_id',
        () => [VERSION, [tenantB, b.invoice, b.freeRaw, HASH('d'), a.version]],
      ],
      [
        'journal_entry.invoice_version_id',
        () => [ENTRY, [tenantB, a.version, 'x1', null, b.revenue]],
      ],
      [
        'journal_entry.reverses_id',
        () => [ENTRY, [tenantB, b.version, 'x2', a.entry, b.revenue]],
      ],
      [
        'journal_line.entry_id',
        () => [LINES, [tenantB, a.entry, b.revenue, null, null]],
      ],
      [
        'journal_line.account_id',
        () => [LINES, [tenantB, b.entry, a.revenue, null, null]],
      ],
      [
        'journal_line.partner_id',
        () => [LINES, [tenantB, b.entry, b.revenue, a.partner, null]],
      ],
      [
        'journal_line.invoice_id',
        () => [LINES, [tenantB, b.entry, b.revenue, b.partner, a.invoice]],
      ],
      [
        'account_mapping.account_id',
        () => [
          `INSERT INTO account_mapping (tenant_id, description, account_id, source) VALUES ($1, 'z', $2, 'built_in')`,
          [tenantB, a.revenue],
        ],
      ],
      [
        'posting_hold.invoice_version_id',
        () => [
          `INSERT INTO posting_hold (tenant_id, invoice_version_id, reason) VALUES ($1, $2, 'r')`,
          [tenantB, a.version],
        ],
      ],
      [
        'bank_transaction.raw_record_id',
        () => [
          `INSERT INTO bank_transaction (tenant_id, tx_id, booking_date, value_date, amount_cents, currency, raw_record_id) VALUES ($1, 'TX9', '2026-04-01', '2026-04-01', 5, 'EUR', $2)`,
          [tenantB, a.raw],
        ],
      ],
      [
        'payment_match.bank_transaction_id',
        () => [MATCH, [tenantB, a.bankTx, b.invoice]],
      ],
      [
        'payment_match.invoice_id',
        () => [MATCH, [tenantB, b.bankTx, a.invoice]],
      ],
      [
        'journal_entry.bank_transaction_id',
        () => [BANK_ENTRY, [tenantB, a.bankTx, b.revenue]],
      ],
      [
        'account_mapping.decision_id',
        () => [
          `INSERT INTO account_mapping (tenant_id, description, account_id, source, decision_id) VALUES ($1, 'd', $2, 'decision', $3)`,
          [tenantB, b.revenue, a.decision],
        ],
      ],
      [
        'decision_answer.decision_id',
        () => [
          `INSERT INTO decision_answer (tenant_id, decision_id, answer_no, choice, decided_by) VALUES ($1, $2, 99, '{}', 'x')`,
          [tenantB, a.decision],
        ],
      ],
      [
        'posting_hold.bank_transaction_id',
        () => [
          `INSERT INTO posting_hold (tenant_id, bank_transaction_id, reason) VALUES ($1, $2, 'r')`,
          [tenantB, a.bankTx],
        ],
      ],
    ];

    it.each(attempts)('through %s', async (_column, statement) => {
      const [sql, bind] = statement();

      await expect(asB(sql, bind)).rejects.toThrow(/same_tenant/);
    });

    it('while the same statements with its own records are accepted', async () => {
      await asB(MATCH, [tenantB, b.bankTx, b.invoice]);
      await asB(BANK_ENTRY, [tenantB, b.bankTx, b.revenue]);
      await asB(LINES, [tenantB, b.entry, b.revenue, b.partner, b.invoice]);
      await asB(ENTRY, [tenantB, b.version, 'own', null, b.revenue]);
      await asB(
        `INSERT INTO account_mapping (tenant_id, description, account_id, source)
         VALUES ($1, 'own', $2, 'built_in')`,
        [tenantB, b.revenue],
      );
    });

    it('covers every reference between tenant tables', async () => {
      // Every foreign key to a table that has a tenant_id, other than the
      // key to tenant itself, must have a same-tenant twin.
      const single = await db.sequelize.query<{ ref: string }>(
        `SELECT c.conrelid::regclass::text || '.' || a.attname AS ref
         FROM pg_constraint c
         JOIN pg_attribute a
           ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1
           AND c.confrelid::regclass::text <> 'tenant'
           AND c.connamespace = 'public'::regnamespace
         ORDER BY 1`,
        { type: QueryTypes.SELECT },
      );

      expect(single.map((row) => row.ref)).toEqual(
        attempts.map(([column]) => column).sort(),
      );
    });
  });
});
