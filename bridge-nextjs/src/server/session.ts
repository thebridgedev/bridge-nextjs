/**
 * The server sign-in session in `bridgeMiddleware` (TBP-1190, server session design 9.2 and section 8): what Next.js
 * needs on top of auth-core's `server.session` (TBP-1320). auth-core answers the session routes, opens the session for
 * a request and writes the cookies; this file tells a page load from an API call, decides a page by the same route
 * rules the browser's guard uses, and marks the request it passes on, so a render can tell the middleware ran.
 */
import type { FeatureFlagRequirement, RouteRule } from './options.js';
import { header, type RequestLike } from './request.js';

/**
 * The mark the middleware puts on every request it passes on in session mode. A render that sees the session's cookies
 * without it was not given the session (the middleware's `config.matcher` left the path out), and refuses with
 * `misconfigured` rather than answer as if nobody were signed in. One the browser sends itself is removed first.
 */
export const MIDDLEWARE_MARK = 'x-bridge-middleware';

/** The app's session cookies, as auth-core names them (`__Host-` dropped on http://localhost). */
const SESSION_COOKIE = /(?:^|;\s*)(?:__Host-)?bridge-(?:rt|at)-[0-9a-f]{8}=/;

/** Whether the request carries a Bridge server session's cookies. */
export function hasSessionCookie(request: Pick<RequestLike, 'headers'>): boolean {
  return SESSION_COOKIE.test(header(request, 'cookie') ?? '');
}

/** Whether the request brings a credential of its own (it wins over the cookies). */
export function bringsCredential(request: Pick<RequestLike, 'headers'>): boolean {
  return (header(request, 'authorization') ?? '').trim() !== '' || (header(request, 'x-api-key') ?? '').trim() !== '';
}

export const NOT_MIDDLEWARE =
  "[bridge] This request carries the app's sign-in session, but bridgeMiddleware did not see it: the session's token " +
  'reaches a route handler, server component or server action only through the middleware (Next.js 15 `middleware.ts`, ' +
  "16 `proxy.ts`). Add the path to its `config.matcher` (every page, route handler and the session routes).";

/**
 * Whether a request loads a page: a `GET` or `HEAD` that asks for HTML, or one with the App Router's `RSC` or prefetch
 * header. Next.js 15 and 16 remove those headers (and `_rsc`) before the middleware or proxy runs, so a client-side
 * navigation's data request reaches it as a plain `GET` and is decided as a route: refused with no payload, after which
 * the router loads the page as a document, which is redirected. Anything else (an API call, a server action, an asset)
 * is not a page load.
 */
export function isPageLoad(request: RequestLike): boolean {
  const method = (request.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (header(request, 'rsc') === '1' || header(request, 'next-router-prefetch') !== undefined) return true;
  return (header(request, 'accept') ?? '').includes('text/html');
}

/** The client's address, which sign-in starts are limited by: the first `X-Forwarded-For` entry, else `X-Real-IP`. */
export function clientAddress(request: RequestLike): string | undefined {
  const forwarded = header(request, 'x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  const real = header(request, 'x-real-ip')?.trim();
  return real ? real : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pages, decided as `<BridgeBootstrap>` decides them (bridge-react's guard), before anything renders.

/** Where the sign-in pages are, and the query that carries where to come back to: `<BridgeBootstrap>`'s defaults. */
export const AUTH_BASE = '/auth';
export const RETURN_TO_PARAM = 'redirectUri';
const AFTER_SIGN_IN = '/';

/**
 * The path as the browser's guard matches it: decoded as the router does (`%25` kept, so nothing is decoded twice),
 * without a trailing slash (`/` itself stays).
 */
export function normalizePath(pathname: string): string {
  let path = pathname;
  try {
    path = pathname.split('%25').map(decodeURI).join('%25');
  } catch {
    path = pathname;
  }
  if (path.length > 1 && path.endsWith('/')) path = path.replace(/\/+$/, '') || '/';
  return path;
}

/** A rule's `match` as the browser's guard reads it: `*` is any run of characters. */
function pageMatcher(match: string): RegExp {
  const escaped = match.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`);
}

/** The first rule for a page, as the browser's guard finds it (the method is not a page's). */
export function findPageRule(path: string, rules: readonly RouteRule[]): RouteRule | undefined {
  return rules.find((rule) => pageMatcher(rule.match).test(path));
}

function under(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/**
 * The pages `<BridgeAuthRoutes>` renders under `/auth`, by the last path segment: bridge-react's `AUTH_PAGES` and the
 * other names they answer to (its `AUTH_PAGE_ALIASES`: `login`, `oauth-callback`), as its `authPageAt` reads a path.
 * bridge-react exports them only from its client entry, which the proxy must not load (all of React, on the edge too),
 * so they are listed here; test/auth-pages.spec.ts keeps the list equal to bridge-react's own.
 */
export const AUTH_PAGE_NAMES: readonly string[] = [
  'sign-in',
  'sign-up',
  'verify-email',
  'forgot-password',
  'set-password',
  'invite',
  'workspaces',
  'handoff',
  'magic-link',
  'passkey-setup',
  'email-change',
  'email-revert',
  'callback',
  'profile',
  'security',
  'team',
  'device',
  'phone',
  'login',
  'oauth-callback',
];

/** Whether a path is one of Bridge's own sign-in pages (`/auth/<page>`), as `<BridgeAuthRoutes>` would render it. */
export function isAuthPagePath(path: string): boolean {
  if (!path.startsWith(`${AUTH_BASE}/`)) return false;
  const rest = path.slice(AUTH_BASE.length + 1);
  return !rest.includes('/') && AUTH_PAGE_NAMES.includes(rest);
}

/**
 * A read of one of Bridge's sign-in pages (`isAuthPagePath`), which every visitor may load (`decidePage` allows them).
 * Next.js removes the App Router's headers before the middleware or proxy runs, so the data a sign-in page fetches for
 * itself reaches it as a plain `GET`: with `cacheComponents` and partial prefetching (both on in a fresh Next.js 16.5
 * app) a prerendered page's shell is resumed from the browser that way, and refusing it as a route left the sign-in
 * page empty (TBP-1340). Only those pages: any other path under `/auth` (an app's own route handler) is decided as
 * before. The session's own routes are answered before this.
 */
export function readsSignInPage(request: RequestLike & { readonly url: string }): boolean {
  const method = (request.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  return isAuthPagePath(normalizePath(new URL(request.url).pathname));
}

export function flagsAllow(requirement: FeatureFlagRequirement, enabled: (key: string) => boolean): boolean {
  if (typeof requirement === 'string') return enabled(requirement);
  if ('any' in requirement) return requirement.any.some(enabled);
  return requirement.all.length > 0 && requirement.all.every(enabled);
}

export type PageDecision = { readonly type: 'allow' } | { readonly type: 'redirect'; readonly to: string } | { readonly type: 'forbidden' };

/**
 * Decides a page load by the rules, as the browser's guard does: a page no rule marks `public` (or any page, with
 * `defaultAccess: 'public'`) needs a signed-in person, and a rule's flag must be on. The sign-in pages, and what only
 * the browser can decide (the paywall, which reads the workspace's billing), are left to the page.
 */
export async function decidePage(
  rules: readonly RouteRule[],
  defaultAccess: 'public' | 'protected',
  url: URL,
  signedIn: boolean,
  enabled: () => Promise<(key: string) => boolean>,
): Promise<PageDecision> {
  const path = normalizePath(url.pathname);
  if (under(path, AUTH_BASE)) return { type: 'allow' };
  const rule = findPageRule(path, rules);
  const open = rule?.public ?? defaultAccess === 'public';
  if (!open && !signedIn) {
    const target = `${path}${url.search}`;
    return { type: 'redirect', to: `${AUTH_BASE}/sign-in?${RETURN_TO_PARAM}=${encodeURIComponent(target)}` };
  }
  if (rule?.featureFlag !== undefined && !flagsAllow(rule.featureFlag, await enabled())) {
    const to = rule.redirectTo ?? (signedIn ? AFTER_SIGN_IN : `${AUTH_BASE}/sign-in`);
    return to === path ? { type: 'forbidden' } : { type: 'redirect', to };
  }
  return { type: 'allow' };
}

/** A response with the session's `Set-Cookie` lines added (copied first when its headers cannot change). */
export function withCookieLines(response: Response, lines: readonly string[]): Response {
  if (lines.length === 0) return response;
  try {
    for (const line of lines) response.headers.append('set-cookie', line);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const line of lines) copy.headers.append('set-cookie', line);
    return copy;
  }
}

/**
 * A redirect with an absolute `Location`: Next.js reads a middleware's `Location` as an absolute address (a relative one,
 * such as the callback's `/dashboard`, fails there with `Invalid URL`). Made absolute against the request's address.
 */
export function absoluteLocation(response: Response, base: string): Response {
  const location = response.headers.get('location');
  if (location === null || /^[a-z][a-z0-9+.-]*:/i.test(location)) return response;
  const absolute = new URL(location, base).toString();
  try {
    response.headers.set('location', absolute);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set('location', absolute);
    return copy;
  }
}
