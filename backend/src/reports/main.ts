/**
 * The results command: loads the export into a database of its own, reads
 * the reports and writes the results file.
 */
import { writeFile } from 'node:fs/promises';
import { databaseUrl } from '../db/database.config.js';
import { exportDirFrom } from '../verify/main.js';
import { verifyExport } from '../verify/verify.js';
import { openItems } from './open-items.js';
import { quality } from './quality.js';
import { renderResults, type Results } from './results.js';
import { trialBalance } from './trial-balance.js';

/**
 * Writes the results file for the export.
 *
 * @param path Where to write it; without one it is printed.
 * @param print Receives what is said to the person running the command.
 * @returns The exit code: 0 when the export loaded and every check passed.
 */
export async function main(
  env: NodeJS.ProcessEnv,
  path: string | undefined,
  print: (line: string) => void,
): Promise<number> {
  const report = await verifyExport<Results>(
    databaseUrl(),
    exportDirFrom(env),
    async (sequelize, tenantId) => ({
      trialBalance: await trialBalance(sequelize, tenantId),
      openItems: await openItems(sequelize, tenantId),
      quality: await quality(sequelize, tenantId),
    }),
  );
  const text = renderResults(report);
  if (path === undefined) {
    print(text);
  } else {
    await writeFile(path, text, 'utf8');
    print(`Wrote ${path}`);
  }
  return report.ok ? 0 : 1;
}
