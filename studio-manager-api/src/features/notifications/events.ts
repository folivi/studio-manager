import { publishEvent } from '../../config/messaging';

// Notifications themselves don't currently emit events — the table is
// downstream of every other stream. Kept here for elykit-tooling consistency.
export const NOTIFICATIONS_STREAM = 'notifications';
export const NOTIFICATIONS_TOPIC = 'events';

export type NotificationEventType =
  | 'notifications.sent'
  | 'notifications.failed';

export function publishNotificationEvent(
  type: NotificationEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(NOTIFICATIONS_STREAM, NOTIFICATIONS_TOPIC, type, payload);
}
