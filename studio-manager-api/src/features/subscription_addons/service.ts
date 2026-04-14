import { SubscriptionAddonRepository } from './repository';
import type { SubscriptionAddon, CreateSubscriptionAddonDto, UpdateSubscriptionAddonDto } from './types';
import { sanitizeSubscriptionAddonInput } from './types';
import { AppError, NotFoundError } from '../../shared/errors';
import { publishSubscriptionAddonEvent } from './events';
import { getStripe } from '../../config/stripe';
import { logger } from '../../config/logger';
import { auditService } from '../../shared/audit';
import { bareId } from '../../shared/identity';

export class SubscriptionAddonService {
  constructor(
    private readonly repository: SubscriptionAddonRepository = new SubscriptionAddonRepository(),
  ) {}

  async findAll(): Promise<SubscriptionAddon[]> {
    const rows = await this.repository.findAll();
    return rows.map((r) => normalize(r));
  }

  async findActive(): Promise<SubscriptionAddon[]> {
    const all = await this.findAll();
    return all
      .filter((a) => a.active)
      .sort((a, b) => (a.sort_order - b.sort_order) || (a.annual_price_cents - b.annual_price_cents));
  }

  async findById(id: string): Promise<SubscriptionAddon> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('SubscriptionAddon');
    return normalize(item);
  }

  async create(data: CreateSubscriptionAddonDto, actorProfileId: string): Promise<SubscriptionAddon> {
    await assertStripePriceExists(data.stripe_price_id);
    const result = await this.repository.create(sanitizeSubscriptionAddonInput(data) as CreateSubscriptionAddonDto);
    const id = bareId((result as any).id);
    publishSubscriptionAddonEvent('subscription_addons.created', { id });
    await auditService.record({
      action: 'platform.addon_created',
      actor: actorProfileId,
      target_kind: 'subscription_addon',
      target_id: id,
      details: JSON.stringify({ slug: data.slug, addon_kind: data.addon_kind }),
    });
    return normalize(result);
  }

  async update(id: string, data: UpdateSubscriptionAddonDto, actorProfileId: string): Promise<SubscriptionAddon> {
    await this.findById(id);
    if (data.stripe_price_id !== undefined) {
      await assertStripePriceExists(data.stripe_price_id);
    }
    const updated = await this.repository.update(id, sanitizeSubscriptionAddonInput(data));
    if (!updated) throw new NotFoundError('SubscriptionAddon');
    publishSubscriptionAddonEvent('subscription_addons.updated', { id });
    await auditService.record({
      action: 'platform.addon_updated',
      actor: actorProfileId,
      target_kind: 'subscription_addon',
      target_id: id,
      details: JSON.stringify(Object.keys(data)),
    });
    return normalize(updated);
  }

  async delete(id: string, actorProfileId: string): Promise<{ deleted: boolean }> {
    await this.findById(id);
    await this.repository.delete(id);
    publishSubscriptionAddonEvent('subscription_addons.deleted', { id });
    await auditService.record({
      action: 'platform.addon_updated',
      actor: actorProfileId,
      target_kind: 'subscription_addon',
      target_id: id,
      details: JSON.stringify({ deleted: true }),
    });
    return { deleted: true };
  }
}

function normalize(row: SubscriptionAddon): SubscriptionAddon {
  return {
    ...row,
    id: bareId((row as any).id),
    entitlements: (row.entitlements ?? {}) as SubscriptionAddon['entitlements'],
  };
}

async function assertStripePriceExists(priceId: string): Promise<void> {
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
