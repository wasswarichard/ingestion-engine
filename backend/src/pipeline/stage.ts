/**
 * Runs one stage of a load and records its status in `run_stage`.
 * All six stages (land, parse, resolve, post, match, decide) go through
 * `runStage`; a stage that is done is skipped, so a failed load can be
 * started again and continues where it stopped.
 */
import { Logger } from '@nestjs/common';
import type { Sequelize } from 'sequelize';
import { RunStage } from '../db/models/index.js';
import type { StageName } from '../db/models/run-stage.model.js';
import { withTenant } from '../db/tenant.js';

/**
 * What a stage reports when it finishes: one number per name, for example
 * rows read, invoices booked or payments held. Stored with the stage's
 * status.
 */
export type StageCounts = Record<string, number>;

/**
 * The load cannot go on because of the export itself: a missing file, a
 * missing column, an earlier export that is not loaded yet. The message is
 * written for the finance lead: it names the file and what is wrong, and
 * contains no content of any row (see D38). `code` is the stable name of
 * the reason, for the log.
 */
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

/**
 * Runs one stage of a load, unless that stage is already done for this run.
 * The status is written in transactions of its own, so "failed" is recorded
 * even when the work was rolled back.
 *
 * @param work - The stage itself; it opens its own transaction.
 * @returns The counts of the stage: those of this call, or the stored ones
 *   when the stage was already done and `work` was not called.
 * @throws Whatever `work` throws (a `StageFailure` for an unusable export),
 *   after the stage is recorded as failed with the message.
 */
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

/** Writes the final status of a stage, in a transaction of its own. */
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
