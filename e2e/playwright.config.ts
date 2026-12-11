import { defineConfig, devices } from '@playwright/test';

/**
 * The server sign-in session in a real browser (TBP-1190, server session design section 14): the demo (built first with
 * scripts/build-demo.sh and NEXT_PUBLIC_BRIDGE_ISSUER at the local session Bridge) run with `next start` three times,
 * against e2e/harness/session-bridge.ts (auth-core's strict session stand-in, with signed tokens and a signed revocation
 * list, and auth-core's fake issuer for the page's sign-in steps). Chromium.
 *
 *   :3103  the demo (sign-in with the app's own forms)
 *   :3104  the demo with DEMO_HOSTED=true (Bridge's hosted page)
 *   :3105  the demo again: each server allows 10 sign-in starts a minute per address, and every test comes from one
 */
const BRIDGE_PORT = Number(process.env.SESSION_BRIDGE_PORT ?? 4411);
const issuer = `http://localhost:${BRIDGE_PORT}/identity-access/apps/app-acme`;
process.env.SESSION_BRIDGE_URL = `http://localhost:${BRIDGE_PORT}`;
// A secret for this machine's test runs only: the session stand-in issues throwaway tokens.
const env = { BRIDGE_ISSUER: issuer, BRIDGE_APP_KEY: 'app-key-1', BRIDGE_SESSION_SECRET: 'local-e2e-session-secret-not-for-production', NEXT_TELEMETRY_DISABLED: '1' };
const demo = (port: number, extra: Record<string, string> = {}) => ({
  command: `npx next start -p ${port}`,
  cwd: '../demo',
  url: `http://localhost:${port}/`,
  env: { ...env, ...extra },
  reuseExistingServer: true,
  timeout: 120_000,
});

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3103', trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    {
      command: 'bun harness/session-bridge.ts',
      url: `${issuer}/.well-known/openid-configuration`,
      env: { SESSION_BRIDGE_PORT: String(BRIDGE_PORT), SESSION_APP_URL: 'http://localhost:3103', SESSION_HOSTED_APP_URL: 'http://localhost:3104', SESSION_SECOND_APP_URL: 'http://localhost:3105' },
      reuseExistingServer: true,
      timeout: 30_000,
    },
    demo(3103),
    demo(3104, { DEMO_HOSTED: 'true' }),
    demo(3105),
  ],
});
