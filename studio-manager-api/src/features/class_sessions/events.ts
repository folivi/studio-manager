import { publishEvent } from '../../config/messaging';

export const CLASS_SESSIONS_STREAM = 'class_sessions';
export const CLASS_SESSIONS_TOPIC = 'events';

export type ClassSessionEventType =
  | 'class_sessions.created'
  | 'class_sessions.cancelled'
  | 'class_sessions.rescheduled'
  | 'class_sessions.updated'
  | 'class_sessions.deleted';

/** Fire-and-forget. Never throws. Safe to call without Iggy running. */
export function publishClassSessionEvent(
  type: ClassSessionEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(CLASS_SESSIONS_STREAM, CLASS_SESSIONS_TOPIC, type, payload);
}
