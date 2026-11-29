/**
 * The `load <batch>` command: queues the load of one export batch from the
 * command line. Sits in the jobs layer, on the queueing side; the worker
 * process does the loading.
 */
import type { Sequelize } from 'sequelize';
import { ensureTenant } from '../db/tenant.js';
import type { LoadsService } from './loads.service.js';

/**
 * Names the one customer of this installation, until the interface has
 * sign-in.
 *
 * @returns The tenant's slug and display name, from `TENANT_SLUG` and
 * `TENANT_NAME` or their defaults.
 */
export function tenantFrom(env: NodeJS.ProcessEnv): {
  slug: string;
  name: string;
} {
  return {
    slug: env.TENANT_SLUG ?? 'nordlicht',
    name: env.TENANT_NAME ?? 'Nordlicht Werkzeuge GmbH',
  };
}

/**
 * Queues the load of one export batch for the installation's customer, as
 * `node dist/src/main load <batch>` does. The worker does the loading.
 *
 * @param batch The batch name from the command line: `base` or
 * `delta-YYYY-MM-DD`. `undefined` when none was given.
 * @param print Receives each line meant for the person at the terminal.
 * @returns The exit code: 0 when the load is queued or was already queued or
 * running, 1 when the batch name is missing or not a batch name.
 */
export async function queueLoad(
  sequelize: Sequelize,
  loads: LoadsService,
  batch: string | undefined,
  env: NodeJS.ProcessEnv,
  print: (line: string) => void,
): Promise<number> {
  if (batch === undefined) {
    print('Usage: load <batch>, for example: load base');
    return 1;
  }
  const { slug, name } = tenantFrom(env);
  const tenantId = await ensureTenant(sequelize, slug, name);
  try {
    const started = await loads.start(tenantId, batch);
    print(
      started.queued
        ? `Queued the load of ${batch}.`
        : `The load of ${batch} is already queued or running.`,
    );
    return 0;
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    print(`"${batch}" is not a batch. Use base, or delta-YYYY-MM-DD.`);
    return 1;
  }
}
