import { Logger } from '@nestjs/common';
import type { Sequelize } from 'sequelize';
import { RunStage } from '../db/models/index.js';
import type { StageName } from '../db/models/run-stage.model.js';
import { withTenant } from '../db/tenant.js';

export type StageCounts = Record<string, number>;

// A stage failed for a reason the finance lead can act on. The message is
// written for them: it names the file and what is wrong, and contains no
// content of any row.
export class StageFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'StageFailure';
  }
}

const logger = new Logger('Pipeline');

// Runs one stage of a run and records how it went.
//
// The stage's row says pending, running, done or failed, with counts or
// the reason. A stage that is already done is not run again: its recorded
// counts are returned, which is what makes restarting a run safe.
//
// The status is written in transactions of its own, separate from the
// stage's work, so that "failed" is recorded even when the work's own
// transaction has been rolled back.
export async function runStage(
  sequelize: Sequelize,
  tenantId: string,
  runId: string,
  stage: StageName,
  work: () => Promise<StageCounts>,
): Promise<StageCounts> {
  const fields = { runId, stage };

  const existing = await withTenant(
    sequelize,
    tenantId,
    async (transaction) => {
      const [row] = await RunStage.findOrCreate({
        where: { runId, stage },
        defaults: { tenantId, runId, stage, status: 'pending' },
        transaction,
      });
      if (row.status === 'done') {
        return row.counts;
      }
      await row.update(
        {
          status: 'running',
          startedAt: new Date(),
          finishedAt: null,
          error: null,
        },
        { transaction },
      );
      return null;
    },
  );
  if (existing !== null) {
    logger.log('Stage already done', { ...fields, ...existing });
    return existing;
  }

  logger.log('Stage started', fields);
  try {
    const counts = await work();
    await finish(sequelize, tenantId, runId, stage, {
      status: 'done',
      counts,
    });
    logger.log('Stage finished', { ...fields, ...counts });
    return counts;
  } catch (error) {
    const message = (error as Error).message;
    await finish(sequelize, tenantId, runId, stage, {
      status: 'failed',
      error: message,
    });
    logger.error('Stage failed', {
      ...fields,
      code: error instanceof StageFailure ? error.code : 'unexpected',
      // A StageFailure's message is written to be shown; anything else may
      // quote a statement or a value, so only its kind is logged.
      reason: error instanceof StageFailure ? message : (error as Error).name,
    });
    throw error;
  }
}

function finish(
  sequelize: Sequelize,
  tenantId: string,
  runId: string,
  stage: StageName,
  values: { status: 'done' | 'failed'; counts?: StageCounts; error?: string },
): Promise<unknown> {
  return withTenant(sequelize, tenantId, (transaction) =>
    RunStage.update(
      { ...values, finishedAt: new Date() },
      { where: { runId, stage }, transaction },
    ),
  );
}
