import { describe, expect, it } from 'vitest';
import { BACKEND_CREDENTIALS, CREDENTIAL_HEADERS, type Row } from '../conformance/backend-credentials.js';
import { bridgeFor } from '../conformance/bridge-stand-in.js';
import { middlewareApp, requireApp, withBridgeApp, type App } from './routes.js';

/**
 * TBP-412: bridge-nextjs 1.0 meets every line of the backend credentials reference. The rows and the stand-in for
 * Bridge are bridge-nestjs 1.0.0-alpha.12's `test/conformance` files, copied unchanged; the same rows run against
 * `withBridge` route handlers, handlers that call `bridge.require`, and `bridgeMiddleware` with its rules, and must give
 * the same answers. `runtime` names where they run (Node, or Next.js's edge runtime).
 */
async function call(app: App, row: Row): Promise<{ status: number; body: Record<string, unknown> | null; headers: Headers }> {
  const method = row.method ?? 'GET';
  const request = new Request(`http://app.test/${row.route}`, {
    method,
    headers: { ...CREDENTIAL_HEADERS[row.credential], ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  const answer = await app(request);
  const text = await answer.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = null;
  }
  return { status: answer.status, body, headers: answer.headers };
}

function meets(answer: Awaited<ReturnType<typeof call>>, row: Row): void {
  expect({ status: answer.status, code: answer.body?.['code'] }).toEqual({ status: row.status, code: row.code ?? answer.body?.['code'] });
  if (row.message !== undefined) expect(String(answer.body?.['message'])).toContain(row.message);
  if (row.caller !== undefined) expect(answer.body?.['caller']).toBe(row.caller);
  if (row.type !== undefined) expect(answer.body?.['type']).toBe(row.type);
  if (row.flag !== undefined) expect(answer.body?.['flag']).toBe(row.flag);
  for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(answer.headers.get(name))).toContain(part);
}

const rows = BACKEND_CREDENTIALS.map((row) => [row.line, row] as const);

export function backendCredentialRows(runtime: string): void {
  describe(`backend credentials reference (TBP-412), ${runtime}: withBridge route handlers`, () => {
    it('has all 31 rows of bridge-nestjs 1.0.0-alpha.12', () => expect(BACKEND_CREDENTIALS).toHaveLength(31));
    it.each(rows)('%s', async (_line, row) => meets(await call(withBridgeApp(bridgeFor(row)).app, row), row));
  });

  describe(`backend credentials reference (TBP-412), ${runtime}: bridge.require in a route handler`, () => {
    it.each(rows)('%s', async (_line, row) => meets(await call(requireApp(bridgeFor(row)).app, row), row));
  });

  describe(`backend credentials reference (TBP-412), ${runtime}: bridgeMiddleware and its rules`, () => {
    it.each(rows)('%s', async (_line, row) => meets(await call(middlewareApp(bridgeFor(row)).app, row), row));
  });

  // The server sign-in session is on by default: a request that brings its own credential (or none, and no session
  // cookie) is answered exactly as before (server session design 9.1). The session rows are in session.spec.ts.
  describe(`backend credentials reference (TBP-412), ${runtime}: bridgeMiddleware in session mode`, () => {
    it.each(rows)('%s', async (_line, row) => meets(await call(middlewareApp(bridgeFor(row), { session: { secret: 'a-session-secret-for-tests-only-0123456789' } }).app, row), row));
  });
}
