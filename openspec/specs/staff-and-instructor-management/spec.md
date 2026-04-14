# staff-and-instructor-management Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: School-member model (no separate instructor/student tables)

The system SHALL represent every staff member, instructor, and student at a school as a single `member_of_school` edge from their regular profile to the school — there SHALL NOT be separate `instructor_profiles` or `student_profiles` entities. The edge carries at most one row per (profile, school) pair with:

- `role`: `owner` | `manager` | `receptionist` | `instructor` | `student`
- `is_instructor`: boolean (orthogonal to role — `owner` and `manager` can also teach)
- `notes`: free-form admin note
- Instructor-only fields (meaningful when `is_instructor=true`): `biography`, `dance_styles`, `levels`, `social_links`
- Student-only fields (meaningful when `role='student'`): `active`, `tags`, `student_dance_role`

#### Scenario: One membership row per (profile, school)
- **WHEN** the system attempts to create a second `member_of_school` row for a profile that already has one at the same school
- **THEN** the underlying UNIQUE index on `(in, out)` SHALL reject the insert

#### Scenario: Role-instructor coherence
- **WHEN** a write sets `role='student'` and `is_instructor=true` simultaneously
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR` with message noting that students cannot be instructors

#### Scenario: Auto-set is_instructor for role=instructor
- **WHEN** a membership is created or updated with `role='instructor'` and no explicit `is_instructor` field
- **THEN** the system SHALL default `is_instructor=true`

### Requirement: List staff / instructors of a school

Profiles with `school.manage_staff` permission SHALL be able to list the staff of a school (non-student members). Any school member SHALL be able to list the instructors.

#### Scenario: List staff
- **WHEN** a profile with `school.manage_staff` permission calls `GET /schools/:schoolId/staff`
- **THEN** the system SHALL return all `member_of_school` rows with `role ∈ {owner, manager, receptionist, instructor}`, joined with profile display fields (name, photo, phone, language)

#### Scenario: List instructors
- **WHEN** a profile with `school.canView` permission calls `GET /schools/:schoolId/instructors`
- **THEN** the system SHALL return all `member_of_school` rows with `is_instructor=true`, joined with profile display fields

### Requirement: Self-serve instructor details

A member with `is_instructor=true` SHALL be able to maintain their own instructor details on their membership edge (biography, dance styles, levels, social links).

#### Scenario: Instructor edits own details
- **WHEN** a verified-email member with `is_instructor=true` on a school calls `PUT /schools/:schoolId/me/instructor-details` with any of `biography`, `dance_styles`, `levels`, `social_links`
- **THEN** the system SHALL update the member's own `member_of_school` row with the supplied fields

#### Scenario: Non-instructor cannot use this endpoint
- **WHEN** a member whose `is_instructor=false` (or who has no membership at the school) calls the same endpoint
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR` (instructor-only endpoint)

### Requirement: Admin staff management

Profiles with `school.manage_staff` SHALL be able to change a member's role and instructor flag, update an instructor's details on their behalf, and remove a member. The "last owner" rule prevents accidental lockout.

#### Scenario: Change role
- **WHEN** a profile with `school.manage_staff` calls `PATCH /schools/:schoolId/members/:memberId/role` with `role` and/or `is_instructor`
- **THEN** the system SHALL validate role-instructor coherence, apply the patch, record an `audit_logs` entry (`school.member_updated`), and return the updated row

#### Scenario: Last owner protected
- **WHEN** an admin attempts to change the only remaining `owner` of a school to a non-owner role (or delete their membership)
- **THEN** the system SHALL return HTTP 409 `CONFLICT` with message "Cannot demote/remove the last owner"

#### Scenario: Admin sets instructor details on behalf of member
- **WHEN** a profile with `school.manage_staff` calls `PATCH /schools/:schoolId/members/:memberId/instructor-details` with any of `biography`, `dance_styles`, `levels`, `social_links`, `notes`
- **THEN** the system SHALL apply the patch and audit-log it

#### Scenario: Remove a member
- **WHEN** a profile with `school.manage_staff` calls `DELETE /schools/:schoolId/members/:memberId` and the target is not the last owner
- **THEN** the system SHALL delete the membership row, emit `member_of_school.deleted`, and record an `audit_logs` entry (`school.member_removed`)

### Requirement: Staff invitations also support students

The existing staff-invitation flow SHALL accept `role='student'` so admins can onboard students via the same email-token mechanism as staff. On accept, the invitation creates a `member_of_school` row with the invited role on the accepting profile.

#### Scenario: Invite a student
- **WHEN** an admin with `organization.invite_staff` on the org submits `POST /orgs/:orgId/invitations` with `role='student'` and a `school_id`
- **THEN** the system SHALL create a staff-invitation row the same way as for staff roles; on accept it creates a `member_of_school` with `role='student'`, `active=true`

#### Scenario: Invalid role
- **WHEN** the invite body carries a role other than `manager | instructor | receptionist | student`
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR`

