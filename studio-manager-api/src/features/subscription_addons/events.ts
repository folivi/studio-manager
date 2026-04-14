import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const SUBSCRIPTION_ADDONS_STREAM = 'subscription_addons';
export const SUBSCRIPTION_ADDONS_TOPIC = 'subscription_addons-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type SubscriptionAddonEventType =
  | 'subscription_addons.created'
  | 'subscription_addons.updated'
  | 'subscription_addons.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishSubscriptionAddonEvent(
  type: SubscriptionAddonEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(SUBSCRIPTION_ADDONS_STREAM, SUBSCRIPTION_ADDONS_TOPIC, type, payload);
}
