import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBridgeServer, NO_APP_KEY } from '../src/server/server.js';
import { bridge, resetForTests } from '../src/server/bridge.js';
import { register } from '../src/server/register.js';
import { ISSUER } from './support/signed-issuer.js';

// TBP-1288 (note 6455): the server refuses to START when the app key is missing or blank, with a clear message, but
// never during `next build`. Next.js reads BRIDGE_APP_KEY at run time on Node and on the edge (never written into the
// build; checked on Next.js 15 and 16), runs instrumentation.ts's `register` once as the server starts, and skips it
// while `next build` runs (NEXT_PHASE=phase-production-build). The fixture app (scripts/consumer-app.sh) starts a real
// `next start` without the key and checks it stops.
const offline = { fetch: (async () => new Response('{}', { status: 503 })) as typeof fetch };
const NAMES = ['BRIDGE_ISSUER', 'NEXT_PUBLIC_BRIDGE_ISSUER', 'BRIDGE_APP_KEY', 'NEXT_PHASE', 'NEXT_RUNTIME'];

function withEnv(values: Record<string, string | undefined>): () => void {
  const before = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  for (const name of NAMES) delete process.env[name];
  for (const [name, value] of Object.entries(values)) if (value !== undefined) process.env[name] = value;
  return () => {
    for (const name of NAMES) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  };
}

describe('the app key at server start', () => {
  let restore: (() => void) | undefined;
  afterEach(() => {
    restore?.();
    restore = undefined;
    resetForTests();
    vi.restoreAllMocks();
  });

  it('importing the package reads no setting and never throws', async () => {
    restore = withEnv({});
    await expect(import('../src/server/index.js')).resolves.toBeDefined();
  });

  it.each([
    ['missing', {}],
    ['empty', { BRIDGE_APP_KEY: '' }],
    ['blank', { BRIDGE_APP_KEY: '   ' }],
  ])('createBridgeServer refuses when the app key is %s', (_how, env) => {
    expect(() => createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, ...env })).toThrow(NO_APP_KEY);
  });

  it('says what to do', () => {
    expect(NO_APP_KEY).toMatch(/^\[bridge\] bridge-nextjs has no app key: set BRIDGE_APP_KEY/);
    expect(NO_APP_KEY).toContain('never at `next build`');
  });

  it('refuses a blank appKey passed in code, even with one in the environment', () => {
    expect(() => createBridgeServer({ ...offline, issuer: ISSUER, appKey: ' ' }, { BRIDGE_APP_KEY: 'from-env' })).toThrow(/has no app key/);
  });

  it('refuses without an issuer, and takes NEXT_PUBLIC_BRIDGE_ISSUER when BRIDGE_ISSUER is not set', async () => {
    expect(() => createBridgeServer(offline, { BRIDGE_APP_KEY: 'key' })).toThrow(/^\[bridge\] bridge-nextjs has no issuer/);
    const server = createBridgeServer(offline, { NEXT_PUBLIC_BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key' });
    expect(server).toBeDefined();
    await server.close();
  });

  it('never refuses while `next build` runs', async () => {
    const server = createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, NEXT_PHASE: 'phase-production-build' });
    expect(server).toBeDefined();
    await server.close();
  });

  it('register() throws the message when the server starts without the key', () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER });
    expect(() => register(offline)).toThrow(NO_APP_KEY);
  });

  it('register() stops the Node server (exit code 1) with the message', () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: '  ', NEXT_RUNTIME: 'nodejs' });
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => register(offline)).toThrow(NO_APP_KEY);
    expect(exit).toHaveBeenCalledWith(1);
    expect(said).toHaveBeenCalledWith(NO_APP_KEY);
  });

  it('register() on the edge throws (a process cannot be stopped there): Next.js then answers every request 500', () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, NEXT_RUNTIME: 'edge' });
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    expect(() => register(offline)).toThrow(NO_APP_KEY);
    expect(exit).not.toHaveBeenCalled();
  });

  it('register() does nothing while `next build` runs, even with no key and no issuer', () => {
    restore = withEnv({ NEXT_PHASE: 'phase-production-build', NEXT_RUNTIME: 'nodejs' });
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    expect(() => register()).not.toThrow();
    expect(exit).not.toHaveBeenCalled();
  });

  it('register() starts with the key read from the environment when it runs, not when imported', async () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'app-key-set-after-import', NEXT_RUNTIME: 'nodejs' });
    expect(() => register(offline)).not.toThrow();
    expect(bridge.server).toBeDefined();
  });

  it('without register, the first use of `bridge` refuses with the same message', () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER });
    expect(() => bridge.server).toThrow(NO_APP_KEY);
  });

  it('the server is made once per process, whichever copy of the module asks (Next.js loads one per layer)', async () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key' });
    const first = bridge.server;
    vi.resetModules();
    const again = (await import('../src/server/bridge.js')).bridge;
    expect(again.server).toBe(first);
  });
});
