import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { migrateUp } from '../src/db/migrate.js';
import {
  ImportRun,
  RawRecord,
  RunStage,
  SourceFile,
} from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { landBatch } from '../src/pipeline/land.js';
import { findOrCreateRun } from '../src/pipeline/run.js';
import { runStage, StageFailure } from '../src/pipeline/stage.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  BANK,
  createSyntheticExport,
  deltaCsv,
  INVOICES,
  PARTNERS,
  type SyntheticExport,
} from './support/synthetic-export.js';

describe('stage 1: landing an export', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  async function land(batch = 'base') {
    const run = await findOrCreateRun(db.sequelize, tenantId, batch);
    return landBatch(db.sequelize, tenantId, run.id, files.dir, batch);
  }

  // Marks the first export's run as finished. Only then may the next
  // export start: the database allows one unfinished run per tenant.
  function finishBaseRun() {
    return withTenant(db.sequelize, tenantId, (transaction) =>
      ImportRun.update(
        { status: 'done', finishedAt: new Date() },
        { where: { batch: 'base' }, transaction },
      ),
    );
  }

  function storedFiles() {
    return withTenant(db.sequelize, tenantId, (transaction) =>
      SourceFile.findAll({ order: [['name', 'ASC']], transaction }),
    );
  }

  function storedRows(fileName: string) {
    return withTenant(db.sequelize, tenantId, async (transaction) => {
      const file = await SourceFile.findOne({
        where: { name: fileName },
        transaction,
      });
      return RawRecord.findAll({
        where: { sourceFileId: file?.id },
        order: [['lineNo', 'ASC']],
        transaction,
      });
    });
  }

  function rowCount() {
    return withTenant(db.sequelize, tenantId, (transaction) =>
      RawRecord.count({ transaction }),
    );
  }

  it('registers every file of the first export and stores every row', async () => {
    const counts = await land();

    expect(counts).toEqual({ files: 5, rows: 10, filesAlreadyLanded: 0 });
    const stored = await storedFiles();
    expect(stored.map((file) => [file.name, file.kind, file.rowCount])).toEqual(
      [
        ['bank_transactions.json', 'bank_transactions', 2],
        ['chart_of_accounts.csv', 'chart_of_accounts', 2],
        ['fx_rates.csv', 'fx_rates', 1],
        ['invoices.csv', 'invoices', 3],
        ['partners.csv', 'partners', 2],
      ],
    );
    expect(await rowCount()).toBe(10);
  });

  it('knows a file by the SHA-256 of its bytes, and records size and encoding', async () => {
    await land();

    const bytes = readFileSync(join(files.dir, 'partners.csv'));
    const partners = (await storedFiles()).find(
      (file) => file.name === 'partners.csv',
    );
    expect(partners?.sha256).toBe(
      createHash('sha256').update(bytes).digest('hex'),
    );
    expect(partners?.sizeBytes).toBe(String(bytes.length));
    expect(partners?.encoding).toBe('windows-1252');
    const invoices = (await storedFiles()).find(
      (file) => file.name === 'invoices.csv',
    );
    expect(invoices?.encoding).toBe('utf-8');
  });

  it('stores each row as it arrived, with the line it stands on', async () => {
    await land();

    const rows = await storedRows('invoices.csv');
    expect(rows.map((row) => [row.lineNo, row.raw])).toEqual([
      [2, INVOICES[1]],
      [3, INVOICES[2]],
      [4, INVOICES[3]],
    ]);
    expect(rows.every((row) => row.outcome === null)).toBe(true);
    expect(rows[0].rowHash).toBe(
      createHash('sha256').update(INVOICES[1]).digest('hex'),
    );
  });

  it('stores the values of each row by column name, split once at landing', async () => {
    await land();

    const invoices = await storedRows('invoices.csv');
    expect(invoices[0].fields).toMatchObject({
      Rechnungsnr: 'RE-2026-00001',
      Brutto: '1.190,00',
      Status: 'open',
    });
    const bank = await storedRows('bank_transactions.json');
    expect(bank[0].fields).toEqual(JSON.parse(BANK).transactions[0]);
  });

  it('stores no values for a row that could not be split', async () => {
    files.write(
      'chart_of_accounts.csv',
      'account,name,type\r\n1200,Forderungen\r\n',
    );
    await land();

    const rows = await storedRows('chart_of_accounts.csv');
    expect(rows[0].fields).toBeNull();
  });

  it('keeps the umlauts of the file that is not UTF-8', async () => {
    await land();

    const rows = await storedRows('partners.csv');
    expect(rows.map((row) => row.raw)).toEqual([PARTNERS[1], PARTNERS[2]]);
  });

  it('stores each bank transaction with its starting line and its own text', async () => {
    await land();

    const rows = await storedRows('bank_transactions.json');
    const expected = JSON.parse(BANK).transactions;
    expect(rows.map((row) => JSON.parse(row.raw))).toEqual(expected);
    // Layout of the file: "{" on line 1, three fields, then "[" on line 4;
    // each transaction is 10 lines long.
    expect(rows.map((row) => row.lineNo)).toEqual([5, 15]);
  });

  it('changes nothing when the same export is landed again', async () => {
    await land();

    const again = await land();

    expect(again).toEqual({ files: 0, rows: 0, filesAlreadyLanded: 5 });
    expect((await storedFiles()).length).toBe(5);
    expect(await rowCount()).toBe(10);
  });

  it('recognises a file by its content, not its name', async () => {
    await land();
    await finishBaseRun();
    // The delta file, byte for byte a copy of invoices.csv.
    files.write(
      'invoices_delta_2026-10-31.csv',
      readFileSync(join(files.dir, 'invoices.csv')),
    );

    const delta = await land('delta-2026-10-31');

    expect(delta).toEqual({ files: 0, rows: 0, filesAlreadyLanded: 1 });
  });

  it('lands a later export as its own batch, with only its own file', async () => {
    await land();
    await finishBaseRun();
    files.write('invoices_delta_2026-10-31.csv', deltaCsv());

    const delta = await land('delta-2026-10-31');

    expect(delta).toEqual({ files: 1, rows: 2, filesAlreadyLanded: 0 });
    expect((await storedRows('invoices_delta_2026-10-31.csv')).length).toBe(2);
    expect(await rowCount()).toBe(12);
  });

  it('lands a file again when its content has changed', async () => {
    await land();
    files.write(
      'fx_rates.csv',
      'date,currency,rate\r\n2026-03-17,USD,1.0900\r\n2026-03-18,USD,1.0910\r\n',
    );

    const again = await land();

    expect(again).toEqual({ files: 1, rows: 2, filesAlreadyLanded: 4 });
    expect((await storedFiles()).length).toBe(6);
  });

  it('lands a row with the wrong number of fields like any other', async () => {
    files.write(
      'chart_of_accounts.csv',
      'account,name,type\r\n1200,Forderungen\r\n1800,Bank,asset\r\n',
    );

    await land();

    const rows = await storedRows('chart_of_accounts.csv');
    expect(rows.map((row) => [row.lineNo, row.raw])).toEqual([
      [2, '1200,Forderungen'],
      [3, '1800,Bank,asset'],
    ]);
  });

  describe('a file that cannot be used fails the stage before anything is written', () => {
    async function expectFailure(code: string, message: RegExp | string) {
      const attempt = land();
      await expect(attempt).rejects.toBeInstanceOf(StageFailure);
      await expect(land()).rejects.toMatchObject({ code });
      await expect(land()).rejects.toThrow(message);
      expect(await storedFiles()).toEqual([]);
      expect(await rowCount()).toBe(0);
    }

    it('a file of the first export is missing', async () => {
      rmSync(join(files.dir, 'partners.csv'));
      rmSync(join(files.dir, 'fx_rates.csv'));

      await expectFailure(
        'missing_files',
        'The export is incomplete. Missing: partners.csv, fx_rates.csv.',
      );
    });

    it('a required column is missing', async () => {
      files.write(
        'invoices.csv',
        INVOICES.map((line) => line.replace('Brutto', 'Gross')).join('\r\n'),
      );

      await expectFailure(
        'missing_columns',
        'invoices.csv lacks the column Brutto.',
      );
    });

    it('several required columns are missing', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');

      await expectFailure(
        'missing_columns',
        'fx_rates.csv lacks the columns date, rate.',
      );
    });

    it('a file has no header, and its first row is not quoted back', async () => {
      files.write('partners.csv', Buffer.from(PARTNERS[1] + '\r\n', 'latin1'));

      await expectFailure('missing_columns', /partners\.csv lacks the columns/);
      await expect(land()).rejects.not.toThrow(/Prüfstand|test\.example/);
    });

    it('a file is empty', async () => {
      files.write('chart_of_accounts.csv', '');

      await expectFailure(
        'empty_file',
        'chart_of_accounts.csv could not be read: no header line.',
      );
    });

    it('a file cannot be split into rows', async () => {
      files.write('fx_rates.csv', 'date,currency,rate\r\n"2026-03-17,USD\r\n');

      await expectFailure('unreadable', /fx_rates\.csv could not be read/);
    });

    it('the bank file is not JSON', async () => {
      files.write('bank_transactions.json', BANK.slice(0, -3));

      await expectFailure(
        'not_json',
        /^bank_transactions\.json could not be read as a bank statement: it is not valid JSON\.$/,
      );
    });

    it('the bank file is JSON of another shape', async () => {
      files.write('bank_transactions.json', '{"payments": []}');

      await expectFailure(
        'unexpected_shape',
        /bank_transactions\.json could not be read as a bank statement/,
      );
    });
  });

  it('does not start the next export while the first is unfinished', async () => {
    await land();
    files.write('invoices_delta_2026-10-31.csv', deltaCsv());

    await expect(land('delta-2026-10-31')).rejects.toThrow(/Validation error/i);
    expect(await rowCount()).toBe(10);
  });

  it('fails when the batch has no file in the folder', async () => {
    await land();
    await finishBaseRun();

    await expect(land('delta-2026-10-31')).rejects.toMatchObject({
      code: 'unknown_batch',
      message: 'The export folder has no files for delta-2026-10-31.',
    });
  });

  it('fails when the export folder does not exist', async () => {
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');

    const attempt = landBatch(
      db.sequelize,
      tenantId,
      run.id,
      join(files.dir, 'nowhere'),
      'base',
    );

    await expect(attempt).rejects.toMatchObject({
      code: 'export_folder_missing',
    });
  });

  it('writes a file completely or not at all', async () => {
    // Two rows of the same file on the same line cannot both be stored:
    // the second insert fails, and the file's transaction is rolled back.
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
    const before = await rowCount();
    const conflict = withTenant(db.sequelize, tenantId, async (transaction) => {
      const file = await SourceFile.create(
        {
          tenantId,
          runId: run.id,
          name: 'x.csv',
          kind: 'fx_rates',
          sha256: 'c'.repeat(64),
          sizeBytes: '1',
          encoding: 'utf-8',
          rowCount: 2,
        },
        { transaction },
      );
      const row = {
        tenantId,
        sourceFileId: file.id,
        lineNo: 2,
        raw: 'a',
        rowHash: 'd'.repeat(64),
      };
      await RawRecord.bulkCreate([row, row], { transaction });
    });

    await expect(conflict).rejects.toThrow(/raw_record_line_unique/);
    expect((await storedFiles()).length).toBe(5);
    expect(await rowCount()).toBe(before);
  });

  describe('as a recorded stage of a run', () => {
    async function landAsStage() {
      const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
      const counts = await runStage(
        db.sequelize,
        tenantId,
        run.id,
        'land',
        () => landBatch(db.sequelize, tenantId, run.id, files.dir, 'base'),
      );
      return { run, counts };
    }

    function stageRow(runId: string) {
      return withTenant(db.sequelize, tenantId, (transaction) =>
        RunStage.findOne({ where: { runId, stage: 'land' }, transaction }),
      );
    }

    it('finds the same run when the batch is started again', async () => {
      const first = await findOrCreateRun(db.sequelize, tenantId, 'base');
      const second = await findOrCreateRun(db.sequelize, tenantId, 'base');

      expect(second.id).toBe(first.id);
      expect(first.status).toBe('running');
      expect(first.startedAt).toBeInstanceOf(Date);
    });

    it('records the stage as done, with its counts and times', async () => {
      const { run, counts } = await landAsStage();

      const row = await stageRow(run.id);
      expect(counts).toEqual({ files: 5, rows: 10, filesAlreadyLanded: 0 });
      expect(row?.status).toBe('done');
      expect(row?.counts).toEqual(counts);
      expect(row?.error).toBeNull();
      expect(row?.startedAt).toBeInstanceOf(Date);
      expect(row?.finishedAt).toBeInstanceOf(Date);
    });

    it('does not run a stage that is already done, and returns its counts', async () => {
      const { run, counts } = await landAsStage();
      const work = vi.fn();

      const again = await runStage(
        db.sequelize,
        tenantId,
        run.id,
        'land',
        work,
      );

      expect(work).not.toHaveBeenCalled();
      expect(again).toEqual(counts);
    });

    it('records a failed stage with a reason the finance lead can read', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');

      await expect(landAsStage()).rejects.toBeInstanceOf(StageFailure);

      const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
      const row = await stageRow(run.id);
      expect(row?.status).toBe('failed');
      expect(row?.error).toBe('fx_rates.csv lacks the columns date, rate.');
      expect(row?.finishedAt).toBeInstanceOf(Date);
      expect(await rowCount()).toBe(0);
    });

    it('runs a failed stage again once the file is fixed', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');
      await expect(landAsStage()).rejects.toBeInstanceOf(StageFailure);
      files.write(
        'fx_rates.csv',
        'date,currency,rate\r\n2026-03-17,USD,1.09\r\n',
      );

      const { run, counts } = await landAsStage();

      const row = await stageRow(run.id);
      expect(counts).toEqual({ files: 5, rows: 10, filesAlreadyLanded: 0 });
      expect(row?.status).toBe('done');
      expect(row?.error).toBeNull();
    });
  });
});
