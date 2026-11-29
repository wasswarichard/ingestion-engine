import { Logger } from '@nestjs/common';
import { createLogger } from '../src/logging/logger.js';
import { migrateUp } from '../src/db/migrate.js';
import { ensureTenant } from '../src/db/tenant.js';
import { landBatch } from '../src/pipeline/land.js';
import { findOrCreateRun } from '../src/pipeline/run.js';
import { runStage } from '../src/pipeline/stage.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

interface Line {
  level: string;
  message: string;
  [field: string]: unknown;
}

describe('what a stage logs', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;
  let runId: string;
  let output: string[];

  function lines(): Line[] {
    return output
      .join('')
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as Line)
      .filter((line) => line.context === 'Pipeline');
  }

  function land() {
    return runStage(db.sequelize, tenantId, runId, 'land', () =>
      landBatch(db.sequelize, tenantId, runId, files.dir, 'base'),
    );
  }

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    runId = (await findOrCreateRun(db.sequelize, tenantId, 'base')).id;
    files = createSyntheticExport();
    output = [];
    const collect = (chunk: string | Uint8Array) => {
      output.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(collect);
    vi.spyOn(process.stderr, 'write').mockImplementation(collect);
    Logger.overrideLogger(createLogger({ LOG_FORMAT: 'json' }));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    Logger.overrideLogger(true);
    files.remove();
    await db.drop();
  });

  it('logs the start and the finish with counts', async () => {
    await land();

    expect(lines()).toMatchObject([
      { level: 'log', message: 'Stage started', runId, stage: 'land' },
      {
        level: 'log',
        message: 'Stage finished',
        runId,
        stage: 'land',
        files: 5,
        rows: 10,
        filesAlreadyLanded: 0,
      },
    ]);
  });

  it('logs that a finished stage was not run again', async () => {
    await land();
    output.length = 0;

    await land();

    expect(lines()).toMatchObject([
      { level: 'log', message: 'Stage already done', stage: 'land', rows: 10 },
    ]);
  });

  it('logs a failure as an error with its code and readable reason', async () => {
    files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');

    await expect(land()).rejects.toThrow();

    expect(lines()).toMatchObject([
      { level: 'log', message: 'Stage started' },
      {
        level: 'error',
        message: 'Stage failed',
        runId,
        stage: 'land',
        code: 'missing_columns',
        reason: 'fx_rates.csv lacks the columns date, rate.',
      },
    ]);
  });

  it('logs only the kind of an unexpected error, not its message', async () => {
    const work = () =>
      Promise.reject(new TypeError('value "Prüfstand Süd GmbH" is wrong'));

    await expect(
      runStage(db.sequelize, tenantId, runId, 'parse', work),
    ).rejects.toThrow(TypeError);

    const failure = lines().find((line) => line.message === 'Stage failed');
    expect(failure).toMatchObject({ code: 'unexpected', reason: 'TypeError' });
    expect(output.join('')).not.toContain('Prüfstand');
  });

  it('writes no content of any row to the log', async () => {
    await land();

    const written = output.join('');
    for (const secret of [
      'Prüfstand',
      'Lieferant',
      'test.example',
      'DE00000000000000000001',
      'RE-2026-00001',
      'TX000001',
      '1.190,00',
    ]) {
      expect(written).not.toContain(secret);
    }
  });
});
