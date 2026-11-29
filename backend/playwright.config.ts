/**
 * The browser smoke test: one walk through the built system in a real
 * browser. Run with `npm run smoke` after `npm run build`; it needs the
 * PostgreSQL and Redis of Compose, as the integration tests do.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './smoke',
  testMatch: '*.smoke.ts',
  // One system, one walk: nothing to run side by side.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: './reports/smoke',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
  },
});
