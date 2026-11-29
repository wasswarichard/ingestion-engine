import { defineConfig } from 'vitest/config';

// Coverage is measured over the unit tests and the tests in test/ together,
// because some code (app.setup.ts) is only exercised through HTTP.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts', '**/*.e2e-spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'migrations/**/*.ts'],
      // main.ts only starts the process (listens on a port); everything it
      // configures is in app.setup.ts, which is covered.
      exclude: ['src/**/*.spec.ts', 'src/main.ts'],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
