import { withBridge } from '@nebulr-group/bridge-nextjs/server';

// A person with the flag `reports` on, or a key the flag's rule lets in. Everything else gets bridge-nestjs's refusal.
export const GET = withBridge(
  async (_request, { actor }) => Response.json({ reports: [{ id: 'r-1', title: 'This month' }], for: actor?.kind ?? null }),
  { featureFlag: 'reports' },
);
