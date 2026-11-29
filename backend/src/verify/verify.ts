/**
 * Verify: loads the whole export into a fresh database, checks that the
 * books reconcile, then runs every stage a second time and checks that
 * nothing changed (see D57).
 */
import { randomBytes } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { Sequelize } from 'sequelize-typescript';
import { planExport } from '../core/files/export-files.js';
import { migrateUp } from '../db/migrate.js';
import { sequelizeOptions } from '../db/sequelize.options.js';
import { ensureTenant } from '../db/tenant.js';
import { matchBank } from '../pipeline/bank.js';
import { raiseDecisions } from '../pipeline/decide.js';
import { loadInvoices } from '../pipeline/invoices.js';
import { landBatch } from '../pipeline/land.js';
import { loadMasterData } from '../pipeline/master-data.js';
import { postInvoices } from '../pipeline/post.js';
import { findOrCreateRun } from '../pipeline/run.js';
import { runBatch, type BatchResult } from '../pipeline/run-batch.js';
import { StageFailure } from '../pipeline/stage.js';
import {
  compareSnapshots,
  runChecks,
  snapshot,
  type CheckResult,
} from './checks.js';

/** The result of verifying an export. */
export interface VerifyReport<T = undefined> {
  /** What each stage did, per batch that was loaded. */
  batches: BatchResult[];
  checks: CheckResult[];
  /** True when every check passed. */
  ok: boolean;
  /** What `inspect` read from the loaded books; absent when not loaded. */
  inspected?: T;
}

/** Reads from the loaded books before their database is dropped. */
export type Inspect<T> = (sequelize: Sequelize, tenantId: string) => Promise<T>;

/**
 * Loads the export and checks the books. Uses a database of its own, created
 * for this run and dropped afterwards, also when the run fails. It never
 * touches the application's database.
 *
 * @param serverUrl - A connection to the database server that may create
 *   and drop a database.
 * @param exportDir - The folder that holds the export files.
 * @param inspect - Reads whatever else is wanted from the loaded books,
 *   for the results file. Not called when the export could not be loaded.
 * @param name - The database to create and drop; a random name unless a
 *   caller wants to look for it afterwards. Letters, digits and `_` only.
 * @returns The report. An export that cannot be loaded is reported as one
 *   failed check, not thrown.
 */
export async function verifyExport<T = undefined>(
  serverUrl: string,
  exportDir: string,
  inspect?: Inspect<T>,
  name = `verify_${randomBytes(8).toString('hex')}`,
): Promise<VerifyReport<T>> {
  const server = new Sequelize(serverUrl, { logging: false });
  await server.query(`CREATE DATABASE ${name}`);
  await server.close();
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const sequelize = new Sequelize(url.toString(), sequelizeOptions());

  try {
    return await verifyIn(sequelize, exportDir, inspect);
  } finally {
    await sequelize.close();
    const again = new Sequelize(serverUrl, { logging: false });
    await again.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await again.close();
  }
}

/**
 * Says why a load stopped, for the report.
 *
 * @returns The stage's own reason when the export is at fault. For anything
 *   else only the kind of error: its message may quote a statement or a
 *   value.
 */
export function loadFailure(error: unknown): string {
  return error instanceof StageFailure
    ? error.message
    : `The load stopped because of an unexpected error (${(error as Error).name}). That is a fault in the system, not in the export.`;
}

/**
 * Loads every batch in order, runs the checks, then runs every stage again and
 * compares.
 */
async function verifyIn<T>(
  sequelize: Sequelize,
  exportDir: string,
  inspect: Inspect<T> | undefined,
): Promise<VerifyReport<T>> {
  await migrateUp(sequelize);
  const tenantId = await ensureTenant(sequelize, 'verify', 'Verification');

  const batches: BatchResult[] = [];
  const notLoaded = (detail: string): VerifyReport<T> => ({
    batches,
    checks: [{ name: 'The export can be loaded', ok: false, detail }],
    ok: false,
  });
  let batchNames: string[];
  try {
    batchNames = planExport(await readdir(exportDir)).batches.map(
      (batch) => batch.name,
    );
  } catch {
    return notLoaded(`The export folder ${exportDir} could not be read.`);
  }
  try {
    for (const batch of batchNames) {
      batches.push(await runBatch(sequelize, tenantId, exportDir, batch));
    }
  } catch (error) {
    return notLoaded(loadFailure(error));
  }

  const checks = await runChecks(sequelize);

  // Directly, without the "already done" shortcut of a recorded stage: the
  // stages themselves must find nothing left to do.
  const before = await snapshot(sequelize);
  for (const batch of batchNames) {
    const run = await findOrCreateRun(sequelize, tenantId, batch);
    await landBatch(sequelize, tenantId, run.id, exportDir, batch);
    await loadMasterData(sequelize, tenantId);
    await loadInvoices(sequelize, tenantId);
    await postInvoices(sequelize, tenantId);
    await matchBank(sequelize, tenantId);
    await raiseDecisions(sequelize, tenantId);
  }
  const after = await snapshot(sequelize);
  checks.push(compareSnapshots(before, after));

  const report = { batches, checks, ok: checks.every((check) => check.ok) };
  return inspect === undefined
    ? report
    : { ...report, inspected: await inspect(sequelize, tenantId) };
}
