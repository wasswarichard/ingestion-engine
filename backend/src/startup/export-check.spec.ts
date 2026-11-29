import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportProblem } from './export-check.js';

const FILES = [
  'chart_of_accounts.csv',
  'partners.csv',
  'fx_rates.csv',
  'invoices.csv',
  'bank_transactions.json',
];
const WHAT_TO_DO =
  'Put the export you received next to docker-compose.yml as the folder "export" and start again.';

describe('exportProblem', () => {
  let dir: string;
  const put = (names: string[]) =>
    names.forEach((name) => writeFileSync(join(dir, name), 'SECRET content'));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'export-check-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('finds nothing wrong with a complete first export, with or without a later one', async () => {
    put(FILES);
    expect(await exportProblem(dir)).toBeNull();

    put(['invoices_delta_2026-10-31.csv', 'README.md']);
    expect(await exportProblem(dir)).toBeNull();
  });

  it('says that the folder does not exist', async () => {
    expect(await exportProblem(join(dir, 'missing'))).toBe(
      `The export folder ${join(dir, 'missing')} does not exist. ${WHAT_TO_DO}`,
    );
  });

  it.each([[[]], [['README.md', 'README.html']], [['.gitkeep']]])(
    'says that nothing was put there for a folder with %j',
    async (names) => {
      put(names);

      expect(await exportProblem(dir)).toBe(
        `The export folder ${dir} holds none of the export's files. ${WHAT_TO_DO}`,
      );
    },
  );

  it('names the files an incomplete export lacks, and nothing of their content', async () => {
    put(
      FILES.filter(
        (name) => name !== 'fx_rates.csv' && name !== 'partners.csv',
      ),
    );

    const problem = await exportProblem(dir);

    expect(problem).toBe(
      `The export in ${dir} is incomplete. Missing: partners.csv, fx_rates.csv. ${WHAT_TO_DO}`,
    );
    expect(problem).not.toContain('SECRET');
  });
});
