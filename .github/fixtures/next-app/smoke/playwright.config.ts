import { defineConfig, devices } from '@playwright/test';

// The smoke test of the app from the packed package (TBP-741): Chromium, against the started app.
export default defineConfig({
  testDir: '.',
  testMatch: /\.spec\.ts$/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: process.env.APP_URL ?? 'http://localhost:4310', actionTimeout: 10_000, ...devices['Desktop Chrome'] },
});
