import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const SCHOOLS_STREAM = 'schools';
export const SCHOOLS_TOPIC = 'schools-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type SchoolEventType =
  | 'schools.created'
  | 'schools.updated'
  | 'schools.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishSchoolEvent(
  type: SchoolEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(SCHOOLS_STREAM, SCHOOLS_TOPIC, type, payload);
}
