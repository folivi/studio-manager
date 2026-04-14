import { t } from 'elysia';
import type { Entitlements } from '../subscription_plans/types';

export type AddonKind = 'seats_extension' | 'schools_extension' | 'feature_pack';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface SubscriptionAddon {
  id: string;
  slug: string;
  name: string;
  description?: string;
  addon_kind: AddonKind;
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

export interface CreateSubscriptionAddonDto {
  slug: string;
  name: string;
  description?: string;
  addon_kind: AddonKind;
  annual_price_cents: number;
  currency: string;
  stripe_price_id: string;
  entitlements: Entitlements;
  sort_order?: number;
  active?: boolean;
}

export interface UpdateSubscriptionAddonDto {
  slug?: string;
  name?: string;
  description?: string;
  addon_kind?: AddonKind;
  annual_price_cents?: number;
  currency?: string;
  stripe_price_id?: string;
  entitlements?: Entitlements;
  sort_order?: number;
  active?: boolean;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const ADDON_KIND = t.Union([
  t.Literal('seats_extension'),
  t.Literal('schools_extension'),
  t.Literal('feature_pack'),
]);

export const CreateSubscriptionAddonSchema = t.Object({
  slug: t.String({ minLength: 1 }),
  name: t.String({ minLength: 1 }),
  description: t.Optional(t.String()),
  addon_kind: ADDON_KIND,
  annual_price_cents: t.Number({ minimum: 0 }),
  currency: t.String({ minLength: 3, maxLength: 3 }),
  stripe_price_id: t.String({ minLength: 1 }),
  entitlements: t.Record(t.String(), t.Unknown()),
  sort_order: t.Optional(t.Number()),
  active: t.Optional(t.Boolean()),
});
export const UpdateSubscriptionAddonSchema = t.Object({
  slug: t.Optional(t.String({ minLength: 1 })),
  name: t.Optional(t.String({ minLength: 1 })),
  description: t.Optional(t.String()),
  addon_kind: t.Optional(ADDON_KIND),
  annual_price_cents: t.Optional(t.Number({ minimum: 0 })),
  currency: t.Optional(t.String({ minLength: 3, maxLength: 3 })),
  stripe_price_id: t.Optional(t.String({ minLength: 1 })),
  entitlements: t.Optional(t.Record(t.String(), t.Unknown())),
  sort_order: t.Optional(t.Number()),
  active: t.Optional(t.Boolean()),
});

export type SubscriptionAddonTable = 'subscription_addons';
export const SUBSCRIPTIONADDON_TABLE: SubscriptionAddonTable = 'subscription_addons';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeSubscriptionAddonInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
