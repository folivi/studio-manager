import { publishEvent } from '../../config/messaging';

// ─── Stream / Topic names ────────────────────────────────────────────────────
export const USERS_STREAM = 'tasks';
export const USERS_TOPIC = 'background-tasks';

// ─── Event types ─────────────────────────────────────────────────────────────

export type UserEventType =
  | 'users.created'
  | 'users.updated'
  | 'users.deleted'
  | 'users.resendVerification';

// ─── Publisher ────────────────────────────────────────────────────────────────

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishUserEvent(
  type: UserEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(USERS_STREAM, USERS_TOPIC, type, payload);
}
