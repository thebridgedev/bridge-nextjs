import type { Actor, FlagSet, Hint } from '@nebulr-group/bridge-auth-core/server';

/**
 * A request as Next.js gives it to a route handler, middleware or proxy (`Request`, `NextRequest`), or only its headers
 * (`{ headers: await headers() }` in a server component or a server action). Only what this package reads.
 */
export interface RequestLike {
  readonly headers: Headers | Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly method?: string;
  readonly url?: string;
  /** `NextRequest`'s parsed address: its `pathname` is the path a rule is matched against. */
  readonly nextUrl?: { readonly pathname: string };
}

/** One header, by its lower-case name; the first value when it came more than once. */
export function header(request: Pick<RequestLike, 'headers'>, name: string): string | undefined {
  const headers = request.headers as RequestLike['headers'] | undefined;
  if (headers === undefined || headers === null) return undefined;
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) ?? undefined;
  const record = headers as Readonly<Record<string, string | readonly string[] | undefined>>;
  const key = Object.keys(record).find((each) => each.toLowerCase() === name);
  const value = key === undefined ? undefined : record[key];
  return Array.isArray(value) ? (value[0] as string | undefined) : (value as string | undefined);
}

/** The request's path, without its query: `nextUrl.pathname`, else the path of `url`. */
export function pathOf(request: RequestLike): string {
  if (request.nextUrl !== undefined) return request.nextUrl.pathname;
  const url = request.url ?? '/';
  try {
    return new URL(url, 'http://localhost').pathname;
  } catch {
    const end = url.indexOf('?');
    return end === -1 ? url : url.slice(0, end);
  }
}

/** What `bridge.require` (or `withBridge`, or the middleware) decided about one request. */
export interface BridgeRequestState {
  /** The verified caller, or null on a public route called without a credential that checks out. */
  readonly actor: Actor | null;
  /** The caller's flag results, read once per request. */
  flags(): Promise<FlagSet>;
  /** The app's hints for this request (none without a hints function), asked once. */
  hints?(): Promise<Readonly<Record<string, Hint>>>;
}

const states = new WeakMap<object, BridgeRequestState>();

export function setBridgeState(request: object, state: BridgeRequestState): void {
  states.set(request, state);
}

/** What was decided about this request object, or undefined before anything was. */
export function bridgeStateOf(request: object): BridgeRequestState | undefined {
  return states.get(request);
}
