import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const PROFILES_STREAM = 'profiles';
export const PROFILES_TOPIC = 'profiles-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type ProfileEventType =
  | 'profiles.created'
  | 'profiles.updated'
  | 'profiles.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishProfileEvent(
  type: ProfileEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(PROFILES_STREAM, PROFILES_TOPIC, type, payload);
}
