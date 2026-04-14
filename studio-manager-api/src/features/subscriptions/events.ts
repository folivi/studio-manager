import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const SUBSCRIPTIONS_STREAM = 'subscriptions';
export const SUBSCRIPTIONS_TOPIC = 'subscriptions-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type SubscriptionEventType =
  // Generic CRUD (elykit default; mostly unused — lifecycle events below
  // are the ones the notifications consumer reacts to):
  | 'subscriptions.created'
  | 'subscriptions.updated'
  | 'subscriptions.deleted'
  // Lifecycle — consumed by the notifications dispatcher to fire
  // confirmation / reminder / payment-failure / expiry emails:
  | 'subscription.created'
  | 'subscription.renewed'
  | 'subscription.cancelled'
  | 'subscription.expired'
  | 'subscription.payment_failed'
  | 'subscription.renewal_due';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishSubscriptionEvent(
  type: SubscriptionEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(SUBSCRIPTIONS_STREAM, SUBSCRIPTIONS_TOPIC, type, payload);
}
