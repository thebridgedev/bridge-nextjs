import { withBridge } from '@nebulr-group/bridge-nextjs/server';

// Who is calling: the session's person (the proxy passed the token on), a bearer or a key.
const me = withBridge(async (_request, { actor }) => Response.json({ caller: actor?.kind ?? null, email: actor?.email ?? null, workspace: actor?.workspaceId ?? null }));
export const GET = me;
export const POST = me;
