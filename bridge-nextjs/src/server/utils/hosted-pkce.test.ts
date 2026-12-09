/**
 * TBP-918 — the server-side hosted sign-in carries PKCE: the redirect to the
 * hosted page has an S256 challenge, the verifier waits in an HttpOnly cookie,
 * and the callback sends it with the code.
 */
import { NextRequest } from 'next/server';
import { challengeOf } from '@nebulr-group/bridge-auth-core';
import { clearPkceCookie, isHostedLoginUrl, PKCE_COOKIE, readPkceCookie } from './hosted-pkce';
import { unauthenticatedResponse } from '../middleware/auth-middleware';

const HOSTED = 'https://api.example.test/auth/url/login/app-1?cv_env=bridge&redirect_uri=https%3A%2F%2Fapp.test%2Fauth%2Foauth-callback';

describe('hosted sign-in PKCE (TBP-918)', () => {
  it('tells the hosted page from the app\'s own login route', () => {
    expect(isHostedLoginUrl(HOSTED)).toBe(true);
    expect(isHostedLoginUrl('https://app.test/login?redirectUri=%2Fx')).toBe(false);
    expect(isHostedLoginUrl('not a url')).toBe(false);
  });

  it('redirects to the hosted page with a challenge, and keeps the verifier in an HttpOnly cookie', () => {
    const request = new NextRequest('https://app.test/dashboard', { headers: { accept: 'text/html' } });
    const response = unauthenticatedResponse(request, HOSTED, null);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('state')).toBeTruthy();
    expect(location.searchParams.get('redirect_uri')).toBe('https://app.test/auth/oauth-callback');
    const cookie = response.cookies.get(PKCE_COOKIE);
    expect(cookie?.httpOnly).toBe(true);
    expect(challengeOf(cookie?.value ?? '')).toBe(location.searchParams.get('code_challenge'));
    expect(location.toString()).not.toContain(cookie?.value ?? 'x');
  });

  it('adds nothing on the way to the app\'s own login route', () => {
    const request = new NextRequest('https://app.test/dashboard', { headers: { accept: 'text/html' } });
    const response = unauthenticatedResponse(request, 'https://app.test/login?redirectUri=%2Fdashboard', null);
    expect(response.headers.get('location')).toBe('https://app.test/login?redirectUri=%2Fdashboard');
    expect(response.cookies.get(PKCE_COOKIE)).toBeUndefined();
  });

  it('reads only a well-formed verifier back, and spends it', () => {
    const good = 'a'.repeat(43);
    expect(readPkceCookie(new NextRequest('https://app.test/cb', { headers: { cookie: `${PKCE_COOKIE}=${good}` } }))).toBe(good);
    expect(readPkceCookie(new NextRequest('https://app.test/cb', { headers: { cookie: `${PKCE_COOKIE}=short` } }))).toBeUndefined();
    const request = new NextRequest('https://app.test/dashboard', { headers: { accept: 'text/html' } });
    const response = unauthenticatedResponse(request, HOSTED, null);
    clearPkceCookie(response);
    expect(response.cookies.get(PKCE_COOKIE)?.value).toBe('');
  });
});
