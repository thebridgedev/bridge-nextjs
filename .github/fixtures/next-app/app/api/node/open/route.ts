import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const runtime = 'nodejs';

export const GET = withBridge(async (_request, { actor }) => Response.json({ caller: actor?.kind ?? null }), { public: true });
