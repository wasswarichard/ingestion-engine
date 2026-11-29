import { defineConfig } from 'vitest/config';

// The tests Stryker runs for every mutant: the pure rules only. They need
// no database, so a mutant is judged in milliseconds.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/core/**/*.spec.ts'],
  },
});
