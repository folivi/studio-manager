# attendance Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Mark attendance from the session roster

Profiles holding `class_session.canMarkAttendance` SHALL be able to mark attendance. The permission resolves to: any school staff role (owner/manager/receptionist/instructor) OR a profile in the `leads` relation for this specific session OR the parent organization's owner/manager (ReBAC inheritance).

#### Scenario: Mark a student present
- **WHEN** a permitted profile submits `POST /sessions/:id/attendance` with `student_profile_id` and `status='present'`
- **THEN** the system SHALL upsert an `attendances` row keyed by the UNIQUE `(session, student)` index with `marked_by=caller`, `marked_at=now()`, transition the matching enrollment from `confirmed` to `attended`, and emit `attendances.marked`

#### Scenario: Mark absent or no_show
- **WHEN** the same endpoint is called with `status='absent'` or `status='no_show'`
- **THEN** the system SHALL upsert the attendance row and transition the enrollment to `no_show` (per the `attendanceToEnrollmentStatus` mapping in `types.ts` — both `absent` and `no_show` map to enrollment `no_show` in MVP)

#### Scenario: Re-mark is allowed
- **WHEN** an attendance row already exists for `(session, student)` and the same endpoint is called with a different status
- **THEN** the system SHALL update the existing row in place (idempotent on the UNIQUE `(session, student)` index), update `marked_at` and `marked_by` to the latest, and re-evaluate the enrollment-status transition

#### Scenario: Mark late
- **WHEN** the same endpoint is called with `status='late'`
- **THEN** the system SHALL upsert the attendance row and transition the enrollment to `attended`

#### Scenario: Cannot mark on cancelled session
- **WHEN** the session has `status='cancelled'`
- **THEN** the system SHALL return HTTP 409 `SESSION_CANCELLED`

### Requirement: Bulk roster update for tablet check-in

The system SHALL accept a single bulk request to update many attendances at once for fast tablet workflows.

#### Scenario: Bulk mark
- **WHEN** a permitted profile submits `POST /sessions/:id/attendance/bulk` with `{ items: [{ student_profile_id, status }, ...] }` (1-200 items)
- **THEN** the system SHALL pre-validate every item's enrollment eligibility, then write each mark sequentially; on success it returns one `MarkResult` per item with the attendance row + `enrollmentTransitioned` flag

#### Scenario: De-duplication
- **WHEN** the bulk request contains multiple items for the same `student_profile_id`
- **THEN** the system SHALL apply only the LAST item for that student (last-wins semantics)

#### Scenario: Partial failure
- **WHEN** the pre-validation phase finds any item invalid (e.g., student not enrolled, session cancelled)
- **THEN** the system SHALL reject the entire batch BEFORE writing any row and return HTTP 422 with the failing item's reason. (MVP note: if a write fails AFTER successful pre-validation, prior writes in the batch ARE preserved — the design captures this as a Phase 11 cleanup item to wrap in a single SurrealDB BEGIN/COMMIT block.)

### Requirement: Roster view

Instructors of the session, managers, and receptionists SHALL be able to retrieve a session's roster with attendance status.

#### Scenario: Get roster
- **WHEN** an authorized user calls `GET /sessions/:id/roster`
- **THEN** the system SHALL return the list of confirmed/attended/no_show enrollments with student name, photo, contact, current attendance status (or null if not yet marked), and the pricing source they used

### Requirement: Read-your-own attendance

A student SHALL be able to see their own attendance history at a school.

#### Scenario: Student attendance history
- **WHEN** a student calls `GET /me/attendance?school=:schoolId`
- **THEN** the system SHALL return the list of attendance rows linked to the student in that school, ordered by `marked_at` descending, paginated to 50 per page

### Requirement: Walk-in attendance is out of scope

The MVP SHALL NOT support walk-in attendance (marking present a student who is not pre-enrolled). A walk-in attempt SHALL return HTTP 422 `NOT_ENROLLED`.

#### Scenario: Walk-in rejected
- **WHEN** an instructor attempts to mark attendance for a `student_id` that has no `enrollments` row of status `confirmed`/`waitlisted` for the session
- **THEN** the system SHALL return HTTP 422 `NOT_ENROLLED`

