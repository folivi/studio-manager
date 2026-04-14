## ADDED Requirements

### Requirement: dance_role is a self-declared enum on the user's profile

The `dance_role` field on `profiles` SHALL only accept one of four canonical values: `leader`, `follower`, `both`, or `not_applicable`. The field is optional — omitting it is valid and means "role unspecified." The value is self-declared by the authenticated user via `PUT /me/profile`; it is never assigned by staff.

The backend SHALL enforce the enum at the HTTP boundary via the `MyProfileSchema` TypeBox schema. An invalid value SHALL return HTTP 400 with a validation error. No SurrealDB ASSERT is required.

#### Scenario: Valid dance_role accepted
- **WHEN** a verified-email user calls `PUT /me/profile` with `dance_role` set to one of `leader`, `follower`, `both`, or `not_applicable`
- **THEN** the system SHALL persist the value and return the updated profile

#### Scenario: Invalid dance_role rejected
- **WHEN** a verified-email user calls `PUT /me/profile` with `dance_role` set to any value outside the four canonical values (e.g. `"lead"`, `"swing"`, `""`)
- **THEN** the system SHALL return HTTP 400 with a TypeBox validation error

#### Scenario: Omitted dance_role is valid
- **WHEN** a verified-email user calls `PUT /me/profile` without a `dance_role` field
- **THEN** the system SHALL leave any existing `dance_role` unchanged (upsert semantics) and return the updated profile

### Requirement: dance_role does not appear on the onboarding profile step

The onboarding `/onboarding/profile` page SHALL only ask for `first_name` and `last_name` (required). It SHALL NOT include `dance_role`, `display_name`, `phone`, `photo_url`, `language`, or `notifications_opt_out`. Those fields belong on the profile settings page.

#### Scenario: Onboarding profile form is minimal
- **WHEN** an authenticated user with no profile reaches `/onboarding/profile`
- **THEN** the frontend SHALL render a form with exactly two required fields: first name and last name, with no dance_role select

### Requirement: dance_role is an optional select on the profile settings page

The profile settings page SHALL expose `dance_role` as an optional `<Select>` control with the four canonical options and a placeholder that communicates the field is optional. The labels SHALL be: "Leader", "Follower", "Both", "Not applicable".

#### Scenario: User sets dance_role from profile settings
- **WHEN** an authenticated user selects a dance role value on the profile settings page and submits
- **THEN** the frontend SHALL call `PUT /me/profile` with the selected `dance_role` value and display a success confirmation

#### Scenario: User clears dance_role from profile settings
- **WHEN** an authenticated user selects the placeholder / empty option and submits
- **THEN** the frontend SHALL call `PUT /me/profile` omitting `dance_role` entirely (not sending `null` or `""`)
