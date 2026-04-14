# student-management Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Students are regular profiles

Students SHALL be regular profiles linked to a school via a `member_of_school` row with `role='student'`. There is no separate `student_profiles` entity. All student sign-up paths produce the same three-step account: Firebase sign-up → shadow `users` row → populated `profiles` row. Only after that does the profile gain a `member_of_school` row at a school (via self-registration or invitation).

#### Scenario: Student account shape
- **WHEN** a user signs up as a student
- **THEN** the system SHALL create exactly one `users` row (Firebase UID) and one `profiles` row (linked 1:1 to the user), identical to the account shape of any other role

#### Scenario: Student at a school
- **WHEN** a profile is a student at School X
- **THEN** the system SHALL represent this via a single `member_of_school` row with `in=profiles:<pid>`, `out=schools:<sid>`, `role='student'`, `active=true`, and optional `tags`, `student_dance_role`

### Requirement: Self-registration of a student

The system SHALL allow an authenticated verified-email user with a profile to self-register as a student of a school whose `enrollment_open=true`.

#### Scenario: Self-register at an open-enrollment school
- **WHEN** an authenticated user with a profile submits `POST /schools/:schoolId/self-register` and the school has `enrollment_open=true`
- **THEN** the system SHALL create a `member_of_school` row with `role='student'`, `active=true`, and return the row; if a student row already exists for this profile-school pair, return the existing row (idempotent)

#### Scenario: Enrollment closed
- **WHEN** the school has `enrollment_open=false`
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR` with message "Enrollment is closed at this school"

#### Scenario: Profile already holds a non-student role at this school
- **WHEN** a profile that is currently `manager` (or any non-student role) at a school calls self-register
- **THEN** the system SHALL return HTTP 409 `CONFLICT` (cannot silently change role via self-register)

### Requirement: Admin-created students

Profiles with `school.manage_students` permission SHALL be able to create students. Two paths:
1. **Existing profile** — call the admin member patch endpoint (`PATCH /schools/:schoolId/members/:memberId/role`) to assign `role='student'`.
2. **New email** — create a student invitation via the staff-invitation flow with `role='student'` and the target school id. The invited user signs up normally and accepts the token.

#### Scenario: Invite a new email as student
- **WHEN** an admin submits `POST /orgs/:orgId/invitations` with `email`, `role='student'`, `school_id`
- **THEN** the system SHALL create a `staff-invitations` row; on `POST /invitations/accept` the accepting profile gets `member_of_school(role='student', active=true)` at that school

### Requirement: Search students

Profiles with `school.manage_students` SHALL be able to search students of a school by profile name and active flag.

#### Scenario: Search by name
- **WHEN** a profile with `school.manage_students` calls `GET /schools/:schoolId/students?q=<query>` with a non-empty query
- **THEN** the system SHALL return `member_of_school` rows with `role='student'` whose joined profile's `first_name`, `last_name`, or `display_name` contains the query (case-insensitive)

#### Scenario: Filter by active flag
- **WHEN** the same endpoint is called with `?active=false`
- **THEN** the system SHALL return only inactive students

#### Scenario: Unfiltered list
- **WHEN** the endpoint is called with no query params
- **THEN** the system SHALL return all student memberships of the school (with joined profile fields)

### Requirement: Update student details (admin)

Profiles with `school.manage_students` SHALL be able to update student-specific fields on a member's edge.

#### Scenario: Admin updates tags / notes / active / dance role
- **WHEN** an admin calls `PATCH /schools/:schoolId/members/:memberId/student-details` with any of `active`, `tags`, `student_dance_role`, `notes`
- **THEN** the system SHALL apply the patch to the member's `member_of_school` row, record an `audit_logs` entry (`school.member_updated`), and return the updated row

#### Scenario: Deactivate a student
- **WHEN** `active=false` is set on a student's member row
- **THEN** later phases (enrollment) SHALL refuse new bookings for that student; existing bookings remain intact

### Requirement: Student profile view

Profiles with `school.manage_students` SHALL be able to read a student's full context at a school, and students SHALL be able to read their own.

#### Scenario: Staff view
- **WHEN** an admin calls `GET /schools/:schoolId/members/:memberId`
- **THEN** the system SHALL return the `member_of_school` row joined with profile display fields

#### Scenario: Student view of own
- **WHEN** a student fetches their own membership via the listing endpoints filtered to themselves (e.g. later phases will add `GET /me/schools/:schoolId`)
- **THEN** the system SHALL return the same shape scoped to the requesting profile

