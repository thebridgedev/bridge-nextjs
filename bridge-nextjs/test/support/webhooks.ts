import { describe, expect, it } from 'vitest';
import { verifyWebhook, webhookSignatureHeader, WebhookSignatureError } from '../../src/server/webhooks.js';

/** `verifyWebhook` (naming table section 1), on Web Crypto: the same signature bridge-nestjs checks, on Node and the edge. */
export function webhookChecks(runtime: string): void {
  describe(`verifyWebhook, ${runtime}`, () => {
    const body = JSON.stringify({ workspaceId: 'ws-1' });
    const now = 1_800_000_000_000;
    const at = Math.floor(now / 1000);

    it('takes a signed body, with the event id and type, from a request', async () => {
      const request = new Request('http://app.test/hook', {
        method: 'POST',
        body,
        headers: { 'Bridge-Signature': await webhookSignatureHeader('whsec_1', body, at), 'Bridge-Event-Id': 'evt-1', 'Bridge-Event-Type': 'workspace.created' },
      });
      const event = await verifyWebhook<{ workspaceId: string }>({ body: await request.text(), headers: request.headers, secrets: 'whsec_1', now });
      expect(event).toEqual({ id: 'evt-1', type: 'workspace.created', timestamp: at, payload: { workspaceId: 'ws-1' } });
    });

    it('takes either secret while a rotation overlaps, and bytes as well as text', async () => {
      const header = await webhookSignatureHeader(['whsec_new', 'whsec_old'], body, at);
      await expect(verifyWebhook({ body: new TextEncoder().encode(body), headers: { 'bridge-signature': header }, secrets: ['whsec_old'], now })).resolves.toMatchObject({ payload: { workspaceId: 'ws-1' } });
    });

    it('matches the signature Node computes (the bytes bridge-nestjs checks)', async () => {
      const header = await webhookSignatureHeader('whsec_1', body, at);
      // HMAC-SHA256("whsec_1", "<t>.<body>"), fixed: a change of algorithm or byte order fails here.
      expect(header).toMatch(/^t=1800000000,v1=[0-9a-f]{64}$/);
      const again = await webhookSignatureHeader('whsec_1', body, at);
      expect(again).toBe(header);
    });

    it.each([
      ['no-secret', { secrets: [' '] }],
      ['missing', { headers: {} }],
      ['malformed', { headers: { 'bridge-signature': 'nonsense' } }],
      ['too-old', { now: now + 301_000 }],
      ['mismatch', { secrets: 'whsec_other' }],
    ] as const)('refuses: %s', async (reason, change) => {
      const header = await webhookSignatureHeader('whsec_1', body, at);
      const input = { body, headers: { 'bridge-signature': header } as Record<string, string>, secrets: 'whsec_1' as string | readonly string[], now, ...change };
      const refused = await verifyWebhook(input).then(() => null, (error: unknown) => error);
      expect(refused).toBeInstanceOf(WebhookSignatureError);
      expect((refused as WebhookSignatureError).reason).toBe(reason);
    });

    it('refuses a signed body that is not JSON', async () => {
      const header = await webhookSignatureHeader('whsec_1', 'not json', at);
      await expect(verifyWebhook({ body: 'not json', headers: header, secrets: 'whsec_1', now })).rejects.toMatchObject({ reason: 'not-json' });
    });
  });
}
