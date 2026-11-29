import type { Sequelize } from 'sequelize';
import { ensureTenant } from '../db/tenant.js';
import type { LoadsService } from './loads.service.js';

// The one customer of this installation, until the interface has sign-in.
export function tenantFrom(env: NodeJS.ProcessEnv): {
  slug: string;
  name: string;
} {
  return {
    slug: env.TENANT_SLUG ?? 'nordlicht',
    name: env.TENANT_NAME ?? 'Nordlicht Werkzeuge GmbH',
  };
}

// `node dist/src/main load <batch>`: queues a load and returns the exit
// code. The worker does the loading.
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
