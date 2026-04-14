import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type PricingKind = 'drop_in' | 'membership' | 'class_pack' | 'workshop_ticket';

export interface PricingPlan {
  id: string;
  name: string;
  kind: PricingKind;
  price_cents: number;
  currency: string;
  credits?: number;
  validity_days?: number;
  unlimited?: boolean;
  active: boolean;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreatePricingPlanDto {
  name: string;
  kind: PricingKind;
  price_cents: number;
  currency: string;
  credits?: number;
  validity_days?: number;
  unlimited?: boolean;
  active: boolean;
  school: string;
}

export interface UpdatePricingPlanDto {
  name?: string;
  kind?: PricingKind;
  price_cents?: number;
  currency?: string;
  credits?: number;
  validity_days?: number;
  unlimited?: boolean;
  active?: boolean;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const KindSchema = t.Union([
  t.Literal('drop_in'),
  t.Literal('membership'),
  t.Literal('class_pack'),
  t.Literal('workshop_ticket'),
]);

/** Body for POST /schools/:schoolId/pricing-plans (school derived from URL). */
export const CreatePricingPlanBodySchema = t.Object({
  name: t.String({ minLength: 1 }),
  kind: KindSchema,
  price_cents: t.Number({ minimum: 0 }),
  currency: t.String({ minLength: 3, maxLength: 3 }),
  credits: t.Optional(t.Number({ minimum: 1 })),
  validity_days: t.Optional(t.Number({ minimum: 1 })),
  unlimited: t.Optional(t.Boolean()),
  active: t.Optional(t.Boolean()),
});

export const UpdatePricingPlanBodySchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  price_cents: t.Optional(t.Number({ minimum: 0 })),
  currency: t.Optional(t.String({ minLength: 3, maxLength: 3 })),
  credits: t.Optional(t.Number({ minimum: 1 })),
  validity_days: t.Optional(t.Number({ minimum: 1 })),
  unlimited: t.Optional(t.Boolean()),
  active: t.Optional(t.Boolean()),
  // `kind` is not patchable — immutable after creation.
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type PricingPlanTable = 'pricing_plans';
export const PRICINGPLAN_TABLE: PricingPlanTable = 'pricing_plans';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizePricingPlanInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
