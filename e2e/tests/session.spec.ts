/**
 * The server sign-in session in a real browser (TBP-1190, server session design section 14), on the Next.js demo: the
 * proxy holds the session, pages render on the server for the signed-in person, and the page takes 5-minute tokens.
 * Ported from bridge-svelte's e2e/playwright/tests/session/session.spec.ts; test 2 (the RSC payload) is Next.js's own.
 * Test 10 (Next.js 15 middleware on the edge, 16 proxy on Node) runs in scripts/consumer-app.sh on both majors.
 */
import { createHash } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const BRIDGE = process.env.SESSION_BRIDGE_URL ?? 'http://localhost:4411';
const HOSTED_APP = 'http://localhost:3104';
const SECOND_APP = 'http://localhost:3105';
const PASSWORD = 'correct horse battery';
const ALICE = 'alice@acme.test';
const BOB = 'bob@acme.test';
const H = createHash('sha256').update('app-acme').digest('hex').slice(0, 8);
// On http://localhost the cookies drop the __Host- prefix and Secure (the design's development rule).
const RT = `bridge-rt-${H}`;
const AT = `bridge-at-${H}`;

async function control(path: string, body: unknown = {}): Promise<unknown> {
  const response = await fetch(`${BRIDGE}/__test${path}`, { method: body === null ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, ...(body === null ? {} : { body: JSON.stringify(body) }) });
  return response.json();
}

test.beforeEach(async () => {
  await control('/reset');
});

/** Signs in with the app's own forms from a protected page, and lands back on it. */
async function signIn(page: Page, path = '/account', email = ALICE): Promise<void> {
  let starts = 0;
  const count = (request: { method(): string; url(): string }) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/auth/session/start') starts += 1;
  };
  page.on('request', count);
  await page.goto(path);
  await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=/);
  await page.locator('#login-email').fill(email);
  // One view of the sign-in page starts one sign-in on the server (the server allows 10 a minute per address).
  expect(starts).toBe(1);
  page.off('request', count);
  await page.locator('#login-password').fill(PASSWORD);
  await page.locator('[data-bridge-sign-in-step="credentials"] button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === path);
}

/** A browser with this one's cookies and JavaScript off: what the server renders on its own. */
async function withoutScript(context: BrowserContext, baseURL: string | undefined) {
  const browser = context.browser();
  if (browser === null) throw new Error('No browser.');
  return browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), ...(baseURL === undefined ? {} : { baseURL }) });
}

test.describe('server session: signing in', () => {
  test("1a. password with the app's own forms: the first page after sign-in is rendered with the email, with JavaScript off too", async ({ page, context, baseURL }) => {
    const first = page.waitForResponse((response) => new URL(response.url()).pathname === '/account' && response.request().resourceType() === 'document' && response.status() === 200);
    await signIn(page);
    // React separates the text and the value with a comment in the HTML.
    expect((await (await first).text()).replaceAll('<!-- -->', '')).toContain(`Signed in as ${ALICE}`);
    await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
    const noScript = await withoutScript(context, baseURL);
    const plain = await noScript.newPage();
    await plain.goto('/account');
    await expect(plain.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
    await noScript.close();
  });

  test("1b. on Bridge's hosted page: back at the server's callback, then the page, rendered with the email", async ({ page }) => {
    await page.goto(`${HOSTED_APP}/account`);
    await page.getByTestId('hosted-usr-alice').click();
    await page.waitForURL(`${HOSTED_APP}/account`);
    await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
  });

  test("2. a signed-out visitor gets no protected page: the HTML and the RSC payload hold none of its data", async ({ request }) => {
    const html = await request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
    expect(html.status()).toBe(307);
    expect(new URL(html.headers()['location'] ?? '', 'http://app').pathname + new URL(html.headers()['location'] ?? '', 'http://app').search).toBe('/auth/sign-in?redirectUri=%2Faccount');
    expect(await html.text()).not.toContain('Signed in as');
    // A client-side navigation's data request (React Server Components payload). Next.js removes the `rsc` header and
    // `_rsc` before the proxy runs, so the proxy decides it as a route: refused, with no payload. The router then loads
    // the page as a document, which gets the redirect (the next test).
    const data = await request.get('/account', { maxRedirects: 0, headers: { rsc: '1' } });
    expect(data.status()).toBe(401);
    expect(await data.text()).not.toContain('Signed in as');
  });

  test('2b. a signed-out visitor following a link to a protected page lands on sign-in, with the page to come back to', async ({ page }) => {
    const payloads: string[] = [];
    page.on('response', async (response) => {
      if (new URL(response.url()).pathname === '/account' && response.status() === 200) payloads.push(await response.text().catch(() => ''));
    });
    await page.goto('/');
    await page.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=%2Faccount/);
    await expect(page.locator('#login-email')).toBeVisible();
    for (const payload of payloads) expect(payload).not.toContain('Signed in as');
  });

  test('the page gets a 5-minute access token from the server; the refresh token never reaches it', async ({ page }) => {
    await signIn(page);
    const answer = await page.evaluate(() => fetch('/auth/session/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then(async (response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown> })));
    expect(answer.status).toBe(200);
    expect(answer.body['expires_in']).toBeLessThanOrEqual(300);
    expect(Object.keys(answer.body)).not.toContain('refresh_token');
  });

  test('11. a sign-in link opened in a second tab finishes the sign-in there', async ({ page, context }) => {
    await page.goto('/account');
    await expect(page).toHaveURL(/\/auth\/sign-in/);
    await expect(page.locator('#login-email')).toBeVisible();
    const { link } = (await control(`/link?email=${encodeURIComponent(ALICE)}`, null)) as { link: string };
    const second = await context.newPage();
    await second.goto(link);
    await second.waitForURL((url) => url.pathname === '/account');
    await expect(second.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
  });
});

test.describe('server session: the cookies', () => {
  test("7. HttpOnly, SameSite=Lax, host-only, with the app's hash, plain names on localhost; no refresh token in the page's storage", async ({ page, context }) => {
    await signIn(page);
    const cookies = await context.cookies();
    for (const name of [RT, AT]) {
      const cookie = cookies.find((each) => each.name === name);
      expect(cookie, name).toBeDefined();
      expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/', domain: 'localhost' });
    }
    expect(await page.evaluate(() => document.cookie)).not.toContain('bridge-');
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toMatch(/refresh/i);
    const refresh = cookies.find((each) => each.name === RT)?.value ?? '';
    expect(stored).not.toContain(refresh.slice(-16));
  });

  test('8. a cross-site write with the cookies is refused', async ({ page, context }) => {
    await signIn(page);
    const foreign = await context.request.post('/api/me', { headers: { origin: 'https://evil.test' } });
    expect(foreign.status()).toBe(403);
    expect(await foreign.json()).toMatchObject({ code: 'cross-site' });
    const own = await page.evaluate(() => fetch('/api/me', { method: 'POST' }).then((response) => response.status));
    expect(own).toBe(200);
  });

  test('9. a navigation cancelled while the server renewed the session: the next request is still signed in (G2)', async ({ page, context }) => {
    await signIn(page);
    await context.clearCookies({ name: AT });
    await page.route('**/account', async (route) => {
      await route.fetch();
      await route.abort();
    });
    await page.goto('/account').catch(() => undefined);
    await page.unroute('**/account');
    await page.goto('/account');
    await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
  });
});

test.describe('server session: ending it', () => {
  test.use({ baseURL: SECOND_APP });

  test("3. sign out in tab A: tab B's next navigation renders signed out", async ({ page, context }) => {
    await signIn(page);
    const b = await context.newPage();
    await b.goto('/account');
    await expect(b.getByTestId('account-email')).toHaveText(`Signed in as ${ALICE}`);
    await page.locator('[data-bridge-sign-out]').click();
    await expect(page).toHaveURL(/\/auth\/sign-in/);
    await expect.poll(async () => (await context.cookies()).some((cookie) => cookie.name === RT)).toBe(false);
    await b.goto('/account').catch((error: Error) => {
      if (!error.message.includes('ERR_ABORTED')) throw error;
    });
    await expect(b).toHaveURL(/\/auth\/sign-in\?redirectUri=%2Faccount/);
  });

  test('4. sign out everywhere from elsewhere: the server render is signed out within 10 seconds', async ({ page }) => {
    await signIn(page);
    await control('/end-sessions', { email: ALICE });
    await expect
      .poll(
        async () => {
          const answer = await page.request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
          return answer.status() === 307 ? new URL(answer.headers()['location'] ?? '', 'http://app').pathname : answer.status();
        },
        { timeout: 10_000, intervals: [500] },
      )
      .toBe('/auth/sign-in');
  });

  test('5. a member removed in the console: the next API write is refused within 10 seconds', async ({ page }) => {
    await signIn(page, '/account', BOB);
    await control('/remove-member', { email: BOB, workspace: 'ws-acme' });
    await expect.poll(() => page.evaluate(() => fetch('/api/me', { method: 'POST' }).then((response) => response.status)), { timeout: 10_000, intervals: [500] }).toBe(401);
  });

  test('6. a workspace switch renews the session for the new workspace; one that wants more assurance leaves it as it was', async ({ page }) => {
    await signIn(page);
    await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-acme');
    const switched = await page.evaluate(() => fetch('/auth/session/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace: 'ws-globex' }) }).then((response) => response.status));
    expect(switched).toBe(200);
    await page.goto('/account');
    await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-globex');
    await control('/step-up', { workspace: 'ws-acme' });
    const refused = await page.evaluate(() => fetch('/auth/session/workspace', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace: 'ws-acme' }) }).then((response) => response.status));
    expect(refused).toBe(401);
    await page.goto('/account');
    await expect(page.getByTestId('account-workspace')).toHaveText('Workspace: ws-globex');
  });
});
