import { SubscriptionPlanRepository } from './repository';
import type { SubscriptionPlan, CreateSubscriptionPlanDto, UpdateSubscriptionPlanDto } from './types';
import { sanitizeSubscriptionPlanInput } from './types';
import { AppError, NotFoundError } from '../../shared/errors';
import { publishSubscriptionPlanEvent } from './events';
import { getStripe } from '../../config/stripe';
import { logger } from '../../config/logger';
import { auditService } from '../../shared/audit';
import { bareId } from '../../shared/identity';

export class SubscriptionPlanService {
  constructor(
    private readonly repository: SubscriptionPlanRepository = new SubscriptionPlanRepository(),
  ) {}

  async findAll(): Promise<SubscriptionPlan[]> {
    const rows = await this.repository.findAll();
    return rows.map((r) => normalize(r));
  }

  /** Active plans only, sorted for the public pricing page. */
  async findActive(): Promise<SubscriptionPlan[]> {
    const all = await this.findAll();
    return all
      .filter((p) => p.active)
      .sort((a, b) => (a.sort_order - b.sort_order) || (a.annual_price_cents - b.annual_price_cents));
  }

  async findById(id: string): Promise<SubscriptionPlan> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('SubscriptionPlan');
    return normalize(item);
  }

  /**
   * Create a plan. When `STRIPE_SECRET_KEY` is configured, validates the
   * supplied `stripe_price_id` against Stripe via `prices.retrieve` so a
   * typo at admin-time fails fast rather than at first checkout.
   */
  async create(data: CreateSubscriptionPlanDto, actorProfileId: string): Promise<SubscriptionPlan> {
    await assertStripePriceExists(data.stripe_price_id);
    const result = await this.repository.create(sanitizeSubscriptionPlanInput(data) as CreateSubscriptionPlanDto);
    const id = bareId((result as any).id);
    publishSubscriptionPlanEvent('subscription_plans.created', { id });
    await auditService.record({
      action: 'platform.plan_created',
      actor: actorProfileId,
      target_kind: 'subscription_plan',
      target_id: id,
      details: JSON.stringify({ slug: data.slug, annual_price_cents: data.annual_price_cents }),
    });
    return normalize(result);
  }

  async update(id: string, data: UpdateSubscriptionPlanDto, actorProfileId: string): Promise<SubscriptionPlan> {
    await this.findById(id);
    if (data.stripe_price_id !== undefined) {
      await assertStripePriceExists(data.stripe_price_id);
    }
    const updated = await this.repository.update(id, sanitizeSubscriptionPlanInput(data));
    if (!updated) throw new NotFoundError('SubscriptionPlan');
    publishSubscriptionPlanEvent('subscription_plans.updated', { id });
    await auditService.record({
      action: 'platform.plan_updated',
      actor: actorProfileId,
      target_kind: 'subscription_plan',
      target_id: id,
      details: JSON.stringify(Object.keys(data)),
    });
    return normalize(updated);
  }

  async delete(id: string, actorProfileId: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.repository.delete(id);
    publishSubscriptionPlanEvent('subscription_plans.deleted', { id });
    await auditService.record({
      action: 'platform.plan_updated',
      actor: actorProfileId,
      target_kind: 'subscription_plan',
      target_id: id,
      details: JSON.stringify({ deleted: true }),
    });
    return { deleted: true };
  }
}

/** Coerce SurrealDB record id and any odd shape into the response model. */
function normalize(row: SubscriptionPlan): SubscriptionPlan {
  return {
    ...row,
    id: bareId((row as any).id),
    entitlements: (row.entitlements ?? {}) as SubscriptionPlan['entitlements'],
  };
}

/**
 * Validate a Stripe Price id against Stripe. No-op when Stripe isn't
 * configured (dev/test) — returns silently. Throws AppError(422) on
 * Stripe rejection so the controller surfaces a clean validation error.
 */
async function assertStripePriceExists(priceId: string): Promise<void> {
  // Empty string sentinel ("founding" comp plan) skips the check —
  // we never charge through Stripe for those.
  if (!priceId) return;
  const stripe = getStripe();
  if (!stripe) return;
  try {
    await stripe.prices.retrieve(priceId);
  } catch (err: any) {
    logger.warn({ err: err?.message, priceId }, 'Stripe prices.retrieve failed');
    throw new AppError(`Stripe price '${priceId}' not found`, 422, 'INVALID_STRIPE_PRICE_ID');
  }
}
