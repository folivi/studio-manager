import type { EventEnvelope } from '../config/messaging';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { NotificationService } from '../features/notifications/service';
import type { NotificationKind } from '../features/notifications/types';
import { ProfileRepository } from '../features/profiles/repository';
import { UserRepository } from '../features/users/repository';
import { EnrollmentRepository } from '../features/enrollments/repository';
import { ClassSessionRepository } from '../features/class_sessions/repository';
import { MembershipRepository } from '../features/memberships/repository';
import { PaymentRepository } from '../features/payments/repository';
import { InvoiceRepository } from '../features/invoices/repository';
import { SubscriptionService } from '../features/subscriptions/service';
import { db } from '../config/database';
import { mailer } from './mailer';
import { NotificationEmail } from './templates/notification-email';
import { bareId } from '../shared/identity';

/**
 * Notification kinds that are *transactional* — sent regardless of the
 * recipient's `notifications_opt_out` flag. Marketing/reminder kinds (added
 * later) honour the flag.
 */
const TRANSACTIONAL_KINDS = new Set<NotificationKind>([
  'user.password_reset_requested',
  'enrollments.confirmed',
  'enrollments.waitlisted',
  'enrollments.cancelled',
  'enrollments.waitlist_promoted',
  'class_sessions.cancelled',
  'class_sessions.rescheduled',
  'payments.recorded',
  'invoices.refunded',
  // Subscription billing notifications (billing-critical; bypass opt-out).
  'subscription_confirmation',
  'subscription_payment_failed',
  'subscription_expired',
]);

const REMINDER_KINDS = new Set<NotificationKind>([
  'memberships.expiring',
  'memberships.expired',
  'class_packs.expiring',
  'subscription_renewal_reminder',
]);

/** Mapping of upstream event types → notification kinds we generate. */
const EVENT_TO_KIND: Record<string, NotificationKind> = {
  'enrollments.confirmed': 'enrollments.confirmed',
  'enrollments.waitlisted': 'enrollments.waitlisted',
  'enrollments.cancelled': 'enrollments.cancelled',
  'enrollments.waitlist_promoted': 'enrollments.waitlist_promoted',
  'class_sessions.cancelled': 'class_sessions.cancelled',
  'class_sessions.rescheduled': 'class_sessions.rescheduled',
  'memberships.expiring': 'memberships.expiring',
  'memberships.expired': 'memberships.expired',
  'payments.recorded': 'payments.recorded',
  'invoices.refunded': 'invoices.refunded',
  // Subscription lifecycle (from the `subscriptions` stream).
  'subscription.created': 'subscription_confirmation',
  'subscription.renewal_due': 'subscription_renewal_reminder',
  'subscription.payment_failed': 'subscription_payment_failed',
  'subscription.expired': 'subscription_expired',
};

interface PreparedNotification {
  kind: NotificationKind;
  recipientProfileId: string;
  recipientEmail: string;
  schoolId?: string;
  subject: string;
  greeting?: string;
  heading: string;
  paragraphs: string[];
  cta?: { url: string; label: string };
}

const FRONTEND = env.FRONTEND_URL;

const notifications = new NotificationService();
const profiles = new ProfileRepository();
const users = new UserRepository();
const enrollments = new EnrollmentRepository();
const sessions = new ClassSessionRepository();
const memberships = new MembershipRepository();
const payments = new PaymentRepository();
const invoices = new InvoiceRepository();
const subscriptions = new SubscriptionService();

/**
 * Public entry point: handle one event envelope and dispatch notifications
 * for every recipient that needs to be told about it. Persists a row per
 * (recipient, kind) attempt and updates its status after the send.
 */
export async function handleEvent(envelope: EventEnvelope): Promise<void> {
  const log = logger.child({ dispatcher: true, eventType: envelope.type });
  const kind = EVENT_TO_KIND[envelope.type];
  if (!kind) {
    log.debug('No notification mapping for event type — skipping');
    return;
  }
  try {
    const prepared = await prepareForEvent(kind, envelope);
    for (const p of prepared) await deliverOne(p);
  } catch (err) {
    log.error({ err }, 'Notification dispatch failed');
  }
}

/** Dispatch helper used by the cron retry sweep. Same code path as fresh sends. */
export async function retrySend(notificationId: string): Promise<void> {
  const n = await notifications.findById(notificationId);
  if (n.status !== 'failed') return;
  if (!n.subject || !n.body) {
    await notifications.markFailed(notificationId, 'Missing subject/body for retry');
    return;
  }
  try {
    // Re-send with the persisted subject/body. We don't re-render the
    // template because the source props may no longer be available.
    const { sendEmail } = await import('../config/email');
    await sendEmail(n.recipient, n.subject, n.body);
    await notifications.markSent(notificationId);
  } catch (err) {
    await notifications.markFailed(notificationId, (err as Error).message);
  }
}

// ─── Build PreparedNotification(s) per event type ────────────────────────────

async function prepareForEvent(
  kind: NotificationKind,
  envelope: EventEnvelope,
): Promise<PreparedNotification[]> {
  const payload = envelope.payload as Record<string, unknown>;
  switch (kind) {
    case 'enrollments.confirmed':
    case 'enrollments.waitlisted':
    case 'enrollments.waitlist_promoted':
      return [await prepareForEnrollmentBookingLike(kind, String(payload.id))];
    case 'enrollments.cancelled':
      return [await prepareForEnrollmentCancelled(String(payload.id))];
    case 'class_sessions.cancelled':
    case 'class_sessions.rescheduled':
      return prepareForSessionChange(kind, String(payload.id));
    case 'memberships.expiring':
    case 'memberships.expired':
      return [await prepareForMembership(kind, String(payload.id))];
    case 'payments.recorded':
      return [await prepareForPaymentReceipt(String(payload.id))];
    case 'invoices.refunded':
      return [await prepareForInvoiceRefund(String(payload.id))];
    case 'subscription_confirmation':
    case 'subscription_payment_failed':
    case 'subscription_expired':
      return prepareForSubscriptionLifecycle(kind, envelope);
    case 'subscription_renewal_reminder':
      return prepareForSubscriptionRenewal(envelope);
    default:
      return [];
  }
}

async function prepareForEnrollmentBookingLike(
  kind: NotificationKind,
  enrollmentId: string,
): Promise<PreparedNotification> {
  const e = await enrollments.findById(enrollmentId);
  if (!e) throw new Error(`Enrollment ${enrollmentId} not found`);
  const profileId = bareId(e.student);
  const session = await sessions.findById(bareId(e.session));
  const recipient = await resolveProfileEmail(profileId);
  const schoolId = session ? bareId(session.school) : undefined;

  const startsAt = session ? new Date(session.starts_at) : new Date();
  const formatted = formatDateTime(startsAt);

  if (kind === 'enrollments.confirmed') {
    return {
      kind,
      recipientProfileId: profileId,
      recipientEmail: recipient.email,
      schoolId,
      subject: `Booking confirmed — ${formatted}`,
      greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
      heading: 'Your booking is confirmed',
      paragraphs: [
        `You're confirmed for the class on ${formatted}.`,
        'See you there!',
      ],
      cta: { url: `${FRONTEND}/me/bookings`, label: 'View my bookings' },
    };
  }
  if (kind === 'enrollments.waitlisted') {
    return {
      kind,
      recipientProfileId: profileId,
      recipientEmail: recipient.email,
      schoolId,
      subject: `You're on the waitlist — ${formatted}`,
      greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
      heading: 'You\'re on the waitlist',
      paragraphs: [
        `The class on ${formatted} is full. We've added you to the waitlist and will email if a spot opens up.`,
      ],
      cta: { url: `${FRONTEND}/me/bookings`, label: 'View my bookings' },
    };
  }
  // waitlist_promoted
  return {
    kind,
    recipientProfileId: profileId,
    recipientEmail: recipient.email,
    schoolId,
    subject: `Good news! Your spot is confirmed — ${formatted}`,
    greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
    heading: 'A spot opened up — you\'re in!',
    paragraphs: [
      `A spot opened up in the class on ${formatted} and we've moved you from the waitlist to confirmed.`,
    ],
    cta: { url: `${FRONTEND}/me/bookings`, label: 'View my bookings' },
  };
}

async function prepareForEnrollmentCancelled(
  enrollmentId: string,
): Promise<PreparedNotification> {
  const e = await enrollments.findById(enrollmentId);
  if (!e) throw new Error(`Enrollment ${enrollmentId} not found`);
  const profileId = bareId(e.student);
  const session = await sessions.findById(bareId(e.session));
  const recipient = await resolveProfileEmail(profileId);
  const schoolId = session ? bareId(session.school) : undefined;
  const formatted = session ? formatDateTime(new Date(session.starts_at)) : 'the class';
  return {
    kind: 'enrollments.cancelled',
    recipientProfileId: profileId,
    recipientEmail: recipient.email,
    schoolId,
    subject: `Booking cancelled — ${formatted}`,
    greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
    heading: 'Your booking has been cancelled',
    paragraphs: [
      `Your booking for ${formatted} has been cancelled.`,
    ],
    cta: { url: `${FRONTEND}/me/bookings`, label: 'View my bookings' },
  };
}

async function prepareForSessionChange(
  kind: NotificationKind,
  sessionId: string,
): Promise<PreparedNotification[]> {
  const session = await sessions.findById(sessionId);
  if (!session) return [];
  const formatted = formatDateTime(new Date(session.starts_at));
  // Notify everyone with an active enrollment on this session.
  const rows = await enrollments.findBySession(sessionId, {
    statuses: ['confirmed', 'waitlisted'],
  });
  const result: PreparedNotification[] = [];
  for (const e of rows) {
    const profileId = bareId(e.student);
    const recipient = await resolveProfileEmail(profileId);
    const schoolId = bareId(session.school);
    if (kind === 'class_sessions.cancelled') {
      result.push({
        kind,
        recipientProfileId: profileId,
        recipientEmail: recipient.email,
        schoolId,
        subject: `Class cancelled — ${formatted}`,
        greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
        heading: 'A class you booked has been cancelled',
        paragraphs: [
          `The class scheduled for ${formatted} has been cancelled.`,
          'Any pack credit you used has been refunded automatically (if before the cancellation deadline).',
        ],
        cta: { url: `${FRONTEND}/schedule`, label: 'Browse the schedule' },
      });
    } else {
      result.push({
        kind,
        recipientProfileId: profileId,
        recipientEmail: recipient.email,
        schoolId,
        subject: `Class rescheduled — now ${formatted}`,
        greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
        heading: 'A class you booked has been rescheduled',
        paragraphs: [
          `Your class is now scheduled for ${formatted}.`,
        ],
        cta: { url: `${FRONTEND}/me/bookings`, label: 'View my bookings' },
      });
    }
  }
  return result;
}

async function prepareForMembership(
  kind: NotificationKind,
  membershipId: string,
): Promise<PreparedNotification> {
  const m = await memberships.findById(membershipId);
  if (!m) throw new Error(`Membership ${membershipId} not found`);
  const profileId = bareId(m.student);
  const recipient = await resolveProfileEmail(profileId);
  const schoolId = bareId(m.school);
  const ends = formatDateTime(new Date(m.ends_at));
  if (kind === 'memberships.expiring') {
    return {
      kind,
      recipientProfileId: profileId,
      recipientEmail: recipient.email,
      schoolId,
      subject: `Your membership expires soon — ${ends}`,
      greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
      heading: 'Your membership is about to expire',
      paragraphs: [
        `Your membership at the school will end on ${ends}. Renew now to keep booking classes without interruption.`,
      ],
      cta: { url: `${FRONTEND}/me/memberships`, label: 'Renew membership' },
    };
  }
  return {
    kind,
    recipientProfileId: profileId,
    recipientEmail: recipient.email,
    schoolId,
    subject: 'Your membership has expired',
    greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
    heading: 'Your membership has expired',
    paragraphs: [
      `Your membership ended on ${ends}. Renew to continue booking classes.`,
    ],
    cta: { url: `${FRONTEND}/me/memberships`, label: 'Renew membership' },
  };
}

async function prepareForPaymentReceipt(
  paymentId: string,
): Promise<PreparedNotification> {
  const p = await payments.findById(paymentId);
  if (!p) throw new Error(`Payment ${paymentId} not found`);
  const schoolId = bareId(p.school);
  const profileId = await resolveStudentForPayment(p);
  if (!profileId) throw new Error(`Could not resolve recipient for payment ${paymentId}`);
  const recipient = await resolveProfileEmail(profileId);
  const amount = formatMoney(p.amount_cents, p.currency);
  return {
    kind: 'payments.recorded',
    recipientProfileId: profileId,
    recipientEmail: recipient.email,
    schoolId,
    subject: `Payment received — ${amount}`,
    greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
    heading: 'Payment received',
    paragraphs: [
      `We received your ${p.method} payment of ${amount} on ${formatDateTime(new Date(p.received_at))}.`,
      'Thanks!',
    ],
    cta: { url: `${FRONTEND}/me/invoices`, label: 'View my invoices' },
  };
}

async function prepareForInvoiceRefund(
  invoiceId: string,
): Promise<PreparedNotification> {
  const inv = await invoices.findById(invoiceId);
  if (!inv) throw new Error(`Invoice ${invoiceId} not found`);
  const profileId = bareId(inv.student);
  const recipient = await resolveProfileEmail(profileId);
  const schoolId = bareId(inv.school);
  return {
    kind: 'invoices.refunded',
    recipientProfileId: profileId,
    recipientEmail: recipient.email,
    schoolId,
    subject: `Invoice refunded — ${inv.number}`,
    greeting: recipient.firstName ? `Hi ${recipient.firstName},` : undefined,
    heading: 'Your invoice was refunded',
    paragraphs: [
      `Invoice ${inv.number} has been marked as refunded${inv.note ? ` (note: ${inv.note})` : ''}.`,
    ],
    cta: { url: `${FRONTEND}/me/invoices`, label: 'View my invoices' },
  };
}

// ─── Subscription lifecycle ──────────────────────────────────────────────────

/**
 * Confirmation / payment-failure / expiry emails — addressed to the org
 * owner (the profile referenced by `organizations.created_by`). No CC.
 */
async function prepareForSubscriptionLifecycle(
  kind: Extract<NotificationKind, 'subscription_confirmation' | 'subscription_payment_failed' | 'subscription_expired'>,
  envelope: EventEnvelope,
): Promise<PreparedNotification[]> {
  const payload = envelope.payload as Record<string, unknown>;
  const orgId = String(payload.organizationId ?? '');
  const subId = String(payload.id ?? '');
  if (!orgId || !subId) return [];

  const owner = await resolveOrgOwnerEmail(orgId);
  if (!owner) {
    logger.warn({ orgId, subId }, 'subscription notification: org owner unreachable');
    return [];
  }
  const { orgName, planName, endsAt } = await resolveSubscriptionBrief(orgId);

  if (kind === 'subscription_confirmation') {
    return [{
      kind,
      recipientProfileId: owner.profileId,
      recipientEmail: owner.email,
      subject: `Welcome — your ${planName} subscription is active`,
      greeting: owner.firstName ? `Hi ${owner.firstName},` : undefined,
      heading: `Subscription active for ${orgName}`,
      paragraphs: [
        `Your ${planName} subscription is live. You're all set through ${endsAt}.`,
        `Manage billing or download invoices from the billing portal at any time.`,
      ],
      cta: { url: `${FRONTEND}/billing`, label: 'Open billing' },
    }];
  }
  if (kind === 'subscription_payment_failed') {
    return [{
      kind,
      recipientProfileId: owner.profileId,
      recipientEmail: owner.email,
      subject: 'Action required — subscription payment failed',
      greeting: owner.firstName ? `Hi ${owner.firstName},` : undefined,
      heading: 'We couldn\'t charge your card',
      paragraphs: [
        `The latest charge for your ${orgName} subscription failed. We'll retry automatically over the next few days, but the card on file might need updating.`,
        `You can update your payment method in the billing portal.`,
      ],
      cta: { url: `${FRONTEND}/billing`, label: 'Update payment method' },
    }];
  }
  // subscription_expired
  return [{
    kind,
    recipientProfileId: owner.profileId,
    recipientEmail: owner.email,
    subject: `Your ${orgName} subscription has expired`,
    greeting: owner.firstName ? `Hi ${owner.firstName},` : undefined,
    heading: 'Your subscription has expired',
    paragraphs: [
      `Your ${orgName} subscription ended on ${endsAt}. The account is now in read-only mode — existing data is still there, but new sessions, enrollments, and payments can't be recorded until you renew.`,
    ],
    cta: { url: `${FRONTEND}/billing`, label: 'Renew subscription' },
  }];
}

/**
 * Renewal reminders. For T-7 we also CC every *other* org-owner-role
 * member so the reminder isn't lost if the primary owner is unreachable.
 * Implemented as *separate notification rows* per recipient rather than a
 * mail-CC so the notifications table records each delivery individually.
 */
async function prepareForSubscriptionRenewal(envelope: EventEnvelope): Promise<PreparedNotification[]> {
  const payload = envelope.payload as Record<string, unknown>;
  const orgId = String(payload.organizationId ?? '');
  const daysRemaining = Number(payload.days_remaining ?? 30);
  if (!orgId) return [];

  const owner = await resolveOrgOwnerEmail(orgId);
  if (!owner) {
    logger.warn({ orgId, daysRemaining }, 'subscription renewal reminder: org owner unreachable');
    return [];
  }
  const { orgName, endsAt } = await resolveSubscriptionBrief(orgId);

  const recipients: Array<{ profileId: string; email: string; firstName?: string }> = [owner];

  // T-7 only: collect the other owner-role members.
  if (daysRemaining <= 7) {
    const coOwners = await resolveOrgCoOwnerEmails(orgId, owner.profileId);
    recipients.push(...coOwners);
  }

  return recipients.map((r) => ({
    kind: 'subscription_renewal_reminder' as const,
    recipientProfileId: r.profileId,
    recipientEmail: r.email,
    subject: `Your ${orgName} subscription renews in ${daysRemaining} days`,
    greeting: r.firstName ? `Hi ${r.firstName},` : undefined,
    heading: `${daysRemaining} days until renewal`,
    paragraphs: [
      `Your ${orgName} subscription will renew on ${endsAt}.`,
      `If your card needs updating or you want to change plans, you can do that from the billing page.`,
    ],
    cta: { url: `${FRONTEND}/billing`, label: 'Review subscription' },
  }));
}

// ─── Per-recipient send ──────────────────────────────────────────────────────

async function deliverOne(p: PreparedNotification): Promise<void> {
  // Opt-out gate (transactional kinds always send).
  if (REMINDER_KINDS.has(p.kind) && !TRANSACTIONAL_KINDS.has(p.kind)) {
    const profile = await profiles.findById(p.recipientProfileId);
    if (profile?.notifications_opt_out) {
      await notifications.createPending({
        kind: p.kind,
        channel: 'email',
        recipient: p.recipientEmail,
        subject: p.subject,
        status: 'skipped',
        error: 'Recipient opted out of reminder notifications',
        profile: `profiles:${p.recipientProfileId}`,
        school: p.schoolId ? `schools:${p.schoolId}` : undefined,
      });
      return;
    }
  }

  // Render → persist pending → send → mark sent/failed.
  const element = NotificationEmail({
    greeting: p.greeting,
    heading: p.heading,
    paragraphs: p.paragraphs,
    cta: p.cta,
  });
  // We need the rendered HTML for both send and persistence-for-retry.
  const { render } = await import('@react-email/components');
  const html = await render(element);

  const pending = await notifications.createPending({
    kind: p.kind,
    channel: 'email',
    recipient: p.recipientEmail,
    subject: p.subject,
    body: html,
    status: 'pending',
    profile: `profiles:${p.recipientProfileId}`,
    school: p.schoolId ? `schools:${p.schoolId}` : undefined,
  });
  const id = bareId((pending as { id: unknown }).id);

  try {
    const { sendEmail } = await import('../config/email');
    await sendEmail(p.recipientEmail, p.subject, html);
    await notifications.markSent(id);
  } catch (err) {
    await notifications.markFailed(id, (err as Error).message);
  }
}

// ─── Lookups ─────────────────────────────────────────────────────────────────

async function resolveProfileEmail(
  profileId: string,
): Promise<{ email: string; firstName?: string }> {
  const profile = await profiles.findById(profileId);
  if (!profile) throw new Error(`Profile ${profileId} not found`);
  const userId = bareId(profile.user);
  const user = await users.findById(userId);
  if (!user) throw new Error(`User for profile ${profileId} not found`);
  return { email: user.email, firstName: profile.first_name };
}

/** Resolve the org's owner profile + their email. Null if the org has no
 *  `created_by` or the owner is otherwise unreachable. */
async function resolveOrgOwnerEmail(
  orgId: string,
): Promise<{ profileId: string; email: string; firstName?: string } | null> {
  try {
    const result = await db.query<[Array<{ created_by: unknown }>]>(
      `SELECT created_by FROM type::thing('organizations', $oid) LIMIT 1`,
      { oid: orgId },
    );
    const raw = result?.[0]?.[0]?.created_by;
    if (!raw) return null;
    const profileId = bareId(raw);
    const info = await resolveProfileEmail(profileId);
    return { profileId, email: info.email, firstName: info.firstName };
  } catch (err) {
    logger.warn({ err, orgId }, 'resolveOrgOwnerEmail failed');
    return null;
  }
}

/** All other owner-role members of the org, except `excludeProfileId`. */
async function resolveOrgCoOwnerEmails(
  orgId: string,
  excludeProfileId: string,
): Promise<Array<{ profileId: string; email: string; firstName?: string }>> {
  try {
    const result = await db.query<[Array<{ in: unknown }>]>(
      `SELECT in FROM member_of_org
         WHERE out = type::thing('organizations', $oid) AND role = 'owner'`,
      { oid: orgId },
    );
    const rows = result?.[0] ?? [];
    const out: Array<{ profileId: string; email: string; firstName?: string }> = [];
    for (const r of rows) {
      const profileId = bareId(r.in);
      if (profileId === excludeProfileId) continue;
      try {
        const info = await resolveProfileEmail(profileId);
        out.push({ profileId, email: info.email, firstName: info.firstName });
      } catch {
        // skip unreachable co-owners; primary recipient still gets the email
      }
    }
    return out;
  } catch (err) {
    logger.warn({ err, orgId }, 'resolveOrgCoOwnerEmails failed');
    return [];
  }
}

/** Display-name-friendly bundle for subscription emails. */
async function resolveSubscriptionBrief(
  orgId: string,
): Promise<{ orgName: string; planName: string; endsAt: string }> {
  let orgName = 'your organization';
  let planName = 'subscription';
  let endsAt = 'the renewal date';
  try {
    const orgRow = await db.query<[Array<{ name: string }>]>(
      `SELECT name FROM type::thing('organizations', $oid) LIMIT 1`,
      { oid: orgId },
    );
    if (orgRow?.[0]?.[0]?.name) orgName = String(orgRow[0][0].name);

    const sub = await subscriptions.findByOrg(orgId);
    if (sub) {
      endsAt = formatDateTime(new Date(sub.ends_at));
      const planRow = await db.query<[Array<{ name: string }>]>(
        `SELECT name FROM type::thing('subscription_plans', $pid) LIMIT 1`,
        { pid: sub.plan },
      );
      if (planRow?.[0]?.[0]?.name) planName = String(planRow[0][0].name);
    }
  } catch (err) {
    logger.warn({ err, orgId }, 'resolveSubscriptionBrief partial failure');
  }
  return { orgName, planName, endsAt };
}

async function resolveStudentForPayment(p: { invoice?: string; recorded_by?: string }): Promise<string | null> {
  // Prefer the invoice's student; if no invoice, use the recorder (rare for
  // ad-hoc payments — receipts only meaningful when there's a clear recipient).
  if (p.invoice) {
    const inv = await invoices.findById(bareId(p.invoice));
    if (inv) return bareId(inv.student);
  }
  return null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDateTime(d: Date): string {
  // ISO with time, e.g. "2026-04-13 18:00 UTC". School-timezone formatting
  // is a Phase 11 cleanup (currently UTC for everyone).
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

function formatMoney(cents: number, currency: string): string {
  const major = (cents / 100).toFixed(2);
  return `${major} ${currency.toUpperCase()}`;
}

// Use mailer module so the import isn't tree-shaken (kept in case future code
// migrates from inline `sendEmail` calls).
void mailer;
