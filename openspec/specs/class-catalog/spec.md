# class-catalog Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Create a class template

Profiles with the `school.manage_facilities` ReBAC permission SHALL be able to create a class template that defines a recurring or one-off class offering. Instructor assignments are stored as `teaches` relations (profiles → class_templates).

#### Scenario: Create a recurring template
- **WHEN** a profile with `school.manage_facilities` submits `POST /schools/:schoolId/class-templates` with `title`, `duration_minutes`, `capacity`, `start_date`, `recurrence_rrule` (RFC 5545), optional `end_date`, optional `description`/`dance_style`/`level`/`location_id`/`room_id`/`visibility`/`allowed_pricing_types`, and optional `instructor_profile_ids`
- **THEN** the system SHALL create the `class_templates` row, create `teaches` relations (profiles → class_templates) for each supplied instructor, expand the RRULE up to 90 days from `now()` (or `end_date`, whichever is sooner), insert `class_sessions` rows for each occurrence (status='scheduled', capacity copied from the template), create `leads` relations (profiles → class_sessions) linking instructors to each session, and return `{ template, sessionsCreated }`

#### Scenario: Create a one-off template (no RRULE)
- **WHEN** the request omits `recurrence_rrule`
- **THEN** the system SHALL create exactly one `class_sessions` row at `start_date`

#### Scenario: Capacity must be at least 1
- **WHEN** the request includes `capacity` < 1
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR`

#### Scenario: Instructor must be a school instructor
- **WHEN** any `instructor_profile_ids` entry is not a `member_of_school` for the same school with `is_instructor=true` (or `role='instructor'`)
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR` with message identifying the invalid profile

#### Scenario: Room must be active
- **WHEN** the request references a `room_id` whose `active=false`
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR` (room inactive)

#### Scenario: Conflicting slots are skipped, not failed
- **WHEN** the RRULE expansion produces a slot that conflicts with an existing scheduled session in the same room OR with a conflicting instructor
- **THEN** the system SHALL skip creating that session (logged at WARN level) and continue with the remaining slots. `sessionsCreated` in the response reflects the actual count written

### Requirement: Edit a class template

Owners and managers SHALL be able to edit metadata of a class template and choose whether the change applies to future sessions only.

#### Scenario: Edit future sessions
- **WHEN** an owner or manager submits `PATCH /class-templates/:id` with any of the editable fields and `apply_scope='future'`
- **THEN** the system SHALL update the template, regenerate sessions whose `starts_at >= now()` from the new fields, preserve session ids where possible, and emit `template.updated`

#### Scenario: Edit one session only
- **WHEN** the user wants to change a single occurrence
- **THEN** they SHALL use the scheduling capability's "edit session" endpoint instead; this endpoint SHALL NOT touch individual sessions when `apply_scope='future'`

### Requirement: Visibility flag

Each class template SHALL declare a `visibility` of either `public` (visible to students) or `internal` (visible only to staff).

#### Scenario: Student sees only public templates
- **WHEN** a student calls `GET /schools/:schoolId/class-templates`
- **THEN** the system SHALL return only templates with `visibility='public'`

#### Scenario: Staff see all templates
- **WHEN** a school staff member (owner/manager/instructor/receptionist) calls `GET /schools/:schoolId/class-templates`
- **THEN** the system SHALL return all templates regardless of visibility

### Requirement: Allowed pricing types

A class template SHALL declare which pricing types may be used to book it (subset of `drop_in`, `membership`, `class_pack`, `workshop_ticket`).

#### Scenario: Booking with an excluded pricing type
- **WHEN** an enrollment attempts to use a pricing kind not in the template's `allowed_pricing_types`
- **THEN** the system SHALL return HTTP 422 `PRICING_NOT_ALLOWED`

