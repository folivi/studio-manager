// ─── Model ───────────────────────────────────────────────────────────────────

export type NotificationChannel = 'email';

export type NotificationStatus = 'pending' | 'sent' | 'failed' | 'skipped';

/**
 * SNAKE_DOT identifier matching the upstream event type. Adding a new kind
 * is a code-only change (no schema migration). This union is the canonical
 * list the dispatcher knows how to render.
 */
export type NotificationKind =
  | 'user.password_reset_requested'
  | 'enrollments.confirmed'
  | 'enrollments.waitlisted'
  | 'enrollments.cancelled'
  | 'enrollments.waitlist_promoted'
  | 'class_sessions.cancelled'
  | 'class_sessions.rescheduled'
  | 'memberships.expiring'
  | 'memberships.expired'
  | 'class_packs.expiring'
  | 'payments.recorded'
  | 'invoices.refunded'
  // Subscription lifecycle — snake_case per the `add-platform-subscription-plans`
  // notifications spec. Confirmation / payment-failed / expired bypass
  // `notifications_opt_out` (billing-critical); renewal reminders honour it.
  | 'subscription_confirmation'
  | 'subscription_renewal_reminder'
  | 'subscription_payment_failed'
  | 'subscription_expired';

export interface Notification {
  id: string;
  kind: NotificationKind | string;
  channel: NotificationChannel;
  recipient: string;
  subject?: string;
  body?: string;
  status: NotificationStatus;
  sent_at?: string;
  error?: string;
  attempts: number;
  profile?: string;
  school?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateNotificationDto {
  kind: string;
  channel: NotificationChannel;
  recipient: string;
  subject?: string;
  body?: string;
  status?: NotificationStatus;
  attempts?: number;
  profile?: string;
  school?: string;
  sent_at?: string;
  error?: string;
}

export interface UpdateNotificationDto {
  status?: NotificationStatus;
  sent_at?: string;
  error?: string;
  attempts?: number;
  subject?: string;
  body?: string;
}

// Notifications are not directly created via HTTP — only by the consumer/
// dispatcher. The only public endpoints are read-only listing for /me and
// admin audit views. So no Create/Update body schemas are needed.

// ─── Table constants ─────────────────────────────────────────────────────────

export type NotificationTable = 'notifications';
export const NOTIFICATION_TABLE: NotificationTable = 'notifications';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeNotificationInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
