/**
 * Notification dispatch facade.
 *
 * Domain features publish notification events; the consumer process turns
 * each event into an email send. When Iggy is enabled (`IGGY_ENABLED=true`),
 * `dispatchNotification` publishes via the Iggy producer. When Iggy is
 * disabled (e.g. local dev without the messaging stack), it falls back to
 * an inline path so that auth flows like password-reset still send the
 * email synchronously.
 *
 * The actual email rendering and delivery lives under
 * `src/notifications/` (Phase 9). Until Phase 9 lands, the inline path
 * just logs at INFO level so downstream callers can be wired now without
 * blocking on the consumer.
 */

import { env } from '../config/env';
import { logger } from '../config/logger';
import { publishEvent } from '../config/messaging';

/** SNAKE_DOT kind, e.g. 'booking.confirmation', 'user.password_reset_requested'. */
export type NotificationKind =
  | 'user.password_reset_requested'
  | 'enrollment.confirmed'
  | 'enrollment.waitlisted'
  | 'enrollment.cancelled'
  | 'enrollment.waitlist_promoted'
  | 'session.cancelled'
  | 'session.rescheduled'
  | 'payment.recorded'
  | 'invoice.refunded'
  | 'membership.expiring'
  | 'membership.expired';

export interface NotificationPayload<T = Record<string, unknown>> {
  kind: NotificationKind;
  /** Optional override; consumer typically derives recipient from user link. */
  recipient?: string;
  /** Stream/topic data — feature-specific. */
  data: T;
}

const NOTIFICATIONS_STREAM = 'notifications';
const NOTIFICATIONS_TOPIC = 'events';

/**
 * Publish or inline-handle a notification. Fire-and-forget — never throws.
 * The Phase 9 consumer process subscribes to the notifications stream and
 * turns events into mailer calls + `notifications` rows.
 */
export function dispatchNotification<T>(payload: NotificationPayload<T>): void {
  if (env.IGGY_ENABLED) {
    publishEvent(NOTIFICATIONS_STREAM, NOTIFICATIONS_TOPIC, payload.kind, payload);
    return;
  }
  // Inline fallback. Phase 9 will replace this with a direct call into the
  // notifications consumer handler so password-reset works in local dev
  // without Iggy. For now we just log so the call site is observable.
  logger.info(
    { notification: true, kind: payload.kind, recipient: payload.recipient, data: payload.data },
    `[notification:inline] ${payload.kind}`,
  );
}
