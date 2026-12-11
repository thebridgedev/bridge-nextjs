/**
 * Bridge's webhook signature, checked on the app's server: bridge-nestjs's `verifyWebhook`, on Web Crypto so it runs in
 * Next.js route handlers on Node and on the edge. It needs only the raw body and the headers.
 *
 *   Bridge-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 *
 * While a rotated secret's overlap lasts, Bridge signs with both secrets and the header carries one `v1` per secret; a
 * header passes when any `v1` matches any secret given. Give the receiver both secrets for the overlap (the new one
 * first) and drop the old one after.
 */

export const SIGNATURE_HEADER = 'bridge-signature';
export const EVENT_ID_HEADER = 'bridge-event-id';
export const EVENT_TYPE_HEADER = 'bridge-event-type';

/** How old a signature may be, against replays. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

export type WebhookRefusal = 'no-secret' | 'missing' | 'malformed' | 'too-old' | 'mismatch' | 'not-json';

export class WebhookSignatureError extends Error {
  override readonly name = 'WebhookSignatureError';
  constructor(
    readonly reason: WebhookRefusal,
    message: string,
  ) {
    super(message);
  }
}

export interface BridgeWebhookEvent<T = unknown> {
  /** `Bridge-Event-Id`: the same across retries and replays, so handle each id once. */
  readonly id: string | null;
  /** `Bridge-Event-Type`, such as `workspace.created`. */
  readonly type: string | null;
  /** When it was signed, in unix seconds. */
  readonly timestamp: number;
  /** The body, parsed. */
  readonly payload: T;
}

export interface VerifyWebhookInput {
  /** The body exactly as it arrived (`await request.text()`): the raw text or bytes, never a re-serialized object. */
  readonly body: string | Uint8Array;
  /** The request's headers (`request.headers`, or a record in any case), or just the `Bridge-Signature` value. */
  readonly headers: Headers | Readonly<Record<string, string | string[] | undefined>> | string;
  /** The signing secret, or several during a rotation's overlap. */
  readonly secrets: string | readonly string[];
  /** @default 300 */
  readonly toleranceSeconds?: number;
  /** For tests. @default Date.now() */
  readonly now?: number;
}

const encoder = new TextEncoder();

function headerOf(headers: VerifyWebhookInput['headers'], name: string): string | undefined {
  if (typeof headers === 'string') return name === SIGNATURE_HEADER ? headers : undefined;
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) ?? undefined;
  for (const [key, value] of Object.entries(headers as Record<string, string | string[] | undefined>)) {
    if (key.toLowerCase() === name) return Array.isArray(value) ? value[0] : value;
  }
  return undefined;
}

function bytesOf(body: string | Uint8Array): Uint8Array {
  return typeof body === 'string' ? encoder.encode(body) : body;
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The `v1=` part for one secret: the same bytes Bridge sends. */
export async function signWebhookPayload(secret: string, timestamp: number, body: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prefix = encoder.encode(`${String(timestamp)}.`);
  const content = bytesOf(body);
  const signed = new Uint8Array(prefix.length + content.length);
  signed.set(prefix, 0);
  signed.set(content, prefix.length);
  return hex(await crypto.subtle.sign('HMAC', key, signed));
}

/** A whole `Bridge-Signature` header, as Bridge makes it: for tests and local tools. */
export async function webhookSignatureHeader(secrets: string | readonly string[], body: string | Uint8Array, timestamp = Math.floor(Date.now() / 1000)): Promise<string> {
  const list = typeof secrets === 'string' ? [secrets] : secrets;
  const parts = await Promise.all(list.map(async (secret) => `v1=${await signWebhookPayload(secret, timestamp, body)}`));
  return [`t=${String(timestamp)}`, ...parts].join(',');
}

/** Equal hex strings, compared in time that does not depend on where they differ. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length || !/^[0-9a-f]+$/.test(a)) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/**
 * Checks a webhook's signature and age, and resolves with the event. Rejects with a `WebhookSignatureError` (answer 400
 * or 401) when it does not check out.
 *
 * ```ts
 * // app/api/bridge-webhook/route.ts
 * export async function POST(request: Request) {
 *   const event = await verifyWebhook({ body: await request.text(), headers: request.headers, secrets: process.env.BRIDGE_WEBHOOK_SECRETS!.split(',') });
 *   ...
 * }
 * ```
 */
export async function verifyWebhook<T = unknown>(input: VerifyWebhookInput): Promise<BridgeWebhookEvent<T>> {
  const secrets = (typeof input.secrets === 'string' ? [input.secrets] : [...input.secrets]).map((secret) => secret.trim()).filter((secret) => secret !== '');
  if (secrets.length === 0) throw new WebhookSignatureError('no-secret', 'No webhook secret is configured.');
  const header = headerOf(input.headers, SIGNATURE_HEADER);
  if (header === undefined || header === '') throw new WebhookSignatureError('missing', 'The Bridge-Signature header is missing.');

  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const at = part.indexOf('=');
    if (at === -1) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === 't' && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    else if (key === 'v1' && value !== '') signatures.push(value.toLowerCase());
  }
  if (timestamp === null || signatures.length === 0) throw new WebhookSignatureError('malformed', 'The Bridge-Signature header has no timestamp or no v1 signature.');

  const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - timestamp) > tolerance) throw new WebhookSignatureError('too-old', `The signature is more than ${tolerance} seconds from now.`);

  const signedAt = timestamp;
  const expected = await Promise.all(secrets.map((secret) => signWebhookPayload(secret, signedAt, input.body)));
  const matched = expected.some((each) => signatures.some((given) => sameHex(given, each)));
  if (!matched) throw new WebhookSignatureError('mismatch', 'No signature matches the configured secrets.');

  const text = typeof input.body === 'string' ? input.body : new TextDecoder().decode(input.body);
  let payload: T;
  try {
    payload = JSON.parse(text) as T;
  } catch {
    throw new WebhookSignatureError('not-json', 'The signed body is not JSON.');
  }
  return Object.freeze({
    id: headerOf(input.headers, EVENT_ID_HEADER) ?? null,
    type: headerOf(input.headers, EVENT_TYPE_HEADER) ?? null,
    timestamp,
    payload,
  });
}
