import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AUTH_PAGES } from '@nebulr-group/bridge-react';
import { describe, expect, it } from 'vitest';
import { AUTH_BASE, AUTH_PAGE_NAMES, isAuthPagePath } from '../src/server/session.js';

/**
 * TBP-1340: the proxy lets a plain GET through only for Bridge's own sign-in pages, the ones `<BridgeAuthRoutes>`
 * renders. It cannot load bridge-react (its client entry is all of React), so it keeps the names itself; this keeps them
 * equal to bridge-react's: its exported `AUTH_PAGES`, and the routes module `<BridgeAuthRoutes>` decides a path with
 * (`authPageAt`, which also takes the aliases). That module is not in bridge-react's exports, so it is read from the
 * installed package's files, here only.
 */
const require = createRequire(import.meta.url);
const reactRoot = dirname(require.resolve('@nebulr-group/bridge-react/package.json'));
const routes = (await import(pathToFileURL(join(reactRoot, 'dist/core/routes.js')).href)) as {
  AUTH_PAGES: readonly string[];
  AUTH_PAGE_ALIASES: Record<string, string>;
  authPageAt: (path: string, authBase: string) => string | null;
};

describe("the proxy's sign-in pages are <BridgeAuthRoutes>'s (TBP-1340)", () => {
  it("are bridge-react's AUTH_PAGES and the names they answer to, no more and no fewer", () => {
    expect(routes.AUTH_PAGES).toEqual(AUTH_PAGES);
    expect([...AUTH_PAGE_NAMES].sort()).toEqual([...AUTH_PAGES, ...Object.keys(routes.AUTH_PAGE_ALIASES)].sort());
  });

  it('each one is a page <BridgeAuthRoutes> renders at /auth/<name>', () => {
    for (const name of AUTH_PAGE_NAMES) {
      expect(routes.authPageAt(`${AUTH_BASE}/${name}`, AUTH_BASE), name).not.toBeNull();
      expect(isAuthPagePath(`${AUTH_BASE}/${name}`), name).toBe(true);
    }
  });

  it('a path <BridgeAuthRoutes> renders no page for is not one', () => {
    for (const path of ['/auth', '/auth/my-route', '/auth/sign-in/extra', '/auth/session/start', '/auth/sign-inx', '/sign-in', '/authx/sign-in']) {
      expect(isAuthPagePath(path), path).toBe(routes.authPageAt(path, AUTH_BASE) !== null);
      expect(isAuthPagePath(path), path).toBe(false);
    }
  });
});
