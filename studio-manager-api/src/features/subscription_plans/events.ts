import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const SUBSCRIPTION_PLANS_STREAM = 'subscription_plans';
export const SUBSCRIPTION_PLANS_TOPIC = 'subscription_plans-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type SubscriptionPlanEventType =
  | 'subscription_plans.created'
  | 'subscription_plans.updated'
  | 'subscription_plans.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishSubscriptionPlanEvent(
  type: SubscriptionPlanEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(SUBSCRIPTION_PLANS_STREAM, SUBSCRIPTION_PLANS_TOPIC, type, payload);
}
