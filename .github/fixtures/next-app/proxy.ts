// The README's proxy.ts (Next.js 16), as written.
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules } from './rules';

export const proxy = bridgeMiddleware({ rules });
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)'] };
