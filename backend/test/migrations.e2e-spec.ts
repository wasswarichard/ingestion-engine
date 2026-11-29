import { QueryTypes } from 'sequelize';
import { createMigrator, migrateUp } from '../src/db/migrate.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';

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

    expect(applied).toEqual(['001-foundation']);
    expect(await tables()).toEqual([
      'import_run',
      'raw_record',
      'run_stage',
      'source_file',
      'tenant',
    ]);
    const executed = await createMigrator(db.sequelize).executed();
    expect(executed.map((migration) => migration.name)).toEqual([
      '001-foundation',
    ]);
  });

  it('does nothing when there is nothing pending', async () => {
    await migrateUp(db.sequelize);

    expect(await migrateUp(db.sequelize)).toEqual([]);
  });

  it('reverts completely', async () => {
    await migrateUp(db.sequelize);

    await createMigrator(db.sequelize).down();

    expect(await tables()).toEqual([]);
    expect(await createMigrator(db.sequelize).executed()).toEqual([]);
  });

  it('can be applied again after a revert', async () => {
    await migrateUp(db.sequelize);
    await createMigrator(db.sequelize).down();

    expect(await migrateUp(db.sequelize)).toEqual(['001-foundation']);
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
