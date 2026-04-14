# locations-and-rooms Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Create a location under a school

Profiles holding the `school.manage_facilities` ReBAC permission SHALL create locations under a school. The permission inherits through the `schools.organization` link — an organization owner/manager can manage facilities across all schools in the org without a direct school membership.

#### Scenario: Create a location
- **WHEN** a profile with `school.manage_facilities` on the school submits `POST /schools/:schoolId/locations` with at least `name`
- **THEN** the system SHALL create a `locations` record linked to the school and return it

### Requirement: Create a room under a location

Profiles holding the `location.edit` ReBAC permission SHALL create rooms under a location. `location.edit` is derived by following the `locations.school` link and checking `school.manage_facilities`.

#### Scenario: Create a room
- **WHEN** a profile with `location.edit` on the location submits `POST /locations/:locationId/rooms` with `name`, `capacity` (>= 1), and `active` (defaults true)
- **THEN** the system SHALL create a `rooms` record linked to the location and return it

#### Scenario: Capacity must be at least 1
- **WHEN** a client submits `capacity` < 1
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR`

### Requirement: List locations and rooms scoped to a school

Members of a school SHALL be able to list its locations and rooms.

#### Scenario: List locations
- **WHEN** a member of the school calls `GET /schools/:schoolId/locations`
- **THEN** the system SHALL return the list of locations for that school

#### Scenario: List rooms
- **WHEN** a member of the school calls `GET /locations/:locationId/rooms`
- **THEN** the system SHALL return the list of rooms for that location

### Requirement: Edit and deactivate rooms

Owners and school managers SHALL be able to update room metadata and toggle the active flag.

#### Scenario: Update a room
- **WHEN** a user with `role ∈ {owner, manager}` on the school submits `PATCH /rooms/:id` with any of `name`, `capacity`, `active`, `notes`
- **THEN** the system SHALL apply the patch and return the updated room

#### Scenario: Inactive room blocks new templates and sessions
- **WHEN** a client attempts to create a `class_templates` row or `class_sessions` row referencing a room with `active=false`
- **THEN** the system SHALL return HTTP 422 `ROOM_INACTIVE`

### Requirement: Rooms cannot host overlapping sessions

The system SHALL refuse to schedule two `class_sessions` of status `scheduled` in the same room with overlapping time windows.

#### Scenario: Direct overlap rejected
- **WHEN** a client attempts to insert or update a `class_sessions` row whose `[starts_at, ends_at)` window overlaps any existing `scheduled` session in the same room
- **THEN** the system SHALL return HTTP 409 `ROOM_CONFLICT` with the conflicting session id in the error details

