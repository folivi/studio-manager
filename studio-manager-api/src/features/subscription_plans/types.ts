import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

/** Entitlement payload — keys are open-ended so we can add features
 *  without schema migrations. Common keys: `max_schools`, `max_students`,
 *  `max_staff`, `features` (string[] of feature flags). */
export type Entitlements = Record<string, unknown>;

export interface SubscriptionPlan {
  id: string;
  slug: string;
  name: string;
  description?: string;
  annual_price_cents: number;
  currency: string;
  stripe_price_id: string;
  entitlements: Entitlements;
  sort_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateSubscriptionPlanDto {
  slug: string;
  name: string;
  description?: string;
  annual_price_cents: number;
  currency: string;
  stripe_price_id: string;
  entitlements: Entitlements;
  sort_order?: number;
  active?: boolean;
}

export interface UpdateSubscriptionPlanDto {
  slug?: string;
  name?: string;
  description?: string;
  annual_price_cents?: number;
  currency?: string;
  stripe_price_id?: string;
  entitlements?: Entitlements;
  sort_order?: number;
  active?: boolean;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateSubscriptionPlanSchema = t.Object({
  slug: t.String({ minLength: 1 }),
  name: t.String({ minLength: 1 }),
  description: t.Optional(t.String()),
  annual_price_cents: t.Number({ minimum: 0 }),
  currency: t.String({ minLength: 3, maxLength: 3 }),
  stripe_price_id: t.String({ minLength: 1 }),
  entitlements: t.Record(t.String(), t.Unknown()),
  sort_order: t.Optional(t.Number()),
  active: t.Optional(t.Boolean()),
});
export const UpdateSubscriptionPlanSchema = t.Object({
  slug: t.Optional(t.String({ minLength: 1 })),
  name: t.Optional(t.String({ minLength: 1 })),
  description: t.Optional(t.String()),
  annual_price_cents: t.Optional(t.Number({ minimum: 0 })),
  currency: t.Optional(t.String({ minLength: 3, maxLength: 3 })),
  stripe_price_id: t.Optional(t.String({ minLength: 1 })),
  entitlements: t.Optional(t.Record(t.String(), t.Unknown())),
  sort_order: t.Optional(t.Number()),
  active: t.Optional(t.Boolean()),
});

export type SubscriptionPlanTable = 'subscription_plans';
export const SUBSCRIPTIONPLAN_TABLE: SubscriptionPlanTable = 'subscription_plans';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeSubscriptionPlanInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
