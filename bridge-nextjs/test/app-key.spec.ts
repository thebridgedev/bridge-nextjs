import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBridgeServer, NO_APP_KEY, NO_SESSION_SECRET } from '../src/server/server.js';
import { bridge, resetForTests } from '../src/server/bridge.js';
import { register } from '../src/server/register.js';
import { ISSUER } from './support/signed-issuer.js';

// TBP-1288 (note 6455): the server refuses to START when the app key is missing or blank, with a clear message, but
// never during `next build`. Next.js reads BRIDGE_APP_KEY at run time on Node and on the edge (never written into the
// build; checked on Next.js 15 and 16), runs instrumentation.ts's `register` once as the server starts, and skips it
// while `next build` runs (NEXT_PHASE=phase-production-build). The fixture app (scripts/consumer-app.sh) starts a real
// `next start` without the key and checks it stops.
const offline = { fetch: (async () => new Response('{}', { status: 503 })) as typeof fetch };
const NAMES = ['BRIDGE_ISSUER', 'NEXT_PUBLIC_BRIDGE_ISSUER', 'BRIDGE_APP_KEY', 'BRIDGE_SESSION_SECRET', 'NEXT_PHASE', 'NEXT_RUNTIME'];
const SECRET = 'a-session-secret-for-tests-only-0123456789';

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
    const server = createBridgeServer(offline, { NEXT_PUBLIC_BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', BRIDGE_SESSION_SECRET: SECRET });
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
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'app-key-set-after-import', BRIDGE_SESSION_SECRET: SECRET, NEXT_RUNTIME: 'nodejs' });
    expect(() => register(offline)).not.toThrow();
    expect(bridge.server).toBeDefined();
  });

  it('without register, the first use of `bridge` refuses with the same message', () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER });
    expect(() => bridge.server).toThrow(NO_APP_KEY);
  });

  it('the server is made once per process, whichever copy of the module asks (Next.js loads one per layer)', async () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', BRIDGE_SESSION_SECRET: SECRET });
    const first = bridge.server;
    vi.resetModules();
    const again = (await import('../src/server/bridge.js')).bridge;
    expect(again.server).toBe(first);
  });
});

// The server sign-in session is on by default (server session design Q2, Q5): the server refuses to start without the
// app's own session secret, never during `next build`, and reads it from BRIDGE_SESSION_SECRET when it runs.
describe('the session secret at server start', () => {
  let restore: (() => void) | undefined;
  afterEach(() => {
    restore?.();
    restore = undefined;
    resetForTests();
    vi.restoreAllMocks();
  });

  it.each([
    ['missing', {}],
    ['empty', { BRIDGE_SESSION_SECRET: '' }],
    ['blank', { BRIDGE_SESSION_SECRET: ' , ' }],
  ])('createBridgeServer refuses when the session secret is %s, saying what to do', (_how, env) => {
    expect(() => createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', ...env })).toThrow(NO_SESSION_SECRET);
    expect(NO_SESSION_SECRET).toMatch(/^\[bridge\] bridge-nextjs has no session secret: set BRIDGE_SESSION_SECRET/);
  });

  it("refuses a secret auth-core cannot seal with (shorter than 32 characters), with auth-core's message", () => {
    expect(() => createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', BRIDGE_SESSION_SECRET: 'short' })).toThrow(/session mode needs a secret/);
  });

  it('takes a comma-separated list (the newest first), or session: { secret } in code, or session: false', async () => {
    const servers = [
      createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', BRIDGE_SESSION_SECRET: `${SECRET}-new, ${SECRET}` }),
      createBridgeServer({ ...offline, session: { secret: [SECRET] } }, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key' }),
      createBridgeServer({ ...offline, session: false }, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key' }),
    ];
    for (const server of servers) await server.close();
  });

  it('never refuses while `next build` runs', async () => {
    const server = createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', NEXT_PHASE: 'phase-production-build' });
    await server.close();
  });

  it('register() stops the Node server (exit code 1) without it', () => {
    restore = withEnv({ BRIDGE_ISSUER: ISSUER, BRIDGE_APP_KEY: 'key', NEXT_RUNTIME: 'nodejs' });
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => register(offline)).toThrow(NO_SESSION_SECRET);
    expect(exit).toHaveBeenCalledWith(1);
    expect(said).toHaveBeenCalledWith(NO_SESSION_SECRET);
  });
});
