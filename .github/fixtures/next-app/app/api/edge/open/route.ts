import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const runtime = 'edge';

export const GET = withBridge(async (_request, { actor }) => Response.json({ caller: actor?.kind ?? null }), { public: true });
