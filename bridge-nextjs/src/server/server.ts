import { createBridgeServer as createAuthCoreServer, type BridgeServer, type BridgeServerOptions, type ServerSessionOptions } from '@nebulr-group/bridge-auth-core/server';
import { VERSION } from '../version.js';

/** What this package says it is in `Bridge-Client` (auth-core adds its own name after it). */
export const PACKAGE = { name: 'bridge-nextjs', version: VERSION } as const;

/** The variables of the process the server runs in. Read when asked, never when a module loads (Next.js reads them at run time on Node and on the edge). */
export function processEnv(): Record<string, string | undefined> {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
}

/** Whether `next build` is running (it sets `NEXT_PHASE`): a build never needs the app key. */
export function building(env: Record<string, string | undefined> = processEnv()): boolean {
  return env['NEXT_PHASE'] === 'phase-production-build';
}

/**
 * Why the server will not start without the session secret (server session design Q2, Q5): a Next.js app renders pages
 * on the server, so its server signs people in itself and seals their session in two cookies with the app's own secret.
 */
export const NO_SESSION_SECRET =
  '[bridge] bridge-nextjs has no session secret: set BRIDGE_SESSION_SECRET in the environment `next start` (or `next dev`) ' +
  "runs with, or pass `session: { secret: [...] }` to register() and bridgeMiddleware(). It is the app's own secret that " +
  'seals the sign-in cookies (at least 32 characters, for example 32 random bytes in base64), separate from the app key, ' +
  'kept in the server\'s secrets (never a NEXT_PUBLIC_ variable). Next.js reads it when the server starts, never at `next build`. ' +
  'An app with no pages on this server (route handlers only) can turn the session off: `session: false`.';

/** The server session's settings, when they are not given: the secret from BRIDGE_SESSION_SECRET (comma-separated, newest first). */
export function sessionSettings(given: ServerSessionOptions | false | undefined, env: Record<string, string | undefined>): ServerSessionOptions | null | 'missing' {
  if (given === false) return null;
  if (given !== undefined) return given;
  const secrets = (env['BRIDGE_SESSION_SECRET'] ?? '').split(',').map((each) => each.trim()).filter((each) => each !== '');
  return secrets.length === 0 ? 'missing' : { secret: secrets };
}

/** The server's settings as `register` and `createBridgeServer` take them: auth-core's, with `session: false` to turn the session off. */
export type ServerOptions = Partial<Omit<BridgeServerOptions, 'session'>> & { readonly session?: ServerSessionOptions | false };

interface Made {
  readonly issuer: string;
  readonly appKey: string;
  readonly fetch?: BridgeServerOptions['fetch'];
}

/** What `createBridgeServer` was given, for the parts of this package that need the app key (the management client). */
const given = new WeakMap<object, Made>();

/** The issuer, app key and fetch a server was made with, when it was made by this package's `createBridgeServer`. */
export function serverOptionsOf(server: object): Made | undefined {
  return given.get(server);
}

/** Why the server will not start without the app key, and the fix (TBP-1288). */
export const NO_APP_KEY =
  '[bridge] bridge-nextjs has no app key: set BRIDGE_APP_KEY in the environment `next start` (or `next dev`) runs with, ' +
  "or pass `appKey` to register(). Bridge serves the app's revocation list to the app's own key only, so without it no " +
  'token can be checked. Next.js reads it when the server starts, never at `next build` (keep it out of NEXT_PUBLIC_ ' +
  "variables: those are written into the pages). Create one with `bridge key create` or on the dashboard's Keys page.";

export const NO_ISSUER =
  "[bridge] bridge-nextjs has no issuer: set BRIDGE_ISSUER (or NEXT_PUBLIC_BRIDGE_ISSUER), or pass `issuer` to register(). It is the app's issuer, as <BridgeBootstrap issuer> takes it.";

/**
 * The auth-core server for a Next.js app: auth-core's `createBridgeServer`, with the settings not given read from the
 * environment when it is called (`BRIDGE_ISSUER`, else `NEXT_PUBLIC_BRIDGE_ISSUER`; `BRIDGE_APP_KEY`), and this package
 * named to Bridge in `Bridge-Client`.
 *
 * Throws without the app key (a blank one counts as none): Bridge serves the app's revocation list to the app's own key
 * only, so a server without it could check no token. Throws without the session secret too (`BRIDGE_SESSION_SECRET`,
 * or `session: { secret }`), unless `session: false`: the server sign-in session is on by default. While `next build`
 * runs it never throws.
 */
export function createBridgeServer(options: ServerOptions = {}, env: Record<string, string | undefined> = processEnv()): BridgeServer {
  const issuer = (options.issuer ?? env['BRIDGE_ISSUER'] ?? env['NEXT_PUBLIC_BRIDGE_ISSUER'] ?? '').trim();
  if (issuer === '') throw new Error(NO_ISSUER);
  // An app key given as '' or spaces is missing too: never let a blank value through as "no key, check nothing".
  const appKey = (options.appKey ?? env['BRIDGE_APP_KEY'] ?? '').trim();
  if (appKey === '' && !building(env)) throw new Error(NO_APP_KEY);
  // The server sign-in session is on unless turned off (Q5). While `next build` runs no secret is there: none is made.
  const session = building(env) ? null : sessionSettings(options.session, env);
  if (session === 'missing') throw new Error(NO_SESSION_SECRET);
  const { session: _given, ...rest } = options;
  const server = createAuthCoreServer({
    ...rest,
    issuer,
    ...(appKey === '' ? {} : { appKey }),
    ...(session === null ? {} : { session }),
    // auth-core names bridge-nextjs, then itself, in Bridge-Client on every request to Bridge that carries a credential,
    // so the app's command center lists this server without anyone signing in. Information only.
    packages: [PACKAGE, ...(options.packages ?? []).filter((each) => each.name !== PACKAGE.name)],
  });
  // A failed first start is retried by auth-core; never an unhandled rejection.
  server.ready.catch(() => undefined);
  given.set(server, { issuer, appKey, ...(options.fetch === undefined ? {} : { fetch: options.fetch }) });
  return server;
}
