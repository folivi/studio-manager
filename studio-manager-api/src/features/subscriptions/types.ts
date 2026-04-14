import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type SubscriptionStatus = 'pending' | 'active' | 'past_due' | 'cancelled' | 'expired';

export interface Subscription {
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
  created_at: string;
  updated_at: string;
}

// ─── Org-owner-facing DTOs ───────────────────────────────────────────────────

export interface CheckoutAddonDto {
  slug: string;
  quantity: number;
}

export interface StartCheckoutDto {
  plan_slug: string;
  addons?: CheckoutAddonDto[];
}

export const StartCheckoutSchema = t.Object({
  plan_slug: t.String({ minLength: 1 }),
  addons: t.Optional(t.Array(t.Object({
    slug: t.String({ minLength: 1 }),
    quantity: t.Integer({ minimum: 1 }),
  }))),
});

export const AttachAddonSchema = t.Object({
  quantity: t.Integer({ minimum: 1 }),
});

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateSubscriptionDto {
  organization: string;
  plan: string;
  status: string;
  starts_at: string;
  ends_at: string;
  cancel_at_period_end: boolean;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  last_event_at?: string;
  last_event_id?: string;
}

export interface UpdateSubscriptionDto {
  organization?: string;
  plan?: string;
  status?: string;
  starts_at?: string;
  ends_at?: string;
  cancel_at_period_end?: boolean;
  stripe_customer_id?: string;
  stripe_subscription_id?: string;
  last_event_at?: string;
  last_event_id?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateSubscriptionSchema = t.Object({
  organization: t.String(),
  plan: t.String(),
  status: t.String({ minLength: 1 }),
  starts_at: t.String({ format: "date-time" }),
  ends_at: t.String({ format: "date-time" }),
  cancel_at_period_end: t.Boolean(),
  stripe_customer_id: t.String({ minLength: 1 }),
  stripe_subscription_id: t.String({ minLength: 1 }),
  last_event_at: t.Optional(t.String({ format: "date-time" })),
  last_event_id: t.Optional(t.String()),
});
export const UpdateSubscriptionSchema = t.Object({
  organization: t.Optional(t.String()),
  plan: t.Optional(t.String()),
  status: t.Optional(t.String({ minLength: 1 })),
  starts_at: t.Optional(t.String({ format: "date-time" })),
  ends_at: t.Optional(t.String({ format: "date-time" })),
  cancel_at_period_end: t.Optional(t.Boolean()),
  stripe_customer_id: t.Optional(t.String({ minLength: 1 })),
  stripe_subscription_id: t.Optional(t.String({ minLength: 1 })),
  last_event_at: t.Optional(t.String({ format: "date-time" })),
  last_event_id: t.Optional(t.String()),
});

export type SubscriptionTable = 'subscriptions';
export const SUBSCRIPTION_TABLE: SubscriptionTable = 'subscriptions';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeSubscriptionInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
