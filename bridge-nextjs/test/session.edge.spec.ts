// @vitest-environment edge-runtime
import { expect, it } from 'vitest';
import { sessionRows } from './support/session-rows.js';

// The server sign-in session in Next.js's edge runtime (Next.js 15 `middleware.ts`, route handlers with
// `runtime = 'edge'`): Vercel's edge-runtime, with only the Web APIs it has. Sealing is Web Crypto.
it('runs in the edge runtime', () => {
  expect(typeof (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime).toBe('string');
});
sessionRows('in the edge runtime');
