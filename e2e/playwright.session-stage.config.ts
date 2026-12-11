import { defineConfig, devices } from '@playwright/test';

/**
 * The server sign-in session against Bridge's stage (TBP-1190): the demo on :3001 with the "Port demos" app's settings
 * and DEMO_SESSION_BASE=/auth (the app's return is http://localhost:3001/auth/callback). Not run in CI. Build the demo
 * with NEXT_PUBLIC_BRIDGE_ISSUER at the app's issuer, start it (DEMO_HOSTED=true for the hosted flow), then:
 *   STAGE_FLOW=embedded|hosted npx playwright test --config playwright.session-stage.config.ts
 * with DEMO_USER_EMAIL, DEMO_USER_PASSWORD_FILE and BRIDGE_APP_ID. Prints no token, code or password: lengths only.
 */
export default defineConfig({
  testDir: 'session-stage',
  timeout: 120_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: process.env.APP_URL ?? 'http://localhost:3001', trace: 'off', screenshot: 'off', video: 'off' },
});
