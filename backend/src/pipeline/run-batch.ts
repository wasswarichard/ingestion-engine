/**
 * Takes one batch (the files of one export) through the six stages in
 * order: land, parse, resolve, post, match, decide. This is what a load job
 * and verify call.
 */
import { readdir } from 'node:fs/promises';
import type { Sequelize } from 'sequelize';
import { planExport } from '../core/files/export-files.js';
import { ImportRun } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import { matchBank } from './bank.js';
import { raiseDecisions } from './decide.js';
import { loadInvoices } from './invoices.js';
import { landBatch } from './land.js';
import { loadMasterData } from './master-data.js';
import { postInvoices } from './post.js';
import { findOrCreateRun, setRunStatus } from './run.js';
import { runStage, StageFailure, type StageCounts } from './stage.js';

/** What loading one batch did, stage by stage, in the order they ran. */
export interface BatchResult {
  /** The name of the batch. */
  batch: string;
  stages: { stage: string; counts: StageCounts }[];
}

/**
 * The reason stored on a load that stopped for anything but a
 * `StageFailure`. The error's own text may quote a row, so it is not shown.
 */
export const UNEXPECTED_FAILURE =
  'The load stopped because of an unexpected error. Nothing was half-booked; it can be started again.';

/** The tables each stage writes many rows to. */
const WRITTEN_BY = {
  land: ['source_file', 'raw_record'],
  parse: ['account', 'partner', 'fx_rate', 'issue', 'raw_record'],
  resolve: ['invoice', 'invoice_version', 'issue', 'raw_record'],
  post: ['journal_entry', 'journal_line', 'posting_hold'],
  match: [
    'bank_transaction',
    'payment_match',
    'journal_entry',
    'journal_line',
    'posting_hold',
    'raw_record',
  ],
  decide: ['decision'],
};

/**
 * Tells the database how many rows the tables now hold and what is in
 * them. A stage fills tables that were empty a moment ago; without this
 * the next stage's statements can be planned as if they still were, and
 * the database only finds out by itself about a minute later (see D80).
 */
async function refreshStatistics(
  sequelize: Sequelize,
  tables: string[],
): Promise<void> {
  await sequelize.query(`ANALYZE ${tables.join(', ')}`);
}

/**
 * A later export corrects an earlier one, so it is refused until every earlier
 * one is loaded (see D72).
 */
async function requireEarlierBatches(
  sequelize: Sequelize,
  tenantId: string,
  exportDir: string,
  batch: string,
): Promise<void> {
  // A folder that cannot be read is reported by the landing stage.
  const names = await readdir(exportDir).catch(() => []);
  const all = planExport(names).batches.map((item) => item.name);
  const earlier = all.slice(0, Math.max(all.indexOf(batch), 0));
  const done = await withTenant(sequelize, tenantId, (transaction) =>
    ImportRun.findAll({ where: { status: 'done' }, transaction }),
  );
  const loaded = new Set(done.map((run) => run.batch));
  const missing = earlier.filter((name) => !loaded.has(name));
  if (missing.length > 0) {
    throw new StageFailure(
      'earlier_batch_not_loaded',
      `${batch} can only be loaded after ${missing.join(', ')}.`,
    );
  }
}

/**
 * Loads one batch of the export into the books. A stage that is already
 * done is skipped, so calling this again after a failure continues at the
 * stage that failed. The run ends as done, or as failed with a reason for
 * the finance lead.
 *
 * @param exportDir - The folder that holds the export files.
 * @param batch - The name of the batch, as `planExport` gives it.
 * @returns The counts of each stage; for a stage done earlier, the counts
 *   stored then.
 * @throws StageFailure when the export cannot be used or an earlier batch is
 *   not loaded yet. Trying again does not help until the export is fixed.
 *   Any other error is passed on unchanged and can be tried again.
 */
export async function runBatch(
  sequelize: Sequelize,
  tenantId: string,
  exportDir: string,
  batch: string,
): Promise<BatchResult> {
  const run = await findOrCreateRun(sequelize, tenantId, batch);
  // A finished run is only read: its stages return their stored counts.
  // Marking it running again would hide it from a later batch that waits
  // for it.
  const finished = run.status === 'done';
  if (!finished) {
    await setRunStatus(sequelize, tenantId, run.id, 'running');
  }

  const steps: [
    'land' | 'parse' | 'resolve' | 'post' | 'match' | 'decide',
    () => Promise<StageCounts>,
  ][] = [
    ['land', () => landBatch(sequelize, tenantId, run.id, exportDir, batch)],
    ['parse', () => loadMasterData(sequelize, tenantId)],
    ['resolve', () => loadInvoices(sequelize, tenantId)],
    ['post', () => postInvoices(sequelize, tenantId)],
    ['match', () => matchBank(sequelize, tenantId)],
    ['decide', () => raiseDecisions(sequelize, tenantId)],
  ];
  const stages: BatchResult['stages'] = [];
  try {
    if (!finished) {
      await requireEarlierBatches(sequelize, tenantId, exportDir, batch);
    }
    for (const [stage, work] of steps) {
      const counts = await runStage(sequelize, tenantId, run.id, stage, work);
      stages.push({ stage, counts });
      if (!finished) {
        await refreshStatistics(sequelize, WRITTEN_BY[stage]);
      }
    }
  } catch (error) {
    const message =
      error instanceof StageFailure ? error.message : UNEXPECTED_FAILURE;
    await setRunStatus(sequelize, tenantId, run.id, 'failed', message);
    throw error;
  }
  if (!finished) {
    await setRunStatus(sequelize, tenantId, run.id, 'done');
  }
  return { batch, stages };
}
