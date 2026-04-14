# organization-management Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Create an organization

The system SHALL allow an authenticated user **with a populated profile** to create an organization. The creator's profile SHALL be assigned the `owner` role on the new organization. Memberships always link `profiles`, never `users`.

#### Scenario: Successful creation
- **WHEN** an authenticated user with a verified email and an existing profile submits `POST /orgs` with at least `name`, `currency`, `timezone`, and `locale`
- **THEN** the system SHALL create an `organizations` record, create a `member_of_org` relation from the creator's **profile** to the new organization with `role='owner'` and `joined_at=now()`, return the created organization, and emit `organizations.created`

#### Scenario: Creator has no profile
- **WHEN** an authenticated user with a verified email but no profile calls `POST /orgs`
- **THEN** the system SHALL return HTTP 403 `PROFILE_REQUIRED`

#### Scenario: Missing required fields
- **WHEN** a client omits any of `name`, `currency`, `timezone`, or `locale`
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR`

### Requirement: Edit organization business details

Only profiles holding the `organization.edit` permission (ReBAC) SHALL edit business details of an organization.

#### Scenario: Owner or manager edits the organization
- **WHEN** a profile with role `owner` or `manager` on `member_of_org` submits `PATCH /orgs/:id` with any of `name`, `vat_number`, `currency`, `timezone`, `locale`, `contact_email`, `contact_phone`, `address`
- **THEN** the system SHALL apply the patch and emit `organizations.updated`; the action SHALL be recorded in `audit_logs`

#### Scenario: Non-permissioned profile cannot edit
- **WHEN** a profile without the `organization.edit` permission attempts `PATCH /orgs/:id`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

### Requirement: Invite staff by email

Owners and managers SHALL be able to invite new staff members to an organization or to a specific school within it.

#### Scenario: Send an invitation
- **WHEN** an `owner` or `manager` of the organization submits `POST /orgs/:id/invitations` with `email`, `role` (one of `manager`, `instructor`, `receptionist`), and optionally a `school_id`
- **THEN** the system SHALL create a `staff_invitations` record with a hashed token (raw token returned in the response and emailed to the recipient), `expires_at = now() + 7 days`, and emit `staff.invited`

#### Scenario: Accept an invitation
- **WHEN** any user (authenticated or new) calls `POST /invitations/accept` with a valid unexpired unused raw token
- **THEN** the system SHALL: (a) if the recipient does not exist as a user, require sign-up first and reject with HTTP 401 `SIGNUP_REQUIRED`; (b) if the user exists, create a `member_of_org` relation (and optionally `member_of_school`) with the role from the invitation, mark the invitation `accepted_at`, and return HTTP 200 with the membership

#### Scenario: Expired invitation
- **WHEN** a client calls `POST /invitations/accept` with an expired or already-used token
- **THEN** the system SHALL return HTTP 400 `INVALID_INVITATION`

### Requirement: List organization members

Owners and managers of an organization SHALL be able to list its members. Members returned are profiles, never users.

#### Scenario: List members
- **WHEN** an owner or manager of the organization calls `GET /orgs/:id/members`
- **THEN** the system SHALL return `[{ id, profileId, role, joined_at }, ...]` — a list of memberships with the profile id, role, and join timestamp. The user record is never included.

### Requirement: List the current user's organizations

The system SHALL expose a convenience endpoint returning the organizations the requesting profile belongs to.

#### Scenario: Onboarding uses this to decide routing
- **WHEN** an authenticated user with a verified email and a populated profile calls `GET /me/organizations`
- **THEN** the system SHALL return the list of organizations the user's profile is a member of, each augmented with the user's `role` on that org; the frontend uses the empty/non-empty result to choose between `/onboarding/organization` and the dashboard

