import { Elysia } from 'elysia';
import type Stripe from 'stripe';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { getStripe } from '../config/stripe';
import { SubscriptionService } from '../features/subscriptions/service';
import { publishSubscriptionEvent } from '../features/subscriptions/events';
import { auditService } from '../shared/audit';
import { db } from '../config/database';
import { bareId } from '../shared/identity';

/**
 * Stripe webhook ingress.
 *
 * Requirements:
 *   - Raw body for signature verification.
 *   - Reject (400) if the `Stripe-Signature` header is missing or invalid.
 *   - Idempotent on `event.id` — same event re-delivered is a no-op.
 *   - Returns 200 even on DB write failure; we log and rely on a daily
 *     reconciliation cron (tracked separately) to catch drift rather than
 *     forcing Stripe to retry (which would duplicate side effects we've
 *     already committed locally).
 *
 * Mounted in `app.ts` BEFORE the global rate limiter so Stripe's retries
 * aren't accidentally dropped when an ingest spike coincides with a burst
 * of user traffic.
 *
 * Deliberately OUTSIDE the Firebase auth chain — Stripe does not carry an
 * ID token. Signature verification is the only auth.
 */

// ─── In-memory idempotency cache ─────────────────────────────────────────────
//
// Small LRU bounded to 1024 entries. The authoritative dedupe check is
// `SubscriptionService.hasSeenEvent()` against `subscriptions.last_event_id`;
// this cache exists to absorb bursts (Stripe retries the same event within
// seconds) without hammering the DB.

const SEEN_MAX = 1024;
const seenEvents = new Map<string, number>(); // event_id -> last seen epoch ms

function markSeen(eventId: string): void {
  if (seenEvents.size >= SEEN_MAX) {
    // Drop the oldest insertion (JS Map iteration is insertion-ordered).
    const oldest = seenEvents.keys().next().value;
    if (oldest !== undefined) seenEvents.delete(oldest);
  }
  seenEvents.set(eventId, Date.now());
}

function hasSeen(eventId: string): boolean {
  return seenEvents.has(eventId);
}

// ─── Controller ──────────────────────────────────────────────────────────────

const subscriptionService = new SubscriptionService();

export const stripeWebhookController = new Elysia({ prefix: '/webhooks', name: 'stripe-webhook' })
  .post(
    '/stripe',
    async ({ request, headers, set }) => {
      // 1. Stripe SDK configured?
      const stripe = getStripe();
      if (!stripe) {
        logger.warn('stripe webhook received but STRIPE_SECRET_KEY is not set');
        set.status = 503;
        return { error: 'Stripe is not configured', code: 'STRIPE_NOT_CONFIGURED' };
      }
      if (!env.STRIPE_WEBHOOK_SECRET) {
        logger.warn('stripe webhook received but STRIPE_WEBHOOK_SECRET is not set');
        set.status = 503;
        return { error: 'Stripe webhook secret is not configured', code: 'STRIPE_WEBHOOK_NOT_CONFIGURED' };
      }

      // 2. Raw body (Bun exposes .text() on the Request).
      const rawBody = await request.text();

      // 3. Signature verification.
      const sig = headers['stripe-signature'];
      if (!sig) {
        set.status = 400;
        return { error: 'Missing Stripe-Signature header', code: 'INVALID_SIGNATURE' };
      }
      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(rawBody, sig, env.STRIPE_WEBHOOK_SECRET);
      } catch (err: any) {
        logger.warn({ err: err?.message }, 'stripe webhook signature verification failed');
        set.status = 400;
        return { error: 'Invalid signature', code: 'INVALID_SIGNATURE' };
      }

      // 4. Idempotency — cache first, then DB.
      if (hasSeen(event.id)) {
        return { ok: true, idempotent: true };
      }
      if (await subscriptionService.hasSeenEvent(event.id)) {
        markSeen(event.id);
        return { ok: true, idempotent: true };
      }

      // 5. Route on event type.
      try {
        switch (event.type) {
          case 'checkout.session.completed':
            await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, event.id, stripe);
            break;
          case 'customer.subscription.updated':
            await handleSubscriptionUpdated(event.data.object as Stripe.Subscription, event.id);
            break;
          case 'invoice.payment_failed':
            await handlePaymentFailed(event.data.object as Stripe.Invoice, event.id);
            break;
          case 'customer.subscription.deleted':
            await handleSubscriptionDeleted(event.data.object as Stripe.Subscription, event.id);
            break;
          default:
            // Unhandled events are not errors — Stripe sends dozens of types
            // we don't care about. Ack and move on.
            logger.debug({ type: event.type, id: event.id }, 'stripe webhook: unhandled event type');
        }
      } catch (err: any) {
        logger.error({ err: err?.message, eventId: event.id, type: event.type }, 'stripe webhook handler threw');
        // Still ack: duplicating side effects via Stripe retry is worse than
        // trusting reconciliation to catch drift.
      }
      markSeen(event.id);
      return { ok: true };
    },
    {
      // Disable TypeBox body parsing — we need the raw text for signature verification.
      parse: 'text',
    },
  );

// ─── Event handlers ──────────────────────────────────────────────────────────

/**
 * checkout.session.completed — first activation (or re-subscription after
 * a lapse). The session carries `metadata.org_id` which we set when we
 * created it in `SubscriptionService.startCheckout`.
 */
async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session,
  eventId: string,
  stripe: Stripe,
): Promise<void> {
  const orgId = session.metadata?.org_id;
  const planSlug = session.metadata?.plan_slug;
  const stripeSubId = typeof session.subscription === 'string'
    ? session.subscription
    : session.subscription?.id;
  const stripeCustomerId = typeof session.customer === 'string'
    ? session.customer
    : session.customer?.id;

  if (!orgId || !planSlug || !stripeSubId || !stripeCustomerId) {
    logger.warn({ eventId, sessionId: session.id }, 'checkout.session.completed missing required metadata/subscription');
    return;
  }

  // Resolve plan slug → id.
  const planRes = await db.query<[Array<{ id: unknown }>]>(
    `SELECT id FROM subscription_plans WHERE slug = $slug LIMIT 1`,
    { slug: planSlug },
  );
  const planId = planRes?.[0]?.[0]?.id;
  if (!planId) {
    logger.error({ eventId, planSlug }, 'checkout.session.completed references unknown plan');
    return;
  }

  // Retrieve the Stripe subscription so we get its real status + cancel flag.
  const stripeSub = await stripe.subscriptions.retrieve(stripeSubId);

  const upserted = await subscriptionService.upsertFromStripe({
    orgId,
    planId: bareId(planId),
    stripeCustomerId,
    stripeSubscriptionId: stripeSubId,
    status: 'active',
    eventId,
    cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
    forceStartsAt: new Date(), // first activation anchors the 12-month term now
  });

  // Attach add-on relation rows for every non-plan Subscription Item.
  await attachAddonsFromStripe(upserted.id, stripeSub);

  // Audit + publish lifecycle event for the notifications consumer.
  await auditService.record({
    action: 'subscription.created',
    actor: 'system',
    target_kind: 'subscription',
    target_id: upserted.id,
    details: JSON.stringify({ plan_slug: planSlug, ends_at: upserted.ends_at, stripe_subscription_id: stripeSubId }),
    scope: { organizationId: orgId },
  });
  publishSubscriptionEvent('subscription.created', {
    id: upserted.id,
    organizationId: orgId,
    ends_at: upserted.ends_at,
  });
}

/**
 * customer.subscription.updated — reflects renewal (`current_period_start`
 * advanced) or mid-term changes (`cancel_at_period_end`, item list).
 */
async function handleSubscriptionUpdated(
  stripeSub: Stripe.Subscription,
  eventId: string,
): Promise<void> {
  const local = await subscriptionService.findByStripeSubscriptionId(stripeSub.id);
  if (!local) {
    logger.warn({ eventId, stripeSubId: stripeSub.id }, 'customer.subscription.updated for unknown subscription');
    return;
  }

  // Stripe-cancel status means we've been deleted; handle under .deleted.
  if (stripeSub.status === 'canceled') return;

  // `current_period_start` exists on the Stripe API payload but the SDK
  // 22.x TS type moved it off the top-level Subscription. Cast is safe —
  // we've pinned the apiVersion.
  const periodStart = new Date(((stripeSub as any).current_period_start as number) * 1000);
  const localStart = new Date(local.starts_at);
  const advanced = periodStart.getTime() > localStart.getTime();

  const upserted = await subscriptionService.upsertFromStripe({
    orgId: local.organization,
    planId: local.plan,
    stripeCustomerId: local.stripe_customer_id,
    stripeSubscriptionId: stripeSub.id,
    status: stripeSub.cancel_at_period_end ? 'cancelled' : 'active',
    eventId,
    cancelAtPeriodEnd: stripeSub.cancel_at_period_end,
    ...(advanced ? { forceStartsAt: periodStart } : {}),
  });

  // Reconcile add-on rows against Stripe's item list.
  await reconcileAddonsWithStripe(upserted.id, stripeSub);

  if (advanced) {
    await auditService.record({
      action: 'subscription.renewed',
      actor: 'system',
      target_kind: 'subscription',
      target_id: upserted.id,
      details: JSON.stringify({ previous_ends_at: local.ends_at, new_ends_at: upserted.ends_at }),
      scope: { organizationId: local.organization },
    });
    publishSubscriptionEvent('subscription.renewed', {
      id: upserted.id,
      organizationId: local.organization,
      ends_at: upserted.ends_at,
    });
  }
}

/** invoice.payment_failed — flip to past_due, notify the owner. */
async function handlePaymentFailed(
  invoice: Stripe.Invoice,
  eventId: string,
): Promise<void> {
  // `invoice.subscription` is deprecated on newer API versions in favour
  // of `invoice.parent.subscription_details.subscription`; older payloads
  // still have the top-level field. Try both.
  const invAny = invoice as any;
  const stripeSubId: string | undefined =
    (typeof invAny.subscription === 'string' ? invAny.subscription : invAny.subscription?.id)
    ?? (typeof invAny.parent?.subscription_details?.subscription === 'string'
        ? invAny.parent.subscription_details.subscription
        : invAny.parent?.subscription_details?.subscription?.id);
  if (!stripeSubId) return;

  const updated = await subscriptionService.markPastDue(stripeSubId, eventId);
  if (!updated) {
    logger.warn({ eventId, stripeSubId }, 'invoice.payment_failed for unknown subscription');
    return;
  }

  await auditService.record({
    action: 'subscription.payment_failed',
    actor: 'system',
    target_kind: 'subscription',
    target_id: updated.id,
    details: JSON.stringify({
      stripe_invoice_id: invoice.id,
      amount_due_cents: invoice.amount_due,
    }),
    scope: { organizationId: updated.organization },
  });
  publishSubscriptionEvent('subscription.payment_failed', {
    id: updated.id,
    organizationId: updated.organization,
    stripe_invoice_id: invoice.id,
  });
}

/** customer.subscription.deleted — final expiry, notify + audit. */
async function handleSubscriptionDeleted(
  stripeSub: Stripe.Subscription,
  eventId: string,
): Promise<void> {
  const updated = await subscriptionService.markExpired(stripeSub.id, eventId);
  if (!updated) {
    logger.warn({ eventId, stripeSubId: stripeSub.id }, 'customer.subscription.deleted for unknown subscription');
    return;
  }

  await auditService.record({
    action: 'subscription.expired',
    actor: 'system',
    target_kind: 'subscription',
    target_id: updated.id,
    scope: { organizationId: updated.organization },
  });
  publishSubscriptionEvent('subscription.expired', {
    id: updated.id,
    organizationId: updated.organization,
  });
}

// ─── Add-on relation reconciliation ──────────────────────────────────────────

/**
 * On first activation, create an add-on relation row for every non-plan
 * Subscription Item. The plan item is identified by its price matching
 * the plan row's `stripe_price_id`; everything else is an add-on.
 */
async function attachAddonsFromStripe(subscriptionId: string, stripeSub: Stripe.Subscription): Promise<void> {
  // Resolve the plan's price id so we can skip it.
  const planPriceId = await lookupPlanPriceId(subscriptionId);

  for (const item of stripeSub.items.data) {
    if (item.price.id === planPriceId) continue;
    const addonId = await lookupAddonIdByPriceId(item.price.id);
    if (!addonId) continue;
    try {
      await subscriptionService.attachAddonRelation(subscriptionId, addonId, item.quantity ?? 1);
    } catch (err) {
      logger.warn({ err, subscriptionId, addonId }, 'attachAddonRelation failed; continuing');
    }
  }
}

/** Replace local add-on relation rows with whatever Stripe currently reports. */
async function reconcileAddonsWithStripe(subscriptionId: string, stripeSub: Stripe.Subscription): Promise<void> {
  await db.query(
    `DELETE subscription_addons_attached WHERE in = type::thing('subscriptions', $sid)`,
    { sid: subscriptionId },
  );
  await attachAddonsFromStripe(subscriptionId, stripeSub);
}

async function lookupPlanPriceId(subscriptionId: string): Promise<string | null> {
  const r = await db.query<[Array<{ price: string }>]>(
    `SELECT plan.stripe_price_id AS price FROM type::thing('subscriptions', $sid) LIMIT 1`,
    { sid: subscriptionId },
  );
  return r?.[0]?.[0]?.price ?? null;
}

async function lookupAddonIdByPriceId(priceId: string): Promise<string | null> {
  const r = await db.query<[Array<{ id: unknown }>]>(
    `SELECT id FROM subscription_addons WHERE stripe_price_id = $pid LIMIT 1`,
    { pid: priceId },
  );
  const id = r?.[0]?.[0]?.id;
  return id ? bareId(id) : null;
}
