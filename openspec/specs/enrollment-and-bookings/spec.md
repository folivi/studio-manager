# enrollment-and-bookings Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Self-booking by student

An authenticated profile with a verified email SHALL be able to book themselves into a session for which they are eligible.

#### Scenario: Successful self-booking with active membership
- **WHEN** a student calls `POST /sessions/:id/book` with `pricing_source='membership'`, `membership_id=<own active membership>` and they are a `member_of_school` of the session's school
- **THEN** the system SHALL create an `enrollments` row with `status='confirmed'`, link the membership and student profile, set `booked_at=now()`, set `booked_by=self`, and emit `enrollments.confirmed`

#### Scenario: Successful self-booking with class pack (atomic credit decrement)
- **WHEN** a student calls `POST /sessions/:id/book` with `pricing_source='class_pack'`, `class_pack_id=<own active pack>` (credits_remaining > 0, not expired, school+student match)
- **THEN** the system SHALL create the enrollment in `confirmed`, then atomically (`BEGIN TRANSACTION`) decrement `credits_remaining` and insert a `credit_transactions` row with `delta=-1`, `reason='enrollment'`, `class_pack=<pack>`, `enrollment=<new enrollment>`. If the pack hits zero, status flips to `exhausted` and `class_packs.exhausted` fires. If the decrement fails (race / invariant violation), the system SHALL roll the enrollment back to `cancelled` and return HTTP 409 `CONFLICT`.

#### Scenario: Self-booking with drop-in
- **WHEN** a student calls `POST /sessions/:id/book` with `pricing_source='drop_in'`
- **THEN** the system SHALL create the enrollment in `confirmed` (or `waitlisted` if full + waitlist enabled). Phase 8 will additionally generate an `unpaid` invoice on the `enrollments.confirmed` event.

### Requirement: Staff manual booking

Profiles holding `school.canManageStudents` on the session's school SHALL be able to book a student on their behalf.

#### Scenario: Receptionist books a student
- **WHEN** a profile with `school.canManageStudents` calls `POST /sessions/:id/book` with `student_profile_id=<other profile>` and a `pricing_source`
- **THEN** the system SHALL run the same eligibility checks against the *target* student, set `booked_by` to the caller's profile, emit the appropriate event, and record an `audit_logs` entry with `action='enrollment.manual'` (because `booked_by != student`)

#### Scenario: Non-staff cannot book others
- **WHEN** a profile without `school.canManageStudents` calls `POST /sessions/:id/book` with a `student_profile_id` that is not their own
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

### Requirement: Capacity check

The system SHALL refuse to confirm a booking that would exceed the session's capacity unless waitlist is enabled.

#### Scenario: Booking when full and waitlist enabled
- **WHEN** the session's confirmed enrollment count equals capacity AND the school's `waitlist_enabled=true`
- **THEN** the system SHALL create the enrollment with `status='waitlisted'` and emit `enrollment.waitlisted`

#### Scenario: Booking when full and waitlist disabled
- **WHEN** the session is full AND `waitlist_enabled=false`
- **THEN** the system SHALL return HTTP 409 `SESSION_FULL` and NOT create an enrollment

### Requirement: Eligibility check (membership / pack / drop-in)

The system SHALL validate that the student has a valid pricing source covering the session before confirming.

#### Scenario: No active membership or pack
- **WHEN** a booking request specifies `pricing_source='membership'` but no active matching membership exists
- **THEN** the system SHALL return HTTP 422 `NO_VALID_PRICING`

#### Scenario: Class pack expired
- **WHEN** the supplied class pack has `expires_at <= now()` or `status != 'active'`
- **THEN** the system SHALL return HTTP 422 `PACK_EXPIRED`

#### Scenario: Drop-in placeholder
- **WHEN** `pricing_source='drop_in'` and the school accepts drop-in for this template
- **THEN** the system SHALL allow the booking and create an `invoices` row marked `status='unpaid'` for the drop-in price (settlement is the payments capability's job)

### Requirement: Booking deadline

The system SHALL refuse bookings made after the session's effective deadline.

#### Scenario: Past deadline
- **WHEN** a booking arrives at or after `session.starts_at - school.booking_deadline_minutes`
- **THEN** the system SHALL return HTTP 422 `BOOKING_CLOSED`

### Requirement: Cancellation

The owning student SHALL be able to cancel their own enrollment; profiles with `school.canManageStudents` SHALL be able to cancel any enrollment in that school.

#### Scenario: Cancel before deadline (refund + waitlist promotion)
- **WHEN** an enrollment in status `confirmed` or `waitlisted` is cancelled and `now() <= session.starts_at - school.cancellation_hours`
- **THEN** the system SHALL set `status='cancelled'`, refund any consumed pack credit by atomically incrementing `credits_remaining` and inserting `credit_transactions { delta=+1, reason='cancellation_refund', class_pack, enrollment }`, promote the oldest waitlisted enrollee to `confirmed` (with the same atomic pack-credit decrement if applicable), emit `enrollments.cancelled` then `enrollments.waitlist_promoted`. Audit-log when canceller is not the student.

#### Scenario: Cancel after deadline (no refund, but still waitlist promotion)
- **WHEN** the same call happens after the cancellation deadline
- **THEN** the system SHALL set `status='cancelled'` and emit `enrollments.cancelled` WITHOUT refunding the credit (the forfeited credit is visible as the absence of an offsetting `+1` row in the ledger). Waitlist promotion still happens to fill the freed slot.

#### Scenario: Waitlist promotion fails when the next waitlisted person's pack is invalid
- **WHEN** during waitlist promotion the next waitlisted enrollment used a `class_pack` that has since expired or been exhausted
- **THEN** the system SHALL leave the waitlisted enrollment in `waitlisted`, log an audit entry with `action='enrollment.waitlist_promotion_failed'`, and stop (it does NOT skip to the next person — manual cleanup via admin is the MVP escape hatch)

### Requirement: Status state machine

The system SHALL only allow valid status transitions on `enrollments`.

#### Scenario: Allowed transitions
- **WHEN** an enrollment status change is requested
- **THEN** the system SHALL allow only: `pending → {confirmed, waitlisted, cancelled}`, `confirmed → {cancelled, attended, no_show}`, `waitlisted → {confirmed, cancelled}`, and SHALL return HTTP 409 `INVALID_TRANSITION` for any other transition

### Requirement: Waitlist promotion

The system SHALL promote the first waitlisted enrollment to `confirmed` when capacity opens.

#### Scenario: Promotion on cancel
- **WHEN** a `confirmed` enrollment is cancelled and at least one `waitlisted` enrollment exists for the same session
- **THEN** the system SHALL pick the oldest `waitlisted` enrollment by `booked_at`, transition it to `confirmed`, consume the pricing source if it is a class pack (with the same atomicity rules), and emit `enrollment.waitlist_promoted`

