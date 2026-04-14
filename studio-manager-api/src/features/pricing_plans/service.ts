import { PricingPlanRepository } from './repository';
import type {
  PricingPlan,
  CreatePricingPlanDto,
  UpdatePricingPlanDto,
  PricingKind,
} from './types';
import { sanitizePricingPlanInput } from './types';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { publishPricingPlanEvent } from './events';
import { bareId } from '../../shared/identity';

export interface CreatePricingPlanInput {
  name: string;
  kind: PricingKind;
  price_cents: number;
  currency: string;
  credits?: number;
  validity_days?: number;
  unlimited?: boolean;
  active?: boolean;
}

export class PricingPlanService {
  constructor(
    private readonly repository: PricingPlanRepository = new PricingPlanRepository(),
  ) {}

  async findById(id: string): Promise<PricingPlan> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('PricingPlan');
    return item;
  }

  async findBySchool(schoolId: string, options: { activeOnly?: boolean } = {}): Promise<PricingPlan[]> {
    return this.repository.findBySchool(schoolId, options);
  }

  /**
   * Create a pricing plan. Validates the per-`kind` requirements:
   * - drop_in: `price_cents` required.
   * - membership: `validity_days` required; `credits` (count per period) OR
   *   `unlimited=true` required.
   * - class_pack: `credits` required (>= 1); `validity_days` optional; `unlimited`
   *   not allowed.
   * - workshop_ticket: `price_cents` required.
   */
  async createForSchool(input: CreatePricingPlanInput, schoolId: string): Promise<PricingPlan> {
    this.validateKindFields(input);
    const payload: CreatePricingPlanDto = sanitizePricingPlanInput({
      name: input.name,
      kind: input.kind,
      price_cents: input.price_cents,
      currency: input.currency.toUpperCase(),
      credits: input.credits,
      validity_days: input.validity_days,
      unlimited: input.unlimited,
      active: input.active ?? true,
      school: `schools:${schoolId}`,
    } as CreatePricingPlanDto);
    const result = await this.repository.create(payload);
    publishPricingPlanEvent('pricing_plans.created', { id: bareId((result as { id: unknown }).id) });
    return result;
  }

  /**
   * Patch an existing plan. `kind` is immutable. The active flag can be
   * toggled to deactivate without losing historical references.
   */
  async update(id: string, patch: UpdatePricingPlanDto): Promise<PricingPlan> {
    const current = await this.findById(id);
    // Build the merged shape and re-validate per-kind invariants.
    const merged: PricingPlan = { ...current, ...patch };
    this.validateKindFields(merged);
    const updated = await this.repository.update(id, sanitizePricingPlanInput(patch));
    if (!updated) throw new NotFoundError('PricingPlan');
    if (patch.active === false && current.active) {
      publishPricingPlanEvent('pricing_plans.deactivated', { id });
    } else {
      publishPricingPlanEvent('pricing_plans.updated', { id });
    }
    return updated;
  }

  /**
   * Soft-delete (deactivate) the plan. We do NOT physically delete because
   * existing memberships/packs reference it; instead set `active=false` so it
   * can no longer be issued for new memberships/packs but keeps existing rows
   * functional.
   */
  async deactivate(id: string): Promise<PricingPlan> {
    return this.update(id, { active: false } as UpdatePricingPlanDto);
  }

  /**
   * Throws if the supplied plan id is missing, inactive, or of the wrong
   * kind. Used by `memberships.issue` and `class_packs.issue`.
   */
  async getActiveOfKind(id: string, kind: PricingKind): Promise<PricingPlan> {
    const plan = await this.findById(id);
    if (!plan.active) throw new ValidationError(`Pricing plan ${id} is inactive`);
    if (plan.kind !== kind) {
      throw new ValidationError(
        `Pricing plan ${id} has kind '${plan.kind}', expected '${kind}'`,
      );
    }
    return plan;
  }

  /** Cross-field validation; called on create and (with merged shape) on update. */
  private validateKindFields(p: {
    kind: PricingKind;
    price_cents: number;
    credits?: number;
    validity_days?: number;
    unlimited?: boolean;
  }): void {
    if (p.kind === 'drop_in') {
      if (p.price_cents == null) throw new ValidationError('drop_in plans require price_cents');
    } else if (p.kind === 'workshop_ticket') {
      if (p.price_cents == null) throw new ValidationError('workshop_ticket plans require price_cents');
    } else if (p.kind === 'membership') {
      if (!p.validity_days || p.validity_days < 1) {
        throw new ValidationError('membership plans require validity_days >= 1');
      }
      if (p.unlimited !== true && (!p.credits || p.credits < 1)) {
        throw new ValidationError(
          'membership plans require either unlimited=true or credits >= 1',
        );
      }
    } else if (p.kind === 'class_pack') {
      if (!p.credits || p.credits < 1) {
        throw new ValidationError('class_pack plans require credits >= 1');
      }
      if (p.unlimited === true) {
        throw new ValidationError('class_pack plans cannot be unlimited');
      }
    }
  }
}
