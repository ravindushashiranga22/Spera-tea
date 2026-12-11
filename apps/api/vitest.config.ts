import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // First run downloads a MongoDB binary; replica-set start-up can take a while on CI.
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
