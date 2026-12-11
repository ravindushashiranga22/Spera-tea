import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a throwaway stack (see stack.mjs). Run from the repository root:
 *   npm run e2e
 * Uses the installed Microsoft Edge (no browser download). Set E2E_CHANNEL=chrome to use Chrome instead.
 */
export default defineConfig({
  testDir: './tests',
  // The scenarios share one database and follow one story (a request moving through the shop),
  // so they run in order in a single worker.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]],
  outputDir: '../test-results',
  use: {
    baseURL: 'http://localhost:3000',
    channel: process.env.E2E_CHANNEL ?? 'msedge',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'edge', use: { ...devices['Desktop Edge'], channel: process.env.E2E_CHANNEL ?? 'msedge' } }],
  webServer: {
    command: 'node e2e/stack.mjs',
    cwd: '..',
    url: 'http://127.0.0.1:3999',
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
