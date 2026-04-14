# notifications Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Email is the only notification channel in MVP

The system SHALL deliver all notifications via email using nodemailer. SMS and push channels are out of scope.

#### Scenario: SMS / push are not implemented
- **WHEN** any code path attempts `dispatchNotification({ channel: 'sms' })` or `'push'`
- **THEN** the system SHALL throw `NotImplementedError` and the code SHALL NOT compile-link such call sites

### Requirement: Booking confirmation email

The notifications consumer SHALL send a booking confirmation email to the student when an enrollment becomes `confirmed`.

#### Scenario: On enrollment.confirmed
- **WHEN** `enrollment.confirmed` is published
- **THEN** the consumer SHALL render the `BookingConfirmation` React Email template with session details (title, starts_at in school timezone, room, location, instructor names) and send it to the student's email; a `notifications` row SHALL be created with `kind='booking_confirmation'`, `status='sent'` (or `'failed'` with the error)

### Requirement: Waitlist promotion email

The notifications consumer SHALL send a waitlist-promotion email when a student moves from `waitlisted` to `confirmed`.

#### Scenario: On enrollment.waitlist_promoted
- **WHEN** `enrollment.waitlist_promoted` is published
- **THEN** the consumer SHALL send a `WaitlistPromotion` email and persist the `notifications` row

### Requirement: Cancellation email

The notifications consumer SHALL send a cancellation email when an enrollment is cancelled by staff (not by the student themselves).

#### Scenario: Staff cancellation triggers email
- **WHEN** `enrollment.cancelled` is published with `cancelled_by != student`
- **THEN** the consumer SHALL send an `EnrollmentCancelled` email; if the student cancelled themselves, no email is sent

### Requirement: Schedule change email

The notifications consumer SHALL send schedule-change emails to all confirmed enrollees when a session is rescheduled or cancelled.

#### Scenario: Session cancellation
- **WHEN** `session.cancelled` is published
- **THEN** the consumer SHALL send a `SessionCancelled` email to every confirmed/waitlisted enrollee

#### Scenario: Session rescheduled
- **WHEN** `session.rescheduled` is published with any of `starts_at`/`ends_at`/`room` changed
- **THEN** the consumer SHALL send a `SessionRescheduled` email with old vs new details

### Requirement: Payment confirmation email

The notifications consumer SHALL send a payment receipt email when a payment is recorded.

#### Scenario: On payment.recorded
- **WHEN** `payment.recorded` is published
- **THEN** the consumer SHALL send a `PaymentReceipt` email containing amount, method, date, invoice number, and remaining balance if any

### Requirement: Membership expiry alert

The notifications consumer SHALL send an expiry-warning email 7 days before a membership ends.

#### Scenario: On membership.expiring
- **WHEN** the cron task `mark_expired_memberships_and_packs` emits `membership.expiring`
- **THEN** the consumer SHALL send a `MembershipExpiring` email with renewal options (link to the school's membership purchase page)

### Requirement: Failure capture and retry

The system SHALL persist a `notifications` row for every send attempt, capture errors, increment an `attempts` counter, and retry failed sends.

#### Scenario: Persist before send (pending)
- **WHEN** the dispatcher prepares a notification for delivery
- **THEN** the system SHALL create a `notifications` row with `status='pending'`, `attempts=0`, the rendered subject + HTML body, and the `profile` and `school` links BEFORE invoking the mailer. This way a process crash mid-send doesn't lose the notification

#### Scenario: Capture send failure
- **WHEN** nodemailer throws (e.g., transient SMTP error)
- **THEN** the dispatcher SHALL update the row to `status='failed'`, set `error` to the message, and increment `attempts` by 1

#### Scenario: Retry failed sends
- **WHEN** the cron task `retry_failed_notifications` runs every 15 minutes
- **THEN** for each `notifications` row with `status='failed'`, `attempts < 3`, and `created_at` within the last hour, the system SHALL re-send the persisted subject + body via nodemailer; on success status flips to `sent`, on failure it stays `failed` with `attempts++`. Older failures are NOT retried (avoid infinite loops on permanently-broken sends)

### Requirement: User opt-out flag

The system SHALL respect a per-user opt-out flag on the `profiles` row that disables all non-essential notifications.

#### Scenario: Honor opt-out for reminders
- **WHEN** a notification of kind `reminder` or `membership_expiring` would be sent to a user with `profiles.notifications_opt_out=true`
- **THEN** the consumer SHALL skip the send and create a `notifications` row with `status='skipped'`; transactional notifications (booking confirmation, cancellation, payment receipt) SHALL be sent regardless of opt-out

