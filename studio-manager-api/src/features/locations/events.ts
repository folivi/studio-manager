import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const LOCATIONS_STREAM = 'locations';
export const LOCATIONS_TOPIC = 'locations-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type LocationEventType =
  | 'locations.created'
  | 'locations.updated'
  | 'locations.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishLocationEvent(
  type: LocationEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(LOCATIONS_STREAM, LOCATIONS_TOPIC, type, payload);
}
