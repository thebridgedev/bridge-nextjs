import { expect, test, type Page } from '@playwright/test';

/**
 * TBP-741, TBP-1190: the Next.js app built from the packed package starts, and works as a developer's app would. A
 * broken component, a missing file in the package, a route guard that lets a signed-out visitor in, a second copy of
 * auth-core or a server check that differs between Node and the edge fails one of these.
 */
const FAKE_BRIDGE = `http://localhost:${process.env.FAKE_BRIDGE_PORT ?? '4799'}`;

// Opens a page and waits until it says it is ready (html[data-ready]), never for a time. Collects page errors,
// auth-core's warning about a second copy of itself, and React's hydration errors (a server-rendered sign-in page must
// hydrate as it was rendered: bridge-react 1.0.0-alpha.4 and alpha.5, TBP-1340).
async function open(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    const text = message.text();
    if (text.includes('[bridge-auth-core] Loaded')) errors.push(text);
    if (/hydrat|didn't match|did not match/i.test(text)) errors.push(text);
  });
  await page.goto(path);
  await expect(page.locator('html[data-ready]')).toBeAttached();
  return errors;
}

test.describe('@TBP-1190 the Next.js app from the packed package', () => {
  test('the sign-in page renders its form', async ({ page }) => {
    const errors = await open(page, '/auth/sign-in');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.locator('form button[type="submit"]').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  // The server sign-in session: the middleware / proxy sends a signed-out visitor from a protected page to sign-in
  // before the page renders, so neither its HTML nor its RSC payload reaches them.
  test('a protected page sends a signed-out visitor to sign-in on the server, before it renders', async ({ page }) => {
    const answer = await page.request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
    expect(answer.status()).toBe(307);
    const to = new URL(answer.headers()['location'] ?? '', 'http://app');
    expect(`${to.pathname}${to.search}`).toBe('/auth/sign-in?redirectUri=%2Faccount');
    expect(await answer.text()).not.toContain('data-testid="account"');
    const errors = await open(page, '/account');
    await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=%2Faccount/);
    await expect(page.getByTestId('account')).toHaveCount(0);
    await expect(page.locator('input[type="email"]')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('one view of the sign-in page starts one sign-in on the server', async ({ page }) => {
    const starts: number[] = [];
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/auth/session/start') starts.push(response.status());
    });
    await open(page, '/auth/sign-in');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect.poll(() => starts.length).toBe(1);
    expect(starts).toEqual([200]);
  });

  test('a public page shows at once, rendered on the server', async ({ page }) => {
    const html = await (await page.request.get('/')).text();
    expect(html).toContain('data-testid="home"');
    const errors = await open(page, '/');
    await expect(page.getByTestId('home')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('auth-core loads once in the page', async ({ page }) => {
    const errors = await open(page, '/auth/sign-in');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    const copies = await page.evaluate(() => (globalThis as Record<symbol, { count: number } | undefined>)[Symbol.for('@nebulr-group/bridge-auth-core.instances')]?.count ?? 0);
    expect(copies).toBe(1);
    expect(errors).toEqual([]);
  });

  test("hosted mode: sign-in goes to the page the issuer's metadata names, never a fixed address", async ({ page }) => {
    const metadata = await (await page.request.get(`${FAKE_BRIDGE}/identity-access/apps/app-hosted/.well-known/openid-configuration`)).json();
    const named = String(metadata.bridge_endpoints?.['2']?.sign_in_page ?? '');
    expect(named.startsWith(FAKE_BRIDGE)).toBe(true);
    await page.goto('/hosted/account');
    await page.waitForURL((url) => url.href.startsWith(named));
    expect(new URL(page.url()).searchParams.get('request')).toBeTruthy();
    await expect(page.getByTestId('hosted-page')).toBeVisible();
  });

  test('route handlers on Node and on the edge give the same answers; the middleware / proxy gates its paths', async ({ request }) => {
    const answers: Record<string, { status: number; body: unknown; auth: string | undefined }> = {};
    for (const path of ['/api/node/me', '/api/edge/me', '/api/node/open', '/api/edge/open']) {
      const answer = await request.get(path);
      answers[path] = { status: answer.status(), body: await answer.json(), auth: answer.headers()['www-authenticate'] };
    }
    expect(answers['/api/node/me']).toEqual({
      status: 401,
      body: { statusCode: 401, error: 'Unauthorized', message: 'This endpoint needs a credential: Authorization: Bearer <token>, or x-api-key.' },
      auth: 'Bearer',
    });
    expect(answers['/api/edge/me']).toEqual(answers['/api/node/me']);
    expect(answers['/api/node/open']).toEqual({ status: 200, body: { caller: null }, auth: undefined });
    expect(answers['/api/edge/open']).toEqual(answers['/api/node/open']);
    // A key Bridge does not know: both runtimes refuse it the same way (never yes).
    const node = await request.get('/api/node/me', { headers: { 'x-api-key': 'not-a-key' } });
    const edge = await request.get('/api/edge/me', { headers: { 'x-api-key': 'not-a-key' } });
    expect([401, 503]).toContain(node.status());
    expect(edge.status()).toBe(node.status());
    expect(await edge.json()).toEqual(await node.json());
    // The middleware (15) or proxy (16): refuses a path no rule opens (a call, never a redirect), lets an open one through.
    const refused = await request.get('/api/mw/secret');
    expect(refused.status()).toBe(401);
    expect(await refused.json()).toEqual(answers['/api/node/me']!.body);
    const open = await request.get('/api/mw/open');
    expect(open.status()).toBe(200);
    expect(await open.json()).toEqual({ ran: true });
  });
});
