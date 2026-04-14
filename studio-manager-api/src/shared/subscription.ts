/**
 * Subscription gate — read the org's subscription state and block mutating
 * requests when it isn't active.
 *
 * Three pieces:
 *   - `loadActiveSubscription(orgId)` — single SurrealDB query, request-cached.
 *   - `getEntitlements(orgId)` — merges plan + attached add-on entitlements
 *     into the org's effective allowance.
 *   - `requireActiveSubscription(orgIdResolver)` — Elysia plugin. Skips
 *     GET/HEAD/OPTIONS, returns 402 SUBSCRIPTION_REQUIRED on writes when
 *     the org has no active subscription.
 *
 * The plugin is honoured only when `SUBSCRIPTION_GATE_ENABLED=true` —
 * defaults to `false` so the bootstrap rollout (catalog seeding +
 * founding-customer comp subscriptions) can complete before any org gets
 * locked out. See `BILLING_ROLLOUT.md`.
 *
 * Composition:
 *   .use(requireFirebaseAuth)
 *   .use(requireVerifiedEmail)
 *   .use(requirePermission(...))                  // ReBAC
 *   .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params.schoolId!)))
 *
 * The gate runs LAST so 403 (no permission) takes precedence over 402
 * (no payment). A user with no permission shouldn't see "renew your
 * subscription" — that'd leak that the resource exists.
 */

import { Elysia } from 'elysia';
import { AsyncLocalStorage } from 'node:async_hooks';
import { db } from '../config/database';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { bareId } from './identity';
import type { Entitlements } from '../features/subscription_plans/types';
import type { AddonKind } from '../features/subscription_addons/types';

// ─── Types ───────────────────────────────────────────────────────────────────

export type SubscriptionStatus = 'pending' | 'active' | 'past_due' | 'cancelled' | 'expired';

export interface ActiveSubscription {
  id: string;
  organization: string;
  plan: string;
  status: SubscriptionStatus;
  starts_at: string;
  ends_at: string;
  cancel_at_period_end: boolean;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  last_event_at?: string;
  last_event_id?: string;
}

export interface AttachedAddon {
  slug: string;
  name: string;
  addon_kind: AddonKind;
  quantity: number;
  entitlements: Entitlements;
}

/** Statuses that grant write access. `past_due` is included intentionally — */
/* we don't punish for a transient card failure during Stripe's retry window. */
const WRITE_ALLOWED: ReadonlySet<SubscriptionStatus> = new Set<SubscriptionStatus>([
  'active',
  'past_due',
  'cancelled', // still inside paid period (cancel_at_period_end=true)
]);

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

// ─── Per-request cache ───────────────────────────────────────────────────────
//
// One Map per request, keyed by org id. Lets `requireActiveSubscription` and
// `getEntitlements` and any handler that calls `loadActiveSubscription` share
// the result without duplicating the SurrealDB round-trip.

interface SubscriptionRequestCache {
  subscriptions: Map<string, ActiveSubscription | null>;
  entitlements: Map<string, Entitlements>;
}

const subscriptionContext = new AsyncLocalStorage<SubscriptionRequestCache>();

function getOrCreateCache(): SubscriptionRequestCache {
  let cache = subscriptionContext.getStore();
  if (!cache) {
    cache = { subscriptions: new Map(), entitlements: new Map() };
    subscriptionContext.enterWith(cache);
  }
  return cache;
}

// ─── Loaders ─────────────────────────────────────────────────────────────────

/**
 * Return the org's current subscription row, or `null` if none exists.
 * Request-cached. The `organization` field on `subscriptions` is unique
 * per the schema, so this lookup returns 0 or 1 row.
 */
export async function loadActiveSubscription(orgId: string): Promise<ActiveSubscription | null> {
  const cache = getOrCreateCache();
  if (cache.subscriptions.has(orgId)) {
    return cache.subscriptions.get(orgId) ?? null;
  }
  let row: ActiveSubscription | null = null;
  try {
    const result = await db.query<[Array<Record<string, unknown>>]>(
      `SELECT * FROM subscriptions WHERE organization = type::thing('organizations', $oid) LIMIT 1`,
      { oid: orgId },
    );
    const raw = result?.[0]?.[0];
    if (raw) {
      row = {
        id: bareId(raw.id),
        organization: bareId(raw.organization),
        plan: bareId(raw.plan),
        status: raw.status as SubscriptionStatus,
        starts_at: String(raw.starts_at),
        ends_at: String(raw.ends_at),
        cancel_at_period_end: Boolean(raw.cancel_at_period_end),
        stripe_customer_id: String(raw.stripe_customer_id),
        stripe_subscription_id: String(raw.stripe_subscription_id),
        last_event_at: raw.last_event_at ? String(raw.last_event_at) : undefined,
        last_event_id: raw.last_event_id ? String(raw.last_event_id) : undefined,
      };
    }
  } catch (err) {
    logger.warn({ err, orgId }, 'loadActiveSubscription failed; treating as no subscription');
  }
  cache.subscriptions.set(orgId, row);
  return row;
}

/**
 * Compute the org's *effective* entitlements: plan entitlements merged with
 * each attached add-on's entitlements (multiplied by quantity for numeric
 * fields ending in `_extension`, otherwise straight overlay).
 *
 * Returns `{}` when the org has no subscription — callers should treat
 * that as "default deny everything that requires entitlements".
 */
export async function getEntitlements(orgId: string): Promise<Entitlements> {
  const cache = getOrCreateCache();
  if (cache.entitlements.has(orgId)) return cache.entitlements.get(orgId) as Entitlements;

  const sub = await loadActiveSubscription(orgId);
  if (!sub) {
    cache.entitlements.set(orgId, {});
    return {};
  }

  let merged: Entitlements = {};
  try {
    const planRes = await db.query<[Array<{ entitlements: Entitlements }>]>(
      `SELECT entitlements FROM type::thing('subscription_plans', $pid) LIMIT 1`,
      { pid: sub.plan },
    );
    merged = { ...(planRes?.[0]?.[0]?.entitlements ?? {}) };

    const addonRes = await db.query<[Array<{ quantity: number; addon_entitlements: Entitlements; addon_kind: AddonKind }>]>(
      `SELECT
          quantity,
          out.entitlements AS addon_entitlements,
          out.addon_kind AS addon_kind
         FROM subscription_addons_attached
         WHERE in = type::thing('subscriptions', $sid)`,
      { sid: sub.id },
    );
    for (const row of addonRes?.[0] ?? []) {
      mergeAddonInto(merged, row.addon_entitlements ?? {}, row.quantity ?? 1, row.addon_kind);
    }
  } catch (err) {
    logger.warn({ err, orgId }, 'getEntitlements failed; returning empty');
    merged = {};
  }

  cache.entitlements.set(orgId, merged);
  return merged;
}

/** Apply one add-on's entitlements onto the merged map. Numeric fields whose
 *  key ends in `_extension` (or whose addon_kind is a `_extension`) are
 *  *summed* with the multiplier; everything else is overlaid. */
function mergeAddonInto(
  into: Entitlements,
  patch: Entitlements,
  quantity: number,
  addonKind: AddonKind,
): void {
  for (const [key, value] of Object.entries(patch)) {
    if (typeof value === 'number' && addonKind !== 'feature_pack') {
      const prev = typeof into[key] === 'number' ? (into[key] as number) : 0;
      into[key] = prev + value * quantity;
    } else if (Array.isArray(value)) {
      const prev = Array.isArray(into[key]) ? (into[key] as unknown[]) : [];
      // dedupe via Set on JSON form — handles primitives and small objects
      const seen = new Set(prev.map((v) => JSON.stringify(v)));
      const out = [...prev];
      for (const v of value) {
        const k = JSON.stringify(v);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(v);
        }
      }
      into[key] = out;
    } else {
      into[key] = value;
    }
  }
}

// ─── Org-id resolvers ────────────────────────────────────────────────────────
//
// Different controllers carry the org id under different param names; these
// helpers normalise that. Each is request-cached too — same lookup is shared
// across the gate and any handler that needs the org id.

const orgIdCache = new WeakMap<object, Map<string, string | null>>();

function getOrgIdMap(cache: SubscriptionRequestCache): Map<string, string | null> {
  let m = orgIdCache.get(cache);
  if (!m) {
    m = new Map();
    orgIdCache.set(cache, m);
  }
  return m;
}

async function resolveLink(
  cacheKey: string,
  query: () => Promise<string | null>,
): Promise<string | null> {
  const cache = getOrCreateCache();
  const map = getOrgIdMap(cache);
  if (map.has(cacheKey)) return map.get(cacheKey) ?? null;
  const v = await query();
  map.set(cacheKey, v);
  return v;
}

/** The school's parent organization. */
export function resolveOrgIdFromSchool(schoolId: string): Promise<string | null> {
  return resolveLink(`school:${schoolId}`, async () => {
    const r = await db.query<[Array<{ organization: unknown }>]>(
      `SELECT organization FROM type::thing('schools', $id) LIMIT 1`,
      { id: schoolId },
    );
    const v = r?.[0]?.[0]?.organization;
    return v ? bareId(v) : null;
  });
}

/** The location's school's parent organization. */
export function resolveOrgIdFromLocation(locationId: string): Promise<string | null> {
  return resolveLink(`location:${locationId}`, async () => {
    const r = await db.query<[Array<{ org: unknown }>]>(
      `SELECT school.organization AS org FROM type::thing('locations', $id) LIMIT 1`,
      { id: locationId },
    );
    const v = r?.[0]?.[0]?.org;
    return v ? bareId(v) : null;
  });
}

/** Walk room → location → school → organization. */
export function resolveOrgIdFromRoom(roomId: string): Promise<string | null> {
  return resolveLink(`room:${roomId}`, async () => {
    const r = await db.query<[Array<{ org: unknown }>]>(
      `SELECT location.school.organization AS org FROM type::thing('rooms', $id) LIMIT 1`,
      { id: roomId },
    );
    const v = r?.[0]?.[0]?.org;
    return v ? bareId(v) : null;
  });
}

/** Class template → school → organization. */
export function resolveOrgIdFromClassTemplate(templateId: string): Promise<string | null> {
  return resolveLink(`class_template:${templateId}`, async () => {
    const r = await db.query<[Array<{ org: unknown }>]>(
      `SELECT school.organization AS org FROM type::thing('class_templates', $id) LIMIT 1`,
      { id: templateId },
    );
    const v = r?.[0]?.[0]?.org;
    return v ? bareId(v) : null;
  });
}

/** Class session → school → organization. */
export function resolveOrgIdFromClassSession(sessionId: string): Promise<string | null> {
  return resolveLink(`class_session:${sessionId}`, async () => {
    const r = await db.query<[Array<{ org: unknown }>]>(
      `SELECT school.organization AS org FROM type::thing('class_sessions', $id) LIMIT 1`,
      { id: sessionId },
    );
    const v = r?.[0]?.[0]?.org;
    return v ? bareId(v) : null;
  });
}

/** Identity passthrough — for routes that already carry `:orgId` in the path. */
export async function resolveOrgIdPassthrough(orgId: string): Promise<string | null> {
  return orgId || null;
}

// ─── Elysia plugin ───────────────────────────────────────────────────────────

export interface SubscriptionGateCtx {
  params?: Record<string, string | undefined> | undefined;
  body?: unknown;
  query?: Record<string, string | undefined> | undefined;
  request: Request;
}

/**
 * Block writes against an org with no active subscription.
 *
 * `orgIdResolver` extracts the org id from the request context. Use one of
 * the `resolveOrgIdFrom*` helpers above; for routes that carry `:orgId`
 * directly, pass `({ params }) => resolveOrgIdPassthrough(params.orgId!)`.
 */
export function requireActiveSubscription(
  orgIdResolver: (ctx: SubscriptionGateCtx) => Promise<string | null>,
) {
  return new Elysia({ name: 'requireActiveSubscription' })
    .onBeforeHandle({ as: 'scoped' }, async ({ request, params, body, query, set }) => {
      // 1. Kill switch.
      if (!env.SUBSCRIPTION_GATE_ENABLED) return;

      // 2. Reads always allowed.
      if (READ_METHODS.has(request.method.toUpperCase())) return;

      // 3. Resolve target org.
      let orgId: string | null = null;
      try {
        orgId = await orgIdResolver({
          request,
          params: params as Record<string, string | undefined>,
          body,
          query: query as Record<string, string | undefined>,
        });
      } catch (err) {
        logger.warn({ err }, 'requireActiveSubscription resolver threw; denying');
      }
      if (!orgId) {
        // Couldn't resolve an org id — fail closed.
        set.status = 402;
        return {
          error: 'Subscription required',
          code: 'SUBSCRIPTION_REQUIRED',
          plan_required: true,
        };
      }

      // 4. Inspect subscription state.
      const sub = await loadActiveSubscription(orgId);
      const allowed = sub !== null && WRITE_ALLOWED.has(sub.status);
      // Special case: cancelled subscriptions still write IF we're inside the
      // paid period (ends_at > now). After ends_at the cron flips to expired.
      if (sub?.status === 'cancelled' && sub.ends_at) {
        if (new Date(sub.ends_at).getTime() <= Date.now()) {
          set.status = 402;
          return {
            error: 'Subscription required',
            code: 'SUBSCRIPTION_REQUIRED',
            plan_required: true,
          };
        }
      }
      if (!allowed) {
        set.status = 402;
        return {
          error: 'Subscription required',
          code: 'SUBSCRIPTION_REQUIRED',
          plan_required: true,
        };
      }
    });
}

// ─── Test escape hatch ───────────────────────────────────────────────────────

/** Wipes the per-request cache. Used by tests that mutate state mid-request. */
export function __resetSubscriptionCacheForTest(): void {
  const cache = subscriptionContext.getStore();
  if (cache) {
    cache.subscriptions.clear();
    cache.entitlements.clear();
  }
}
