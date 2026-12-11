/**
 * The server sign-in session on Bridge's stage (TBP-1190), one flow per run (STAGE_FLOW): `embedded` signs in with the
 * app's own forms on the server's sign-in request, `hosted` on Bridge's hosted page. Ported from bridge-angular's
 * session stage test. Lengths only, never a value.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const FLOW = process.env.STAGE_FLOW === 'hosted' ? 'hosted' : 'embedded';
const EMAIL = process.env.DEMO_USER_EMAIL ?? '';
const PASSWORD = readFileSync(process.env.DEMO_USER_PASSWORD_FILE ?? '/dev/null', 'utf8').trim();
const APP_ID = process.env.BRIDGE_APP_ID ?? '';
const H = createHash('sha256').update(APP_ID).digest('hex').slice(0, 8);
const RT = `bridge-rt-${H}`;
const AT = `bridge-at-${H}`;
const HOST = 'localhost:3001';

const visible = (html: string) => html.replaceAll('<!-- -->', '');

async function signInFromAccount(page: Page): Promise<string> {
  let starts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/auth/start') starts += 1;
  });
  const first = page.waitForResponse((response) => new URL(response.url()).pathname === '/account' && response.request().resourceType() === 'document' && response.status() === 200, { timeout: 90_000 });
  await page.goto('/account');
  if (FLOW === 'embedded') {
    await expect(page).toHaveURL(/\/auth\/sign-in\?redirectUri=/);
    await page.locator('#login-email').fill(EMAIL);
    await page.locator('#login-password').fill(PASSWORD);
    expect(starts, 'one sign-in start per view of the sign-in page').toBe(1);
    await page.locator('[data-bridge-sign-in-step="credentials"] button[type="submit"]').click();
  } else {
    await page.waitForURL((url) => url.hostname !== 'localhost', { timeout: 30_000 });
    expect(starts, 'one sign-in start per view of the sign-in page').toBe(1);
    console.log(`hosted page host: ${new URL(page.url()).host}`);
    const email = page.locator('input[type="email"]').first();
    await email.fill(EMAIL);
    const password = page.locator('input[type="password"]').first();
    if (!(await password.isVisible())) await page.locator('button[type="submit"]').first().click();
    await password.fill(PASSWORD);
    await page.locator('button[type="submit"]').first().click();
  }
  await page.waitForURL((url) => url.host === HOST && url.pathname === '/account', { timeout: 90_000 });
  return visible(await (await first).text());
}

test(`stage, ${FLOW}: sign in through the server session, the first page rendered with the email, no token in it; the page's token; sign out`, async ({ page, context }) => {
  expect(EMAIL.length).toBeGreaterThan(0);
  expect(PASSWORD.length).toBeGreaterThan(0);
  expect(APP_ID.length).toBeGreaterThan(0);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)));

  // Signed out: the proxy redirects before any HTML, and the navigation's data request gets no payload.
  const refused = await page.request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
  expect(refused.status()).toBe(307);
  // Next.js sends a same-host Location as a path.
  const to = new URL(refused.headers()['location'] ?? '', `http://${HOST}`);
  expect(`${to.host}${to.pathname}${to.search}`).toBe(`${HOST}/auth/sign-in?redirectUri=%2Faccount`);
  const data = await page.request.get('/account', { maxRedirects: 0, headers: { rsc: '1' } });
  expect(data.status()).not.toBe(200);
  expect(await data.text()).not.toContain('Signed in as');

  const html = await signInFromAccount(page);
  expect(html).toContain(`Signed in as ${EMAIL}`);
  expect(html).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
  await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${EMAIL}`);

  const cookies = await context.cookies(`http://${HOST}`);
  for (const name of [RT, AT]) {
    const cookie = cookies.find((each) => each.name === name);
    expect(cookie, name).toBeDefined();
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    console.log(`${name}: length ${cookie?.value.length ?? 0}`);
  }
  expect(await page.evaluate(() => document.cookie)).not.toContain('bridge-');

  const token = await page.evaluate(async () => {
    const response = await fetch('/auth/token', { method: 'POST' });
    const body = (await response.json()) as { access_token?: string; expires_in?: number; refresh_token?: string };
    return { status: response.status, length: body.access_token?.length ?? 0, expiresIn: body.expires_in ?? 0, refresh: body.refresh_token !== undefined };
  });
  console.log(`page token: status ${token.status}, length ${token.length}, expires_in ${token.expiresIn}`);
  expect(token.status).toBe(200);
  expect(token.length).toBeGreaterThan(0);
  expect(token.expiresIn).toBeLessThanOrEqual(300);
  expect(token.refresh).toBe(false);

  // A route handler gets the person from the session's cookies alone (the proxy passes the token on).
  const api = await page.evaluate(() => fetch('/api/me').then(async (response) => ({ status: response.status, body: (await response.json()) as { caller: string | null; email: string | null } })));
  expect(api).toEqual({ status: 200, body: expect.objectContaining({ caller: 'person', email: EMAIL }) });
  // A cross-site write with the cookies is refused.
  const foreign = await context.request.post('/api/me', { headers: { origin: 'https://evil.test' } });
  expect(foreign.status()).toBe(403);

  // A reload renders on the server again, signed in; JavaScript off too.
  await page.reload();
  await expect(page.getByTestId('account-email')).toHaveText(`Signed in as ${EMAIL}`);
  const noScript = await context.browser()!.newContext({ javaScriptEnabled: false, storageState: await context.storageState() });
  const plain = await noScript.newPage();
  await plain.goto(`http://${HOST}/account`);
  await expect(plain.getByTestId('account-email')).toHaveText(`Signed in as ${EMAIL}`);
  await noScript.close();

  await page.locator('[data-bridge-sign-out]').click();
  await page.waitForURL((url) => url.host !== HOST || url.pathname !== '/account', { timeout: 60_000 });
  await expect.poll(async () => (await context.cookies(`http://${HOST}`)).some((cookie) => cookie.name === RT)).toBe(false);
  const after = await page.request.get('/account', { maxRedirects: 0, headers: { accept: 'text/html' } });
  expect(after.status()).toBe(307);
  expect(errors).toEqual([]);
});
