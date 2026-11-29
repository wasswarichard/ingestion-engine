import { QueryTypes } from 'sequelize';
import { createMigrator, migrateUp } from '../src/db/migrate.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import { ALL_MIGRATIONS, ALL_TABLES } from './support/migrations.js';

describe('migrations on a real database', () => {
  let db: ScratchDatabase;

  beforeEach(async () => {
    db = await createScratchDatabase();
  });

  afterEach(async () => {
    await db.drop();
  });

  async function tables(): Promise<string[]> {
    const rows = await db.sequelize.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables
       WHERE schemaname = 'public' AND tablename <> 'SequelizeMeta'
       ORDER BY tablename`,
      { type: QueryTypes.SELECT },
    );
    return rows.map((row) => row.tablename);
  }

  it('applies every migration in order and records it', async () => {
    const applied = await migrateUp(db.sequelize);

    expect(applied).toEqual(ALL_MIGRATIONS);
    expect(await tables()).toEqual(ALL_TABLES);
    const executed = await createMigrator(db.sequelize).executed();
    expect(executed.map((migration) => migration.name)).toEqual(ALL_MIGRATIONS);
  });

  it('does nothing when there is nothing pending', async () => {
    await migrateUp(db.sequelize);

    expect(await migrateUp(db.sequelize)).toEqual([]);
  });

  it('reverts one migration at a time, the newest first', async () => {
    await migrateUp(db.sequelize);

    const reverted = await createMigrator(db.sequelize).down();

    expect(reverted.map((migration) => migration.name)).toEqual([
      ALL_MIGRATIONS.at(-1),
    ]);
  });

  it('reverts completely', async () => {
    await migrateUp(db.sequelize);

    await createMigrator(db.sequelize).down({ to: 0 });

    expect(await tables()).toEqual([]);
    expect(await createMigrator(db.sequelize).executed()).toEqual([]);
  });

  it('can be applied again after a complete revert', async () => {
    await migrateUp(db.sequelize);
    await createMigrator(db.sequelize).down({ to: 0 });

    expect(await migrateUp(db.sequelize)).toEqual(ALL_MIGRATIONS);
  });

  it('leaves the earlier schema intact after each single revert', async () => {
    await migrateUp(db.sequelize);
    const migrator = createMigrator(db.sequelize);

    // The decisions migration created two tables.
    await migrator.down();
    const decisionTables = ['decision', 'decision_answer'];
    expect(await tables()).toEqual(
      ALL_TABLES.filter((table) => !decisionTables.includes(table)),
    );

    // The bank migration created two tables and widened two others.
    await migrator.down();
    const journalTables = [
      ...decisionTables,
      'bank_transaction',
      'payment_match',
      'account_mapping',
      'journal_entry',
      'journal_line',
      'posting_hold',
    ];
    expect(await tables()).toEqual(
      ALL_TABLES.filter(
        (table) =>
          ![...decisionTables, 'bank_transaction', 'payment_match'].includes(
            table,
          ),
      ),
    );

    // The journal migration created four tables; reverting it leaves the
    // rest.
    await migrator.down();
    expect(await tables()).toEqual(
      ALL_TABLES.filter((table) => !journalTables.includes(table)),
    );

    // The same-tenant migration only added constraints; no table changes.
    await migrator.down();
    expect(await tables()).toEqual(
      ALL_TABLES.filter((table) => !journalTables.includes(table)),
    );

    // invoices created the invoice tables; reverting it leaves the rest.
    await migrator.down();
    expect(await tables()).toEqual(
      ALL_TABLES.filter(
        (table) =>
          !table.startsWith('invoice') && !journalTables.includes(table),
      ),
    );

    // raw-record-fields added a column to raw_record; reverting it removes
    // the column.
    await migrator.down();
    const columns = await db.sequelize.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'raw_record' AND column_name = 'fields'`,
      { type: QueryTypes.SELECT },
    );
    expect(columns).toEqual([]);

    // master-data created four tables; reverting it leaves those of
    // foundation.
    await migrator.down();
    expect(await tables()).toEqual([
      'import_run',
      'raw_record',
      'run_stage',
      'source_file',
      'tenant',
    ]);
  });

  it('gives ids and timestamps a default in the database itself', async () => {
    await migrateUp(db.sequelize);

    // Inserted with SQL, not through a model: the database fills them in.
    const rows = await db.sequelize.query<{ id: string; created_at: Date }>(
      `INSERT INTO tenant (slug, name) VALUES ('a', 'A')
       RETURNING id, created_at`,
      { type: QueryTypes.SELECT },
    );

    expect(rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(rows[0]?.created_at).toBeInstanceOf(Date);
  });

  it('turns on row-level security for every table it creates', async () => {
    await migrateUp(db.sequelize);

    const rows = await db.sequelize.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables
       WHERE schemaname = 'public' AND tablename <> 'SequelizeMeta'
         AND NOT rowsecurity`,
      { type: QueryTypes.SELECT },
    );

    expect(rows).toEqual([]);
  });
});
