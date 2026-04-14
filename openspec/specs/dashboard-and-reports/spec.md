# dashboard-and-reports Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Today's classes widget

The system SHALL provide a dashboard endpoint returning today's classes for a school. Gated by `school.canManageStudents` (any school staff can see day-to-day operations).

#### Scenario: Get today's classes
- **WHEN** a permitted profile calls `GET /schools/:schoolId/dashboard/today-classes`
- **THEN** the system SHALL return all `class_sessions` of the school with `starts_at` between today's 00:00 and 23:59:59 (UTC in MVP — Phase 11 cleanup will use the school's `timezone`), ordered by `starts_at`, including the template title, room name, capacity, confirmed enrollment count, and status

### Requirement: Today's attendance widget

The system SHALL provide a dashboard endpoint returning today's attendance summary.

#### Scenario: Get today's attendance
- **WHEN** an owner/manager calls `GET /schools/:schoolId/dashboard/today-attendance`
- **THEN** the system SHALL return per-session counts of `present`, `absent`, `late`, `no_show`, and `not_yet_marked` for sessions whose `starts_at` is today

### Requirement: Active students count

The system SHALL provide an endpoint that returns the count of active students in a school.

#### Scenario: Get active student count
- **WHEN** an owner/manager calls `GET /schools/:schoolId/dashboard/active-students`
- **THEN** the system SHALL return the count of distinct students who have either (a) at least one `confirmed` or `attended` enrollment in the last 30 days, or (b) an active membership or class pack with remaining credits

### Requirement: Unpaid items widget

The system SHALL surface unpaid invoices on the dashboard.

#### Scenario: Get unpaid invoices summary
- **WHEN** an owner/manager calls `GET /schools/:schoolId/dashboard/unpaid`
- **THEN** the system SHALL return the count and total cents of all `invoices` with `status ∈ {unpaid, partially_paid}` in that school

### Requirement: Basic revenue indicator

The system SHALL provide a simple revenue indicator over the last 30 days.

#### Scenario: Get revenue
- **WHEN** an owner/manager calls `GET /schools/:schoolId/dashboard/revenue?days=30`
- **THEN** the system SHALL return the sum of `payments.amount_cents` recorded in the last `days` days for the school, plus a per-day breakdown for the same window (capped to `days` ≤ 90)

### Requirement: Class occupancy indicator

The system SHALL provide a simple class occupancy indicator.

#### Scenario: Get occupancy
- **WHEN** an owner/manager calls `GET /schools/:schoolId/dashboard/occupancy?days=30`
- **THEN** the system SHALL return the average ratio `confirmed_enrollments / capacity` across all `class_sessions` whose `starts_at` is in the last `days` days, plus the top 5 most-booked templates and the bottom 5 by occupancy

### Requirement: CSV export is out of scope

The MVP SHALL NOT expose CSV export endpoints. Reports beyond the dashboard widgets are out of scope.

#### Scenario: CSV path returns 404
- **WHEN** a client calls any path containing `/export.csv`
- **THEN** the system SHALL return HTTP 404 `NOT_FOUND`

