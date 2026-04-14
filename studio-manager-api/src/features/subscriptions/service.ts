import { db } from '../../config/database';
import { SubscriptionRepository } from './repository';
import type { Subscription, SubscriptionStatus, StartCheckoutDto } from './types';
import { AppError, NotFoundError, ConflictError, ValidationError } from '../../shared/errors';
import { getStripe } from '../../config/stripe';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { auditService } from '../../shared/audit';
import { bareId } from '../../shared/identity';
import type { SubscriptionPlan, Entitlements } from '../subscription_plans/types';
import type { SubscriptionAddon, AddonKind } from '../subscription_addons/types';

/**
 * Subscription service.
 *
 * Two surfaces:
 *   - **Org-owner-facing** — Stripe Checkout, cancel/resume, addon attach/
 *     detach, billing portal, read. Take an `actorProfileId` for audit;
 *     ReBAC enforcement is the controller's job.
 *   - **Webhook-facing** — `upsertFromStripe()`, `markPastDue()`,
 *     `markExpired()`. Called from `webhooks/stripe.ts`.
 *
 * The 12-month term is stamped locally — every time we create or renew, we
 * compute `ends_at = starts_at + 12 calendar months` regardless of what
 * Stripe sent. That contract lives in our DB, not in Stripe.
 */
export class SubscriptionService {
  constructor(
    private readonly repository: SubscriptionRepository = new SubscriptionRepository(),
  ) {}

  // ─── Org-owner-facing ──────────────────────────────────────────────────────

  async findByOrg(orgId: string): Promise<Subscription | null> {
    const result = await db.query<[Array<Record<string, unknown>>]>(
      `SELECT * FROM subscriptions WHERE organization = type::thing('organizations', $oid) LIMIT 1`,
      { oid: orgId },
    );
    const raw = result?.[0]?.[0];
    return raw ? normalize(raw) : null;
  }

  /**
   * Read with attached add-ons + the resolved plan + effective entitlements.
   * Reads through to Stripe when the local row's `last_event_at` is older
   * than 1 hour.
   */
  async readForOwner(orgId: string): Promise<{
    subscription: Subscription;
    plan: Pick<SubscriptionPlan, 'id' | 'slug' | 'name' | 'annual_price_cents' | 'currency' | 'entitlements'>;
    addons: Array<{ slug: string; name: string; addon_kind: AddonKind; quantity: number; entitlements: Entitlements }>;
    entitlements_effective: Entitlements;
  }> {
    let sub = await this.findByOrg(orgId);
    if (!sub) throw new NotFoundError('Subscription');

    sub = await this.refreshFromStripeIfStale(sub);

    const planRows = await db.query<[Array<Record<string, unknown>>]>(
      `SELECT id, slug, name, annual_price_cents, currency, entitlements FROM type::thing('subscription_plans', $pid) LIMIT 1`,
      { pid: sub.plan },
    );
    const planRaw = planRows?.[0]?.[0];
    if (!planRaw) throw new NotFoundError('SubscriptionPlan');
    const plan = {
      id: bareId(planRaw.id),
      slug: String(planRaw.slug),
      name: String(planRaw.name),
      annual_price_cents: Number(planRaw.annual_price_cents),
      currency: String(planRaw.currency),
      entitlements: (planRaw.entitlements as Entitlements) ?? {},
    };

    const addonRows = await db.query<[Array<Record<string, unknown>>]>(
      `SELECT
          quantity,
          out.slug AS slug,
          out.name AS name,
          out.addon_kind AS addon_kind,
          out.entitlements AS entitlements
        FROM subscription_addons_attached
        WHERE in = type::thing('subscriptions', $sid)`,
      { sid: sub.id },
    );
    const addons = (addonRows?.[0] ?? []).map((row) => ({
      slug: String(row.slug),
      name: String(row.name),
      addon_kind: row.addon_kind as AddonKind,
      quantity: Number(row.quantity),
      entitlements: (row.entitlements as Entitlements) ?? {},
    }));

    const entitlements_effective = mergeEntitlements(plan.entitlements, addons);
    return { subscription: sub, plan, addons, entitlements_effective };
  }

  /** Redacted shape for non-owner members. */
  async readForMember(orgId: string): Promise<{ status: SubscriptionStatus; plan_slug: string; ends_at: string } | null> {
    const sub = await this.findByOrg(orgId);
    if (!sub) return null;
    const planRows = await db.query<[Array<{ slug: string }>]>(
      `SELECT slug FROM type::thing('subscription_plans', $pid) LIMIT 1`,
      { pid: sub.plan },
    );
    const slug = planRows?.[0]?.[0]?.slug ?? '';
    return { status: sub.status, plan_slug: slug, ends_at: sub.ends_at };
  }

  /**
   * Create a Stripe Checkout session for plan + add-ons. Returns the
   * hosted Checkout URL. Refuses if the org already has an `active`
   * subscription that isn't pending cancellation.
   */
  async startCheckout(
    orgId: string,
    actorProfileId: string,
    body: StartCheckoutDto,
  ): Promise<{ checkout_url: string; session_id: string }> {
    const stripe = requireStripe();

    const existing = await this.findByOrg(orgId);
    if (existing && existing.status === 'active' && !existing.cancel_at_period_end) {
      throw new ConflictError('Organization already has an active subscription');
    }

    const planRows = await db.query<[Array<{ id: unknown; stripe_price_id: string; active: boolean }>]>(
      `SELECT id, stripe_price_id, active FROM subscription_plans WHERE slug = $slug LIMIT 1`,
      { slug: body.plan_slug },
    );
    const plan = planRows?.[0]?.[0];
    if (!plan) throw new NotFoundError(`Plan '${body.plan_slug}'`);
    if (!plan.active) throw new AppError('Plan is inactive', 422, 'PLAN_INACTIVE');

    const lineItems: Array<{ price: string; quantity?: number }> = [
      { price: plan.stripe_price_id, quantity: 1 },
    ];

    for (const a of body.addons ?? []) {
      const addonRows = await db.query<[Array<{ stripe_price_id: string; active: boolean }>]>(
        `SELECT stripe_price_id, active FROM subscription_addons WHERE slug = $slug LIMIT 1`,
        { slug: a.slug },
      );
      const addon = addonRows?.[0]?.[0];
      if (!addon) throw new NotFoundError(`Add-on '${a.slug}'`);
      if (!addon.active) throw new AppError(`Add-on '${a.slug}' is inactive`, 422, 'ADDON_INACTIVE');
      lineItems.push({ price: addon.stripe_price_id, quantity: a.quantity });
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: lineItems,
      success_url: env.STRIPE_CHECKOUT_SUCCESS_URL,
      cancel_url: env.STRIPE_CHECKOUT_CANCEL_URL,
      metadata: { org_id: orgId, plan_slug: body.plan_slug },
      ...(existing?.stripe_customer_id ? { customer: existing.stripe_customer_id } : {}),
    });

    if (!session.url) {
      throw new AppError('Stripe Checkout session has no URL', 502, 'STRIPE_NO_URL');
    }

    await auditService.record({
      action: 'subscription.created',
      actor: actorProfileId,
      target_kind: 'subscription',
      target_id: existing?.id ?? '',
      details: JSON.stringify({ stage: 'checkout_initiated', plan_slug: body.plan_slug, session_id: session.id }),
      scope: { organizationId: orgId },
    });

    return { checkout_url: session.url, session_id: session.id };
  }

  /** Cancel at period end. Status flips to `cancelled` immediately;
   *  writes still allowed until `ends_at` (gate handles the cutover). */
  async cancel(orgId: string, actorProfileId: string): Promise<Subscription> {
    const stripe = requireStripe();
    const sub = await this.findByOrg(orgId);
    if (!sub) throw new NotFoundError('Subscription');
    if (sub.status === 'expired') throw new AppError('Subscription already expired', 409, 'SUBSCRIPTION_EXPIRED');

    await stripe.subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: true });
    const updated = await this.repository.update(sub.id, {
      cancel_at_period_end: true,
      status: 'cancelled',
    } as any);
    if (!updated) throw new NotFoundError('Subscription');

    await auditService.record({
      action: 'subscription.cancelled',
      actor: actorProfileId,
      target_kind: 'subscription',
      target_id: sub.id,
      details: JSON.stringify({ effective_at: sub.ends_at }),
      scope: { organizationId: orgId },
    });
    return normalize(updated as unknown as Record<string, unknown>);
  }

  /** Reverse a pending cancellation while still inside the paid period. */
  async resume(orgId: string, _actorProfileId: string): Promise<Subscription> {
    const stripe = requireStripe();
    const sub = await this.findByOrg(orgId);
    if (!sub) throw new NotFoundError('Subscription');
    if (!sub.cancel_at_period_end) {
      throw new AppError('Subscription is not pending cancellation', 409, 'NOT_CANCELLED');
    }

    await stripe.subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: false });
    const updated = await this.repository.update(sub.id, {
      cancel_at_period_end: false,
      status: 'active',
    } as any);
    if (!updated) throw new NotFoundError('Subscription');
    return normalize(updated as unknown as Record<string, unknown>);
  }

  async attachAddon(orgId: string, actorProfileId: string, addonSlug: string, quantity: number): Promise<{ ok: true }> {
    const stripe = requireStripe();
    const sub = await this.findByOrg(orgId);
    if (!sub) throw new NotFoundError('Subscription');

    const addonRows = await db.query<[Array<{ stripe_price_id: string; active: boolean }>]>(
      `SELECT stripe_price_id, active FROM subscription_addons WHERE slug = $slug LIMIT 1`,
      { slug: addonSlug },
    );
    const addon = addonRows?.[0]?.[0];
    if (!addon) throw new NotFoundError(`Add-on '${addonSlug}'`);
    if (!addon.active) throw new AppError(`Add-on '${addonSlug}' is inactive`, 422, 'ADDON_INACTIVE');

    await stripe.subscriptions.update(sub.stripe_subscription_id, {
      items: [{ price: addon.stripe_price_id, quantity }],
      proration_behavior: 'create_prorations',
    });

    await auditService.record({
      action: 'subscription.renewed',
      actor: actorProfileId,
      target_kind: 'subscription',
      target_id: sub.id,
      details: JSON.stringify({ addon_attached: addonSlug, quantity }),
      scope: { organizationId: orgId },
    });
    return { ok: true };
  }

  async detachAddon(orgId: string, actorProfileId: string, addonSlug: string): Promise<{ ok: true }> {
    const stripe = requireStripe();
    const sub = await this.findByOrg(orgId);
    if (!sub) throw new NotFoundError('Subscription');

    const stripeSub = await stripe.subscriptions.retrieve(sub.stripe_subscription_id);
    const addonRows = await db.query<[Array<{ stripe_price_id: string }>]>(
      `SELECT stripe_price_id FROM subscription_addons WHERE slug = $slug LIMIT 1`,
      { slug: addonSlug },
    );
    const targetPrice = addonRows?.[0]?.[0]?.stripe_price_id;
    if (!targetPrice) throw new NotFoundError(`Add-on '${addonSlug}'`);
    const item = stripeSub.items.data.find((i) => i.price.id === targetPrice);
    if (!item) throw new NotFoundError(`Add-on '${addonSlug}' is not attached`);

    await stripe.subscriptionItems.del(item.id, { proration_behavior: 'create_prorations' });

    await db.query(
      `DELETE subscription_addons_attached
        WHERE in = type::thing('subscriptions', $sid)
          AND out = (SELECT VALUE id FROM subscription_addons WHERE slug = $slug LIMIT 1)[0]`,
      { sid: sub.id, slug: addonSlug },
    );

    await auditService.record({
      action: 'subscription.renewed',
      actor: actorProfileId,
      target_kind: 'subscription',
      target_id: sub.id,
      details: JSON.stringify({ addon_detached: addonSlug }),
      scope: { organizationId: orgId },
    });
    return { ok: true };
  }

  async createPortalSession(orgId: string): Promise<{ portal_url: string }> {
    const stripe = requireStripe();
    const sub = await this.findByOrg(orgId);
    if (!sub) throw new NotFoundError('Subscription');
    const portal = await stripe.billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: env.STRIPE_CUSTOMER_PORTAL_RETURN_URL,
    });
    return { portal_url: portal.url };
  }

  // ─── Webhook-facing ────────────────────────────────────────────────────────

  /**
   * Upsert the org's subscription from Stripe state. `ends_at = starts_at +
   * 12 calendar months` regardless of what Stripe sent.
   */
  async upsertFromStripe(args: {
    orgId: string;
    planId: string;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
    status: SubscriptionStatus;
    eventId: string;
    cancelAtPeriodEnd?: boolean;
    forceStartsAt?: Date;
  }): Promise<Subscription> {
    const existing = await this.findByOrg(args.orgId);
    const now = new Date();
    const startsAt = args.forceStartsAt ?? (existing ? new Date(existing.starts_at) : now);
    const endsAt = addMonths(startsAt, 12);

    const payload = {
      organization: `organizations:${args.orgId}`,
      plan: `subscription_plans:${args.planId}`,
      status: args.status,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      cancel_at_period_end: args.cancelAtPeriodEnd ?? false,
      stripe_customer_id: args.stripeCustomerId,
      stripe_subscription_id: args.stripeSubscriptionId,
      last_event_at: now.toISOString(),
      last_event_id: args.eventId,
    };

    if (existing) {
      const updated = await this.repository.update(existing.id, payload as any);
      if (!updated) throw new NotFoundError('Subscription');
      return normalize(updated as unknown as Record<string, unknown>);
    }
    const created = await this.repository.create(payload as any);
    return normalize(created as unknown as Record<string, unknown>);
  }

  async markPastDue(stripeSubscriptionId: string, eventId: string): Promise<Subscription | null> {
    const sub = await this.findByStripeSubscriptionId(stripeSubscriptionId);
    if (!sub) return null;
    const updated = await this.repository.update(sub.id, {
      status: 'past_due',
      last_event_at: new Date().toISOString(),
      last_event_id: eventId,
    } as any);
    return updated ? normalize(updated as unknown as Record<string, unknown>) : null;
  }

  async markExpired(stripeSubscriptionId: string, eventId: string): Promise<Subscription | null> {
    const sub = await this.findByStripeSubscriptionId(stripeSubscriptionId);
    if (!sub) return null;
    const updated = await this.repository.update(sub.id, {
      status: 'expired',
      last_event_at: new Date().toISOString(),
      last_event_id: eventId,
    } as any);
    return updated ? normalize(updated as unknown as Record<string, unknown>) : null;
  }

  async findByStripeSubscriptionId(stripeSubId: string): Promise<Subscription | null> {
    const result = await db.query<[Array<Record<string, unknown>>]>(
      `SELECT * FROM subscriptions WHERE stripe_subscription_id = $sid LIMIT 1`,
      { sid: stripeSubId },
    );
    const raw = result?.[0]?.[0];
    return raw ? normalize(raw) : null;
  }

  async hasSeenEvent(eventId: string): Promise<boolean> {
    const result = await db.query<[Array<{ id: unknown }>]>(
      `SELECT id FROM subscriptions WHERE last_event_id = $eid LIMIT 1`,
      { eid: eventId },
    );
    return (result?.[0]?.length ?? 0) > 0;
  }

  /** Attach an add-on relation row in response to `customer.subscription.updated`. */
  async attachAddonRelation(subscriptionId: string, addonId: string, quantity: number): Promise<void> {
    await db.query(
      `RELATE type::thing('subscriptions', $sid)->subscription_addons_attached->type::thing('subscription_addons', $aid)
         CONTENT { quantity: $q }`,
      { sid: subscriptionId, aid: addonId, q: quantity },
    );
  }

  // ─── Read-through ──────────────────────────────────────────────────────────

  async refreshFromStripeIfStale(sub: Subscription): Promise<Subscription> {
    const stripe = getStripe();
    if (!stripe) return sub;
    const lastEventMs = sub.last_event_at ? new Date(sub.last_event_at).getTime() : 0;
    if (Date.now() - lastEventMs < 60 * 60 * 1000) return sub;
    try {
      const stripeSub = await stripe.subscriptions.retrieve(sub.stripe_subscription_id);
      const status = mapStripeStatus(stripeSub.status);
      const updated = await this.repository.update(sub.id, {
        status,
        cancel_at_period_end: stripeSub.cancel_at_period_end,
        last_event_at: new Date().toISOString(),
      } as any);
      return updated ? normalize(updated as unknown as Record<string, unknown>) : sub;
    } catch (err) {
      logger.warn({ err, subId: sub.id }, 'refreshFromStripeIfStale failed; serving cached row');
      return sub;
    }
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function requireStripe() {
  const s = getStripe();
  if (!s) throw new AppError('Stripe is not configured', 503, 'STRIPE_NOT_CONFIGURED');
  return s;
}

function normalize(raw: Record<string, unknown>): Subscription {
  const status = String(raw.status);
  if (!isStatus(status)) {
    throw new ValidationError(`Unknown subscription status from DB: '${status}'`);
  }
  return {
    id: bareId(raw.id),
    organization: bareId(raw.organization),
    plan: bareId(raw.plan),
    status,
    starts_at: String(raw.starts_at),
    ends_at: String(raw.ends_at),
    cancel_at_period_end: Boolean(raw.cancel_at_period_end),
    stripe_customer_id: String(raw.stripe_customer_id ?? ''),
    stripe_subscription_id: String(raw.stripe_subscription_id ?? ''),
    last_event_at: raw.last_event_at ? String(raw.last_event_at) : undefined,
    last_event_id: raw.last_event_id ? String(raw.last_event_id) : undefined,
    created_at: String(raw.created_at),
    updated_at: String(raw.updated_at),
  };
}

function isStatus(s: string): s is SubscriptionStatus {
  return s === 'pending' || s === 'active' || s === 'past_due' || s === 'cancelled' || s === 'expired';
}

/** Add `n` calendar months. Mar 31 + 1mo → Apr 30 (clamped to last day). */
function addMonths(d: Date, n: number): Date {
  const out = new Date(d.getTime());
  const day = out.getUTCDate();
  out.setUTCMonth(out.getUTCMonth() + n);
  if (out.getUTCDate() !== day) out.setUTCDate(0);
  return out;
}

function mapStripeStatus(s: string): SubscriptionStatus {
  if (s === 'active' || s === 'trialing') return 'active';
  if (s === 'past_due' || s === 'unpaid') return 'past_due';
  if (s === 'canceled') return 'expired';
  return 'pending';
}

function mergeEntitlements(
  base: Entitlements,
  addons: Array<{ entitlements: Entitlements; quantity: number; addon_kind: AddonKind }>,
): Entitlements {
  const out: Entitlements = { ...base };
  for (const a of addons) {
    for (const [k, v] of Object.entries(a.entitlements)) {
      if (typeof v === 'number' && a.addon_kind !== 'feature_pack') {
        const prev = typeof out[k] === 'number' ? (out[k] as number) : 0;
        out[k] = prev + v * a.quantity;
      } else if (Array.isArray(v)) {
        const prev = Array.isArray(out[k]) ? (out[k] as unknown[]) : [];
        const seen = new Set(prev.map((x) => JSON.stringify(x)));
        const merged = [...prev];
        for (const x of v) {
          const key = JSON.stringify(x);
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(x);
          }
        }
        out[k] = merged;
      } else {
        out[k] = v;
      }
    }
  }
  return out;
}
