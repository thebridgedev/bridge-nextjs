import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import { signWebhookPayload } from '../src/server/webhooks.js';
import { webhookChecks } from './support/webhooks.js';

webhookChecks('on Node');

it("signs the same bytes as bridge-nestjs's node:crypto signature", async () => {
  const body = '{"a":1}';
  const expected = createHmac('sha256', 'whsec_1').update('1800000000.').update(body).digest('hex');
  expect(await signWebhookPayload('whsec_1', 1_800_000_000, body)).toBe(expected);
});
