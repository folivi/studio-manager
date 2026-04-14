# audit-logging Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Append-only audit log of sensitive actions

The system SHALL record an `audit_logs` row for every sensitive action.

#### Scenario: Role change recorded
- **WHEN** a `member_of_org` or `member_of_school` row's `role` field is updated
- **THEN** the system SHALL insert an `audit_logs` row with `action='member.role_changed'`, `actor`=the requesting user, `target_kind='member'`, `target_id`=the relation id, `details`=JSON string with `from`/`to`/`scope`, and `occurred_at=now()`

#### Scenario: Payment recorded
- **WHEN** a `payments` row is created or its `status` changes
- **THEN** the system SHALL insert an `audit_logs` row with `action='payment.recorded'` (or `'payment.refunded'`)

#### Scenario: Class cancellation recorded
- **WHEN** a `class_sessions` row's `status` is set to `cancelled`
- **THEN** the system SHALL insert an `audit_logs` row with `action='session.cancelled'` and `target_id`=the session id

#### Scenario: Manual enrollment recorded
- **WHEN** an `enrollments` row is created by a user other than the student themselves
- **THEN** the system SHALL insert an `audit_logs` row with `action='enrollment.manual'`

#### Scenario: Major settings change recorded
- **WHEN** any of `schools.cancellation_hours`, `schools.waitlist_enabled`, `schools.booking_deadline_minutes`, or `schools.enrollment_open` changes
- **THEN** the system SHALL insert an `audit_logs` row with `action='school.settings_updated'` and `details`=JSON string of the changed fields

### Requirement: Audit log is append-only

The system SHALL NOT expose endpoints that update or delete audit log rows.

#### Scenario: No update endpoint
- **WHEN** a client calls `PATCH /audit-logs/:id` or `DELETE /audit-logs/:id`
- **THEN** the system SHALL return HTTP 405 `METHOD_NOT_ALLOWED`

### Requirement: Read access to audit logs

Profiles holding the `audit_log.canView` (school) or `audit_log.canViewOrg` (org) ReBAC permission SHALL be able to read audit logs. The permission resolves to **owner / manager only** at either school or parent-organization level — receptionists and instructors are explicitly excluded.

#### Scenario: List with filters (school-scoped)
- **WHEN** a profile with `audit_log.canView` calls `GET /schools/:schoolId/audit-logs?action=&actor=&target_kind=&target_id=&from=&to=&limit=&offset=`
- **THEN** the system SHALL return the matching rows ordered by `occurred_at` descending, with `limit` clamped to 1-200 (default 50) and `offset` for pagination

#### Scenario: List with filters (org-scoped)
- **WHEN** a profile with `audit_log.canViewOrg` calls `GET /orgs/:organizationId/audit-logs?...` with the same query params
- **THEN** the system SHALL return matching rows for actions whose `organization` link matches

#### Scenario: Receptionist cannot read
- **WHEN** a receptionist or instructor attempts `GET /schools/:schoolId/audit-logs`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

