// The middleware (Next.js 15, middleware.ts) or proxy (16, proxy.ts) that consumer-app.sh writes imports this.
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';

export const check = bridgeMiddleware({ rules: [{ match: '/api/mw/open', public: true }] });
