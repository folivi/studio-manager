import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ─────────────────────────────────────────────────────
// These are the Iggy stream and topic names for this feature.
// They must match what ensureStreamAndTopic() creates at startup.
export const ROOMS_STREAM = 'rooms';
export const ROOMS_TOPIC = 'rooms-events';

// ─── Event types ──────────────────────────────────────────────────────────────

export type RoomEventType =
  | 'rooms.created'
  | 'rooms.updated'
  | 'rooms.deleted';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishRoomEvent(
  type: RoomEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(ROOMS_STREAM, ROOMS_TOPIC, type, payload);
}
