/**
 * What the finance lead sees of the loads: every batch the export folder
 * holds, and how far its load has come. Reads `import_run` and `run_stage`,
 * which are the record of a load (see D70).
 */
import { readdir } from 'node:fs/promises';
import type { Sequelize } from 'sequelize';
import { planExport } from '../core/files/export-files.js';
import { ImportRun, RunStage } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';

const STAGE_ORDER = ['land', 'parse', 'resolve', 'post', 'match', 'decide'];

/** One stage of a load. */
export interface StageView {
  stage: string;
  status: string;
  /** What the stage counted; empty until it is done. */
  counts: Record<string, number>;
  /** Why it failed, written for the finance lead; null otherwise. */
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** One batch of the export and its load. */
export interface LoadView {
  batch: string;
  /**
   * `not_started` until a load was started; then the run's own status:
   * running, done or failed.
   */
  status: string;
  /** True while a load of this batch waits in the queue or is being tried. */
  queued: boolean;
  /** Why the load failed, written for the finance lead; null otherwise. */
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  stages: StageView[];
}

/**
 * The names of the batches the export folder holds, in the order they
 * must be loaded.
 *
 * @returns Null when the folder cannot be read.
 */
export async function batchesIn(exportDir: string): Promise<string[] | null> {
  try {
    return planExport(await readdir(exportDir)).batches.map(
      (batch) => batch.name,
    );
  } catch {
    return null;
  }
}

/**
 * Lists every batch with the state of its load.
 *
 * @param batches The batches of the export, in loading order.
 * @param isQueued Whether a load of the batch is in the queue right now.
 */
export async function listLoads(
  sequelize: Sequelize,
  tenantId: string,
  batches: string[],
  isQueued: (batch: string) => Promise<boolean>,
): Promise<LoadView[]> {
  const { runs, stages } = await withTenant(
    sequelize,
    tenantId,
    async (transaction) => ({
      runs: await ImportRun.findAll({ transaction }),
      stages: await RunStage.findAll({ transaction }),
    }),
  );
  const views: LoadView[] = [];
  for (const batch of batches) {
    const run = runs.find((candidate) => candidate.batch === batch);
    views.push({
      batch,
      status: run?.status ?? 'not_started',
      queued: await isQueued(batch),
      error: run?.error ?? null,
      startedAt: run?.startedAt ?? null,
      finishedAt: run?.finishedAt ?? null,
      stages: stages
        .filter((stage) => stage.runId === run?.id)
        .sort(
          (a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage),
        )
        .map((stage) => ({
          stage: stage.stage,
          status: stage.status,
          counts: stage.counts,
          error: stage.error,
          startedAt: stage.startedAt,
          finishedAt: stage.finishedAt,
        })),
    });
  }
  return views;
}
