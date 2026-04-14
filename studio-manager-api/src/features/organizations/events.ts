import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const ORGANIZATIONS_STREAM = 'organizations';
export const ORGANIZATIONS_TOPIC = 'organizations-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type OrganizationEventType =
  | 'organizations.created'
  | 'organizations.updated'
  | 'organizations.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishOrganizationEvent(
  type: OrganizationEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(ORGANIZATIONS_STREAM, ORGANIZATIONS_TOPIC, type, payload);
}
