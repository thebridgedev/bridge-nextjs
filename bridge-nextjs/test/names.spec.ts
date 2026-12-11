import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as react from '@nebulr-group/bridge-react';
import { describe, expect, it } from 'vitest';
import * as client from '../src/index.js';
import * as server from '../src/server/index.js';
import { bridgeOn } from '../src/server/bridge.js';

/**
 * The export test (TBP-840): every value bridge-nextjs exports, by name. The names come from the naming table: section
 * 1's React / Next.js column (`<BridgeBootstrap>`, `<BridgeAuthRoutes>`, `useFlag`, … as bridge-react; on the server
 * `bridge.require(request, { accept, featureFlag, public })` + `withBridge`, `flags.forRequest / forVisitor /
 * forWorkspace`, `management`, `verifyWebhook`), bridge-nestjs's names where the server does the same thing (section
 * 6), and auth-core's re-exported. Names this port proposes for the table (TBP-1190) are marked "proposed".
 */
const SERVER_VALUES = [
  // Setup: Next.js's own start hook name (proposed: register), the app's Bridge (section 1: bridge.require), the route
  // handler wrapper (section 1: withBridge), the middleware / proxy (proposed for Next: bridgeMiddleware, Express's name).
  'register',
  'bridge',
  'withBridge',
  'bridgeMiddleware',
  'createBridgeServer',
  'BRIDGE_DEFAULTS',
  // Refusals as bridge-nestjs (section 6).
  'featureRefusal',
  'unmetFlag',
  // Management client (section 1 and 6).
  'createBridgeManagement',
  'BridgeConflictError',
  // Webhooks (section 1 and 6).
  'verifyWebhook',
  'webhookSignatureHeader',
  'signWebhookPayload',
  'WebhookSignatureError',
  'SIGNATURE_HEADER',
  'EVENT_ID_HEADER',
  'EVENT_TYPE_HEADER',
  'DEFAULT_TOLERANCE_SECONDS',
  // auth-core, re-exported.
  'BridgeError',
  'BridgeRefusal',
  'isBridgeError',
  'FlagSet',
].sort();

/** The members of `bridge`: section 1 (`require`, `flags`, `quota`, `management`) and bridge-nestjs's `BridgeService` methods, as Express has them. */
const MEMBERS = ['server', 'ready', 'require', 'actorOf', 'flags', 'enabled', 'quota', 'count', 'flush', 'verify', 'check', 'status', 'metadata', 'management', 'close'].sort();

describe('names (naming table, TBP-840)', () => {
  it('the server entry exports exactly the values the table names', () => {
    expect(Object.keys(server).sort()).toEqual(SERVER_VALUES);
  });

  it('bridge has the members the table names, and flag reads named as auth-core (D2)', () => {
    const made = bridgeOn(() => ({ flags: {}, ready: Promise.resolve() }) as never, () => ({}));
    expect(Object.keys(made).sort()).toEqual(MEMBERS);
    expect(Object.keys(server.bridge).sort()).toEqual(MEMBERS);
    expect(Object.keys(server.bridge.flags).sort()).toEqual(['forRequest', 'forVisitor', 'forWorkspace']);
  });

  it('the client entry is bridge-react, name for name, with BridgeBootstrap wired to the App Router', () => {
    expect(Object.keys(client).sort()).toEqual(Object.keys(react).sort());
    for (const name of Object.keys(react).filter((each) => each !== 'BridgeBootstrap')) {
      expect((client as Record<string, unknown>)[name], name).toBe((react as Record<string, unknown>)[name]);
    }
    expect(client.BridgeBootstrap).not.toBe(react.BridgeBootstrap);
  });

  it('the table names on the client are there: <BridgeBootstrap>, <BridgeAuthRoutes>, useFlag, <FeatureFlag>, logout, <SignOutButton>, bridgeFetch', () => {
    for (const name of ['BridgeBootstrap', 'BridgeAuthRoutes', 'useFlag', 'FeatureFlag', 'logout', 'SignOutButton', 'bridgeFetch', 'BridgeError', 'isBridgeError']) {
      expect(typeof (client as Record<string, unknown>)[name], name).not.toBe('undefined');
    }
  });

  it('the client entry is a client boundary, with no `export *` (Next.js refuses one there)', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    expect(source.startsWith("'use client';")).toBe(true);
    expect(source).not.toMatch(/^export \*/m);
    expect(readFileSync(join(__dirname, '..', 'src', 'client', 'BridgeBootstrap.tsx'), 'utf8').startsWith("'use client';")).toBe(true);
  });

  it('never says "tenant" (D5)', () => {
    expect([...Object.keys(server), ...Object.keys(client)].filter((name) => /tenant/i.test(name))).toEqual([]);
  });
});

describe('the server entry by runtime (package.json exports)', () => {
  const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { exports: Record<string, Record<string, string>> };
  const server = pkg.exports['./server']!;

  it('the edge (Next.js resolves edge-light, and also browser, for edge code) and Node get the server; only a browser build gets the refusal', () => {
    const order = Object.keys(server);
    for (const runtime of ['edge-light', 'workerd', 'worker', 'node']) {
      expect(server[runtime], runtime).toBe('./dist/server/index.js');
      expect(order.indexOf(runtime), runtime).toBeLessThan(order.indexOf('browser'));
    }
    expect(server['browser']).toBe('./dist/server/browser.js');
  });
});
