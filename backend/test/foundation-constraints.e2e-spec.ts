import type { Transaction } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import {
  ImportRun,
  RawRecord,
  RunStage,
  SourceFile,
} from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

describe('what the database itself refuses (the foundation migration)', () => {
  let db: ScratchDatabase;
  let tenantId: string;
  let runId: string;
  let fileId: string;

  // Each test works in the tenant's transaction; a rejected statement
  // rolls its transaction back, so tests do not disturb each other.
  function inTenant<T>(work: (t: Transaction) => Promise<T>): Promise<T> {
    return withTenant(db.sequelize, tenantId, work);
  }

  function file(transaction: Transaction, sha256: string) {
    return SourceFile.create(
      {
        tenantId,
        runId,
        name: 'invoices.csv',
        kind: 'invoices',
        sha256,
        sizeBytes: '9007199254740993',
        encoding: 'utf-8',
        rowCount: 2,
      },
      { transaction },
    );
  }

  function row(transaction: Transaction, lineNo: number) {
    return RawRecord.create(
      { tenantId, sourceFileId: fileId, lineNo, raw: 'a;b', rowHash: HASH_A },
      { transaction },
    );
  }

  beforeAll(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'n', 'N');
    await inTenant(async (t) => {
      const run = await ImportRun.create(
        { tenantId, batch: 'base', status: 'running' },
        { transaction: t },
      );
      runId = run.id;
      fileId = (await file(t, HASH_A)).id;
    });
  });

  afterAll(async () => {
    await db.drop();
  });

  it('fills in id and timestamps and keeps large numbers exact', async () => {
    const stored = await inTenant((t) =>
      SourceFile.findByPk(fileId, { transaction: t }),
    );

    expect(stored?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(stored?.landedAt).toBeInstanceOf(Date);
    // Above Number.MAX_SAFE_INTEGER: a string, not a rounded number.
    expect(stored?.sizeBytes).toBe('9007199254740993');
  });

  it('refuses the same file content a second time', async () => {
    await expect(inTenant((t) => file(t, HASH_A))).rejects.toThrow(
      /source_file_content_unique/,
    );
  });

  it('refuses a file hash that is not a SHA-256', async () => {
    await expect(inTenant((t) => file(t, 'not-a-hash'))).rejects.toThrow(
      /source_file_sha256_check|value too long/,
    );
  });

  it('refuses a second unfinished run for the tenant', async () => {
    const second = inTenant((t) =>
      ImportRun.create(
        { tenantId, batch: 'delta-2026-10-31', status: 'pending' },
        { transaction: t },
      ),
    );

    await expect(second).rejects.toThrow(/import_run_one_unfinished/);
  });

  it('refuses to load the same batch twice', async () => {
    const again = inTenant((t) =>
      ImportRun.create(
        { tenantId, batch: 'base', status: 'done' },
        { transaction: t },
      ),
    );

    await expect(again).rejects.toThrow(/import_run_batch_unique/);
  });

  it('refuses an unknown run status', async () => {
    const badStatus = inTenant((t) =>
      ImportRun.update(
        { status: 'paused' as never },
        { where: { id: runId }, transaction: t },
      ),
    );

    await expect(badStatus).rejects.toThrow(/import_run_status_check/);
  });

  it('refuses an unknown stage', async () => {
    const badStage = inTenant((t) =>
      RunStage.create(
        { tenantId, runId, stage: 'guess' as never, status: 'pending' },
        { transaction: t },
      ),
    );

    await expect(badStage).rejects.toThrow(/run_stage_stage_check/);
  });

  it('keeps one row per stage of a run, with empty counts to start', async () => {
    const stage = await inTenant((t) =>
      RunStage.create(
        { tenantId, runId, stage: 'land', status: 'pending' },
        { transaction: t },
      ),
    );
    const twice = inTenant((t) =>
      RunStage.create(
        { tenantId, runId, stage: 'land', status: 'pending' },
        { transaction: t },
      ),
    );

    expect(stage.counts).toEqual({});
    await expect(twice).rejects.toThrow(/run_stage_once_per_run/);
  });

  it('refuses two rows for the same line of a file', async () => {
    await inTenant((t) => row(t, 2));

    await expect(inTenant((t) => row(t, 2))).rejects.toThrow(
      /raw_record_line_unique/,
    );
  });

  it('refuses a line number below 1', async () => {
    await expect(inTenant((t) => row(t, 0))).rejects.toThrow(
      /raw_record_line_check/,
    );
  });

  it('never lets a row as it arrived be changed', async () => {
    const stored = await inTenant((t) => row(t, 3));

    // One statement at a time: each promise is awaited before the next is
    // created, so no rejection is ever left unobserved.
    await expect(
      inTenant((t) =>
        RawRecord.update(
          { raw: 'edited' },
          { where: { id: stored.id }, transaction: t },
        ),
      ),
    ).rejects.toThrow(/cannot be changed/);
    await expect(
      inTenant((t) =>
        RawRecord.update(
          { rowHash: HASH_B },
          { where: { id: stored.id }, transaction: t },
        ),
      ),
    ).rejects.toThrow(/cannot be changed/);
  });

  it('never lets the stored values of a row be changed', async () => {
    const stored = await inTenant((t) => row(t, 9));

    await expect(
      inTenant((t) =>
        RawRecord.update(
          { fields: { changed: 'yes' } },
          { where: { id: stored.id }, transaction: t },
        ),
      ),
    ).rejects.toThrow(/cannot be changed/);
  });

  it('lets the outcome be written once and not again', async () => {
    const stored = await inTenant((t) => row(t, 4));
    await inTenant((t) =>
      RawRecord.update(
        { outcome: 'loaded' },
        { where: { id: stored.id }, transaction: t },
      ),
    );

    const again = inTenant((t) =>
      RawRecord.update(
        { outcome: 'rejected', outcomeReason: 'changed my mind' },
        { where: { id: stored.id }, transaction: t },
      ),
    );

    await expect(again).rejects.toThrow(/written once/);
    const kept = await inTenant((t) =>
      RawRecord.findByPk(stored.id, { transaction: t }),
    );
    expect(kept?.outcome).toBe('loaded');
  });

  it('requires a duplicate to name the row it duplicates, and only a duplicate', async () => {
    const original = await inTenant((t) => row(t, 5));
    const copy = await inTenant((t) => row(t, 6));

    await expect(
      inTenant((t) =>
        RawRecord.update(
          { outcome: 'duplicate' },
          { where: { id: copy.id }, transaction: t },
        ),
      ),
    ).rejects.toThrow(/raw_record_duplicate_check/);
    await expect(
      inTenant((t) =>
        RawRecord.update(
          { outcome: 'loaded', duplicateOfId: original.id },
          { where: { id: copy.id }, transaction: t },
        ),
      ),
    ).rejects.toThrow(/raw_record_duplicate_check/);
    await inTenant((t) =>
      RawRecord.update(
        { outcome: 'duplicate', duplicateOfId: original.id },
        { where: { id: copy.id }, transaction: t },
      ),
    );
  });

  it('requires a rejected row to say why', async () => {
    const stored = await inTenant((t) => row(t, 7));

    const silent = inTenant((t) =>
      RawRecord.update(
        { outcome: 'rejected' },
        { where: { id: stored.id }, transaction: t },
      ),
    );

    await expect(silent).rejects.toThrow(/raw_record_rejected_check/);
  });

  it('refuses an outcome it does not know', async () => {
    const stored = await inTenant((t) => row(t, 8));

    const odd = inTenant((t) =>
      RawRecord.update(
        { outcome: 'ignored' as never },
        { where: { id: stored.id }, transaction: t },
      ),
    );

    await expect(odd).rejects.toThrow(/raw_record_outcome_check/);
  });
});
