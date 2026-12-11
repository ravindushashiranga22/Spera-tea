import { defineConfig } from 'vitest/config';

/** Performance check (npm run perf -w @spera-tea/api): not part of `npm test`, it seeds a year of data. */
export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    include: ['test/perf/**/*.check.ts'],
    hookTimeout: 300_000,
    testTimeout: 300_000,
  },
});
