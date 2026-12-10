/**
 * TBP-948 (port of bridge-svelte TBP-762) — the billing store's refresh rule.
 *
 * The plan list, the current plan (`useSubscription()`, what `<PlanSelector>`
 * and the paywall read) and the canonical billing state
 * (`useBridge().subscription`, what `<BridgeSubscriptionStatus>` and
 * `<BridgeBillingNotice>` read) are re-read together, on one rule:
 *
 *   - when the sign-in is renewed (a new access token: refresh, sign-in, a
 *     plan change that re-minted it);
 *   - on a live billing event (plan change, subscription or payment lifecycle);
 *   - when the tab regains focus and the last read is older than 30 seconds;
 *   - one retry when a read fails.
 *
 * Screens call `ensureSubscription()` / `ensureBillingState()` on mount and
 * read the stores; they do not fetch on their own. Only what some screen has
 * asked for is re-read, so an app that never shows billing makes no extra
 * calls.
 *
 * Every read passes `onTokenStale`: right after a checkout Bridge marks the
 * sign-in out of date, and a billing read in that window used to answer 401
 * `TOKEN_VERSION_STALE` and leave "Subscription unavailable" until a reload.
 *
 * Client only: `<BridgeProvider>` starts the triggers in an effect.
 */
import { PRODUCTION_API_BASE_URL } from '../shared/api-address';
import {
  fetchBillingState,
  useBridge as useBillingBridge,
  type MountOptions,
} from '@nebulr-group/bridge-auth-core';
import {
  billingRetryDelay,
  ensureSubscription,
  getBridgeAuth,
  loadSubscription,
  subscriptionWanted,
  useBridgeStore,
} from './bridge-instance';
import { applyEntitlementsChanged } from './snapshot-stores';
import { logger } from '../shared/logger';

/** A read older than this is re-read when the tab regains focus. */
export const BILLING_STALE_AFTER_MS = 30_000;

/**
 * `auth.tokenStaleHandler()` when the installed auth-core has it. Read here
 * rather than imported from the runtime, which imports this module.
 */
function tokenStaleHandler(): (() => Promise<string | null>) | undefined {
  try {
    const a = getBridgeAuth() as ReturnType<typeof getBridgeAuth> & {
      tokenStaleHandler?: () => () => Promise<string | null>;
    };
    return typeof a.tokenStaleHandler === 'function' ? a.tokenStaleHandler() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * HTTP options for a billing read made by the plugin: the current token, and
 * the handler that renews an out-of-date one. Null when signed out.
 */
export function billingReadOptions(): MountOptions | null {
  const ctx = getBridgeAuth().getApiContext();
  if (!ctx.accessToken) return null;
  return {
    apiBaseUrl: ctx.apiBaseUrl ?? PRODUCTION_API_BASE_URL,
    accessToken: ctx.accessToken,
    appId: ctx.appId,
    onTokenStale: tokenStaleHandler(),
  };
}

// ── Canonical billing state (`useBridge().subscription`) ──────────────────────

let _stateInflight: Promise<void> | null = null;
let _stateAgain = false;
let _stateLoadedAt = 0;
let _stateWanted = false;
let _stateToken: string | null = null;

/** Re-read the canonical billing state. Never rejects. */
export function refreshBillingState(): Promise<void> {
  _stateWanted = true;
  if (_stateInflight) {
    _stateAgain = true;
    return _stateInflight;
  }
  _stateInflight = (async () => {
    try {
      do {
        _stateAgain = false;
        await readStateOnce();
      } while (_stateAgain);
    } finally {
      _stateInflight = null;
    }
  })();
  return _stateInflight;
}

/** Read the canonical billing state unless a read younger than `maxAgeMs` exists. */
export function ensureBillingState(maxAgeMs = BILLING_STALE_AFTER_MS): Promise<void> {
  _stateWanted = true;
  if (_stateInflight) return _stateInflight;
  try {
    const sub = useBillingBridge().subscription;
    if (_stateLoadedAt > 0 && sub.snapshot().state && Date.now() - _stateLoadedAt < maxAgeMs) {
      return Promise.resolve();
    }
  } catch {
    return Promise.resolve();
  }
  return refreshBillingState();
}

async function readStateOnce(): Promise<void> {
  const sub = useBillingBridge().subscription;
  const hadState = sub.snapshot().state !== null;
  // Only a first read shows "Loading…"; a re-read keeps the plan on screen.
  if (!hadState) {
    sub.setError(null);
    sub.setLoading(true);
  }
  try {
    for (let attempt = 0; ; attempt++) {
      let opts: MountOptions | null = null;
      try {
        opts = billingReadOptions();
      } catch {
        // Bridge not initialised yet (a server render, a component outside <BridgeProvider>).
      }
      if (!opts) {
        if (!sub.snapshot().state) sub.setError('Not authenticated');
        return;
      }
      try {
        const state = await fetchBillingState(opts, logger);
        // Signed out or switched workspace meanwhile: not this session's plan.
        if (tokenChangedWorkspace(opts.accessToken)) return;
        sub.hydrate(state);
        _stateLoadedAt = Date.now();
        return;
      } catch (err) {
        if (attempt === 0) {
          // The one retry. "Loading…" stays up meanwhile — a checkout that is
          // still being confirmed is not an error.
          await new Promise((r) => setTimeout(r, billingRetryDelay()));
          continue;
        }
        const message = err instanceof Error ? err.message : 'Failed to load billing state';
        logger.warn('[bridge-billing] billing state read failed:', message);
        if (!sub.snapshot().state) sub.setError(message);
        return;
      }
    }
  } finally {
    if (!hadState) sub.setLoading(false);
  }
}

function workspaceOf(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { tid?: unknown };
    return typeof json.tid === 'string' ? json.tid : null;
  } catch {
    return null;
  }
}

/** True when the session now belongs to a different workspace (or none) than `token`. */
function tokenChangedWorkspace(token: string): boolean {
  let now: string | null = null;
  try {
    now = billingReadOptions()?.accessToken ?? null;
  } catch {
    /* not initialised: treat as signed out */
  }
  if (!now) return true;
  return workspaceOf(now) !== workspaceOf(token);
}

// ── Both, on one rule ─────────────────────────────────────────────────────────

/**
 * Re-read everything some screen has asked for: the plan list + current plan,
 * and the canonical billing state. What a plan change and every trigger of the
 * refresh rule call. Never rejects.
 */
export async function refreshBilling(): Promise<void> {
  try {
    const reads: Promise<void>[] = [];
    if (subscriptionWanted()) reads.push(loadSubscription());
    if (_stateWanted || stateInStore()) reads.push(refreshBillingState());
    reads.push(refreshEntitlements());
    await Promise.all(reads);
  } catch (err) {
    // Bridge not initialised (a server render, tests): nothing to re-read.
    logger.debug('[bridge-billing] refresh skipped:', err);
  }
}

// ── Entitlements (what `bridge:billing.entitlement.*` flag rules read) ───────

let _entInflight: Promise<void> | null = null;
let _entAgain = false;

/**
 * Re-read the plan's features after a plan change. Bridge does not always push
 * `entitlements.changed` for a plan change, and nothing else re-read them, so
 * flags kept the old plan's answer.
 *
 * Not `entitlementsStore.refresh()`: that marks the store unloaded while it
 * fetches, and every flag evaluated in that window reads "not entitled". This
 * keeps the current map until the new one arrives, then writes it to both
 * copies (auth-core's, which flags read, and `bridge.tenant.entitlements`).
 * Never rejects.
 */
export function refreshEntitlements(): Promise<void> {
  if (_entInflight) {
    _entAgain = true;
    return _entInflight;
  }
  _entInflight = (async () => {
    try {
      do {
        _entAgain = false;
        await readEntitlementsOnce();
      } while (_entAgain);
    } finally {
      _entInflight = null;
    }
  })();
  return _entInflight;
}

async function readEntitlementsOnce(): Promise<void> {
  try {
    // Nothing loaded them yet: there is no old answer to correct, and an app
    // that never reads entitlements makes no extra request.
    const store = useBillingBridge().entitlementsStore;
    if (!store?.isHydrated()) return;
    const opts = billingReadOptions();
    if (!opts) return;
    const res = await globalThis.fetch(`${opts.apiBaseUrl.replace(/\/+$/, '')}/entitlements`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${opts.accessToken}`, 'x-app-id': opts.appId ?? '' },
    });
    if (!res.ok) return;
    const body = (await res.json()) as { entitlements?: unknown } | null;
    const map = body?.entitlements;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return;
    // Signed out or switched workspace while this was in flight.
    if (tokenChangedWorkspace(opts.accessToken)) return;
    store.applyEntitlementsChanged(map as Record<string, boolean>);
    applyEntitlementsChanged({ entitlements: map });
  } catch (err) {
    // Best-effort: the next plan event, reconnect or token renewal repairs it.
    logger.debug('[bridge-billing] entitlements refresh skipped:', err);
  }
}

/** On mount: read what has not been read, or was read more than 30 s ago. */
export async function ensureBilling(maxAgeMs = BILLING_STALE_AFTER_MS): Promise<void> {
  try {
    await Promise.all([ensureSubscription(maxAgeMs), ensureBillingState(maxAgeMs)]);
  } catch (err) {
    logger.debug('[bridge-billing] ensure skipped:', err);
  }
}

function stateInStore(): boolean {
  try {
    return useBillingBridge().subscription.snapshot().state !== null;
  } catch {
    return false;
  }
}

/** Live events after which the billing stores are re-read. */
export const BILLING_REFRESH_EVENTS: ReadonlySet<string> = new Set([
  'subscription.plan_changed',
  'subscription.created',
  'subscription.updated',
  'subscription.canceled',
  'subscription.reactivated',
  'subscription.trial_started',
  'subscription.trial_converted',
  'subscription.trial_expired',
  'payment.succeeded',
  'payment.failed',
  'dunning.recovered',
  'dunning.exhausted',
]);

/** The runtime calls this for every realtime billing event. Never throws. */
export function billingEventReceived(kind: string): void {
  if (!BILLING_REFRESH_EVENTS.has(kind)) return;
  void refreshBilling();
}

/**
 * Install the sign-in-renewal and tab-focus triggers. Client only; returns the
 * stop function. Idempotent: a second call replaces the first.
 */
let _stop: (() => void) | null = null;
export function startBillingRefresh(): () => void {
  _stop?.();
  _stateToken = useBridgeStore.getState().tokens?.accessToken ?? null;
  const offToken = useBridgeStore.subscribe((state) => {
    const token = state.tokens?.accessToken ?? null;
    if (token === _stateToken) return;
    _stateToken = token;
    if (token) void refreshBilling();
  });

  const onFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      if (!getBridgeAuth().getApiContext().accessToken) return;
    } catch {
      return;
    }
    const reads: Promise<void>[] = [];
    if (subscriptionWanted()) reads.push(ensureSubscription(BILLING_STALE_AFTER_MS));
    if (_stateWanted || stateInStore()) reads.push(ensureBillingState(BILLING_STALE_AFTER_MS));
    void Promise.all(reads);
  };
  const win = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
  const doc = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null;
  win?.addEventListener('focus', onFocus);
  doc?.addEventListener('visibilitychange', onFocus);

  const stop = () => {
    offToken();
    win?.removeEventListener('focus', onFocus);
    doc?.removeEventListener('visibilitychange', onFocus);
    if (_stop === stop) _stop = null;
  };
  _stop = stop;
  return stop;
}

/** Test-only. */
export function __resetBillingStoreForTests(): void {
  _stop?.();
  _stop = null;
  _stateInflight = null;
  _stateAgain = false;
  _stateLoadedAt = 0;
  _stateWanted = false;
  _stateToken = null;
  _entInflight = null;
  _entAgain = false;
}
