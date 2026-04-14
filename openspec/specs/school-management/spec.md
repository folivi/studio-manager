# school-management Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Create a school under an organization

Owners and organization managers SHALL be able to create a school under an organization they belong to.

#### Scenario: Successful school creation
- **WHEN** a user whose profile has `role ∈ {owner, manager}` on the organization submits `POST /orgs/:orgId/schools` with at least `name`
- **THEN** the system SHALL create a `schools` record linked to the organization, default `timezone`/`currency` from the organization if not provided, create a `member_of_school` relation from the creator's **profile** to the new school with `role='owner'` and `is_instructor=false`, emit `schools.created`, and record an `audit_logs` entry with `action='school.created'` and the actor's profile id

#### Scenario: Non-owner cannot create
- **WHEN** a user without `owner`/`manager` role on the organization attempts `POST /orgs/:orgId/schools`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

### Requirement: Edit school settings

Profiles holding the `school.edit` ReBAC permission SHALL edit a school's operating settings. `school.edit` is granted by:
- `member_of_school` with role `owner` or `manager` (direct), OR
- `member_of_org` with role `owner` or `manager` on the school's parent organization (inherited via graph traversal of `schools.organization`).

#### Scenario: School owner edits settings
- **WHEN** a profile with `member_of_school` role `owner` or `manager` submits `PATCH /schools/:id` with any of the editable fields
- **THEN** the system SHALL apply the patch, emit `schools.updated`, and record an `audit_logs` entry with `action='school.settings_updated'`

#### Scenario: Parent-org owner edits a school (inherited)
- **WHEN** a profile is `owner`/`manager` of the org that owns the school but has no direct `member_of_school` row
- **THEN** the system SHALL still allow the edit (ReBAC inherits through the `schools.organization` link), applying the same patch + audit entry

#### Scenario: Non-permissioned profile cannot edit
- **WHEN** a profile without `school.edit` attempts `PATCH /schools/:id`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

### Requirement: List schools

Members of an organization SHALL be able to list the schools of that organization.

#### Scenario: List org schools
- **WHEN** a member of the organization calls `GET /orgs/:orgId/schools`
- **THEN** the system SHALL return all schools whose `organization` link matches `:orgId`

