import { verifyWebhook, WebhookSignatureError } from '@nebulr-group/bridge-nextjs/server';

// Bridge's events, checked against the signing secrets before anything is done with them.
export async function POST(request: Request) {
  try {
    const event = await verifyWebhook({ body: await request.text(), headers: request.headers, secrets: (process.env.BRIDGE_WEBHOOK_SECRETS ?? '').split(',') });
    console.log(`[demo] Bridge event ${event.type} (${event.id})`);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof WebhookSignatureError) return Response.json({ error: error.reason }, { status: error.reason === 'no-secret' ? 500 : 401 });
    throw error;
  }
}
