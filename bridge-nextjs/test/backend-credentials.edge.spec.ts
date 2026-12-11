// @vitest-environment edge-runtime
import { expect, it } from 'vitest';
import { backendCredentialRows } from './support/rows.js';

// The 31 rows in Next.js's edge runtime (`export const runtime = 'edge'`, middleware): Vercel's edge-runtime, the
// runtime Next.js runs edge code in, with only the Web APIs it has.
it('runs in the edge runtime', () => {
  expect(typeof (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime).toBe('string');
});
backendCredentialRows('in the edge runtime');
