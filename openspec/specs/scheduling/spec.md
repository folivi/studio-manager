# scheduling Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Materialized sessions from RRULE expansion

The system SHALL maintain `class_sessions` rows materialized from each template's RRULE up to a 90-day horizon from `now()`.

#### Scenario: Initial expansion on template create
- **WHEN** a class template is created with an RRULE
- **THEN** the system SHALL insert one `class_sessions` row per occurrence in the next 90 days (or up to `end_date`)

#### Scenario: Nightly horizon extension
- **WHEN** the cron task `extend_session_horizon` runs nightly at 02:00 UTC
- **THEN** for each active class template (`end_date` is null OR in the future), the system SHALL insert any sessions newly inside the 90-day horizon that don't yet exist

### Requirement: Day, week, and month calendar views

The system SHALL provide a calendar endpoint returning sessions for a given range and filter set.

#### Scenario: Week view
- **WHEN** a school staff member calls `GET /schools/:schoolId/calendar?from=<iso>&to=<iso>` (range ≤ 31 days)
- **THEN** the system SHALL return all sessions of that school whose `[starts_at, ends_at)` overlaps the range, with status, room, location, instructor list, capacity, and confirmed enrollment count

#### Scenario: Filter by instructor
- **WHEN** the request includes `?instructor=<userId>`
- **THEN** the system SHALL return only sessions where the user is in the `leads` relation

#### Scenario: Filter by location/room/style/level
- **WHEN** the request includes any of `?location=`, `?room=`, `?style=`, `?level=`
- **THEN** the system SHALL apply each filter via SurrealDB record link or template field match

#### Scenario: Range too large
- **WHEN** the requested range exceeds 31 days
- **THEN** the system SHALL return HTTP 422 `RANGE_TOO_LARGE`

### Requirement: Edit a single session

Owners and managers SHALL be able to edit one session without affecting the rest of the series.

#### Scenario: Move a single session
- **WHEN** an owner or manager submits `PATCH /sessions/:id` with `starts_at` and/or `ends_at`, `room`, or instructor changes
- **THEN** the system SHALL apply the patch ONLY to that session (template untouched), re-check room and instructor conflicts, and emit `session.rescheduled`

#### Scenario: Cancel a session
- **WHEN** an owner or manager submits `POST /sessions/:id/cancel`
- **THEN** the system SHALL set `status='cancelled'`, emit `session.cancelled`, and prevent attendance from being marked on it; existing enrollments SHALL transition to `cancelled` and any consumed pack credit SHALL be refunded via a compensating `credit_transactions` row

#### Scenario: Duplicate a session
- **WHEN** an owner or manager submits `POST /sessions/:id/duplicate` with a new `starts_at`
- **THEN** the system SHALL create a new `class_sessions` row with the same template, room, and instructors at the new time (subject to conflict checks)

### Requirement: Manual one-off session creation

Owners and managers SHALL be able to create a one-off session not bound to a template.

#### Scenario: Create an ad-hoc session
- **WHEN** an owner or manager submits `POST /schools/:schoolId/sessions` with `starts_at`, `ends_at`, `room`, `capacity`, optional `instructor_user_ids`, optional `template_id` (omitted)
- **THEN** the system SHALL create the session with `status='scheduled'` after passing room and instructor conflict checks

### Requirement: Room conflict prevention

The system SHALL refuse to insert or update a `class_sessions` row whose time window overlaps another scheduled session in the same room.

#### Scenario: Conflicting session rejected
- **WHEN** a write would result in two scheduled sessions sharing a room with overlapping `[starts_at, ends_at)` windows
- **THEN** the system SHALL return HTTP 409 `ROOM_CONFLICT` with the conflicting session id

### Requirement: Instructor conflict prevention

The system SHALL refuse to assign a profile as an instructor of a session whose time overlaps another scheduled session for which they are already an instructor (via the `leads` relation).

#### Scenario: Conflicting instructor rejected on single-session edit
- **WHEN** a `PATCH /sessions/:id` request changes instructors (or times) and any listed profile is already a `leads` member of another scheduled session whose window overlaps
- **THEN** the system SHALL return HTTP 409 `CONFLICT` with the conflicting session id in the message

#### Scenario: Conflicting instructor skipped during template materialization
- **WHEN** `class_templates` creation or update expands sessions and an instructor conflicts on a specific slot
- **THEN** the system SHALL create the session without that instructor's `leads` row (logged at WARN) rather than rejecting the entire template

### Requirement: Schedule-change notifications

The system SHALL notify enrolled students when a session they are enrolled in is rescheduled or cancelled.

#### Scenario: Notify on cancel
- **WHEN** `session.cancelled` is published
- **THEN** the notifications consumer SHALL queue an email to every student whose enrollment status was `confirmed` or `waitlisted` at the time of cancellation

#### Scenario: Notify on reschedule
- **WHEN** `session.rescheduled` is published with `starts_at`/`ends_at`/`room` changes
- **THEN** the notifications consumer SHALL queue an email to every student with `confirmed` enrollment on the session

