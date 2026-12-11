import type { BridgeSetup } from './options.js';
import { setUp } from './bridge.js';
import { building, processEnv } from './server.js';

/**
 * Next.js's start hook, for `instrumentation.ts`: makes the app's Bridge as the server starts, so a server without its
 * app key (or issuer) never starts quietly (TBP-1288). Next.js runs it once per server start, on Node and on the edge,
 * and never during `next build` (it is skipped while `NEXT_PHASE` is `phase-production-build`, here too).
 *
 * Without the app key, the message says how to fix it and the Node server stops (exit code 1); on the edge, where a
 * process cannot be stopped, it throws, and Next.js answers every request 500.
 *
 * ```ts
 * // instrumentation.ts
 * export { register } from '@nebulr-group/bridge-nextjs/server';
 * ```
 *
 * With settings of your own: `export function register() { return bridgeRegister({ manageRoute: '/billing' }); }`.
 */
export function register(setup: BridgeSetup = {}): void {
  const env = processEnv();
  if (building(env)) return;
  try {
    setUp(setup);
  } catch (error) {
    const proc = (globalThis as { process?: { exit?: (code: number) => never } }).process;
    if (env['NEXT_RUNTIME'] === 'nodejs' && typeof proc?.exit === 'function') {
      console.error(error instanceof Error ? error.message : String(error));
      proc.exit(1);
    }
    throw error;
  }
}
