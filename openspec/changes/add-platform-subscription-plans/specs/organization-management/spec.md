## MODIFIED Requirements

### Requirement: Create an organization

The system SHALL allow an authenticated user **with a populated profile** to create an organization. The creator's profile SHALL be assigned the `owner` role on the new organization. Memberships always link `profiles`, never `users`. The creator's profile SHALL also be recorded as the organization's `created_by` — the single profile entitled to manage that organization's subscription.

#### Scenario: Successful creation
- **WHEN** an authenticated user with a verified email and an existing profile submits `POST /orgs` with at least `name`, `currency`, `timezone`, and `locale`
- **THEN** the system SHALL create an `organizations` record with `created_by = <requesting profile's record id>`, create a `member_of_org` relation from the creator's **profile** to the new organization with `role='owner'` and `joined_at=now()`, return the created organization (with `created_by` populated), and emit `organizations.created`

#### Scenario: Creator has no profile
- **WHEN** an authenticated user with a verified email but no profile calls `POST /orgs`
- **THEN** the system SHALL return HTTP 403 `PROFILE_REQUIRED`

#### Scenario: Missing required fields
- **WHEN** a client omits any of `name`, `currency`, `timezone`, or `locale`
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR`

#### Scenario: created_by is immutable through edit routes
- **WHEN** any client submits `PATCH /orgs/:id` with a `created_by` field in the body
- **THEN** the system SHALL ignore the field — `created_by` SHALL only change via `POST /orgs/:id/transfer-ownership`

## ADDED Requirements

### Requirement: Transfer organization ownership

The system SHALL allow the current org owner (the profile referenced by `organizations.created_by`) to transfer ownership to another profile that is already a member of the org with role `owner`. This is the only path that mutates `created_by`.

#### Scenario: Successful transfer
- **WHEN** the profile referenced by `organizations.created_by` calls `POST /orgs/:orgId/transfer-ownership` with body `{ to_profile_id }` AND `to_profile_id` is a `member_of_org` of this org with `role='owner'`
- **THEN** the system SHALL update `organizations.created_by` to `to_profile_id`, insert an `audit_logs` row with `action='organization.owner_changed'` and `details={from, to}`, and return the updated organization

#### Scenario: Non-owner cannot transfer
- **WHEN** any profile other than the current `created_by` calls `POST /orgs/:orgId/transfer-ownership`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

#### Scenario: Transfer target must be an existing owner-role member
- **WHEN** the current owner submits `to_profile_id` that does not have a `member_of_org` row with `role='owner'` for this org
- **THEN** the system SHALL return HTTP 422 `INVALID_TRANSFER_TARGET`

### Requirement: Backfill created_by for pre-existing organizations

The system SHALL include a one-time data migration that populates `created_by` for organizations created before this change shipped, choosing the earliest `member_of_org` edge with `role='owner'` for each org.

#### Scenario: Backfill picks earliest owner
- **WHEN** the migration runs against an org that has multiple `member_of_org` rows with `role='owner'`
- **THEN** the system SHALL set `created_by` to the profile of the row with the smallest `joined_at`

#### Scenario: Org with no owner edge is logged
- **WHEN** the migration encounters an org with zero `member_of_org` rows of `role='owner'`
- **THEN** the system SHALL leave `created_by` null AND log a `WARN` line containing the org id so operators can fix it manually
