// The README's middleware.ts (Next.js 15, on the edge): its proxy.ts with `export const middleware`.
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules } from './rules';

export const middleware = bridgeMiddleware({ rules });
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)'] };
