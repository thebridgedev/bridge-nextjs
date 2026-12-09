import type { NextRequest, NextResponse } from 'next/server';
import { challengeOf, randomValue } from '@nebulr-group/bridge-auth-core';

/**
 * TBP-918 — PKCE for the server-side hosted sign-in. Bridge 2027 binds the
 * hosted page's code to the device that started the sign-in: the redirect to
 * the hosted page carries an S256 challenge, and the callback route sends the
 * verifier with the code. The verifier lives in a short-lived HttpOnly cookie on
 * the app's own origin, never in a URL. Today's bridge-api ignores both.
 */
export const PKCE_COOKIE = 'bridge_pkce_verifier';
const PKCE_MAX_AGE_SECONDS = 10 * 60;

/** Whether `url` is the hosted sign-in page (`…/url/login/<app>`), not the app's own login route. */
export function isHostedLoginUrl(url: string): boolean {
  try {
    return /\/url\/login\/[^/]+$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * The hosted sign-in URL with a fresh S256 challenge and a state, and the
 * verifier kept on `response` in an HttpOnly cookie.
 */
export function withHostedPkce(loginUrl: string, response: NextResponse, requestUrl: string): string {
  const verifier = randomValue();
  const url = new URL(loginUrl);
  url.searchParams.set('code_challenge', challengeOf(verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  if (!url.searchParams.has('state')) url.searchParams.set('state', randomValue());
  let secure = true;
  try {
    secure = new URL(requestUrl).protocol === 'https:';
  } catch {
    // Unparseable URL — keep the safer default.
  }
  response.cookies.set(PKCE_COOKIE, verifier, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: PKCE_MAX_AGE_SECONDS });
  return url.toString();
}

/** The verifier the redirect kept, if any. */
export function readPkceCookie(request: NextRequest): string | undefined {
  const value = request.cookies.get(PKCE_COOKIE)?.value;
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}

/** Spend it: the callback clears the cookie whether or not the exchange worked. */
export function clearPkceCookie(response: NextResponse): void {
  response.cookies.set(PKCE_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}
