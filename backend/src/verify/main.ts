import { databaseUrl } from '../db/database.config.js';
import { verifyExport } from './verify.js';

// The export folder: EXPORT_DIR, or the folder beside the backend.
export function exportDirFrom(env: NodeJS.ProcessEnv): string {
  return env.EXPORT_DIR ?? '../export';
}

// The command behind `npm run verify`. Prints what was loaded and each
// check, and returns the exit code: 0 when every check passed.
export async function main(
  env: NodeJS.ProcessEnv,
  print: (line: string) => void,
): Promise<number> {
  const exportDir = exportDirFrom(env);
  print(`Verifying the export in ${exportDir}`);
  const report = await verifyExport(databaseUrl(), exportDir);

  for (const batch of report.batches) {
    print('');
    print(`Batch ${batch.batch}`);
    for (const { stage, counts } of batch.stages) {
      const numbers = Object.entries(counts)
        .map(([name, value]) => `${name} ${value}`)
        .join(', ');
      print(`  ${stage.padEnd(8)} ${numbers}`);
    }
  }
  print('');
  print('Checks');
  for (const check of report.checks) {
    print(`  ${check.ok ? 'PASS' : 'FAIL'}  ${check.name}`);
    print(`        ${check.detail}`);
  }
  print('');
  const failed = report.checks.filter((check) => !check.ok).length;
  print(
    report.ok
      ? `Result: all ${report.checks.length} checks passed`
      : `Result: ${failed} of ${report.checks.length} checks FAILED`,
  );
  return report.ok ? 0 : 1;
}
