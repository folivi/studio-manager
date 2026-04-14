# pricing-and-memberships Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Pricing plans (drop-in, membership, class pack, workshop ticket)

Owners and managers SHALL be able to define pricing plans of four kinds.

#### Scenario: Create a drop-in price
- **WHEN** an owner or manager submits `POST /schools/:schoolId/pricing-plans` with `kind='drop_in'`, `name`, `price_cents`, `currency`
- **THEN** the system SHALL create the `pricing_plans` row with `active=true`

#### Scenario: Create a recurring monthly membership
- **WHEN** the request has `kind='membership'`, `name`, `price_cents`, `currency`, `validity_days=30`, optionally `unlimited=true` (or `unlimited=false` with `credits=N`)
- **THEN** the system SHALL create the row; if `unlimited=true`, `credits` SHALL be ignored

#### Scenario: Create a prepaid class pack
- **WHEN** the request has `kind='class_pack'`, `credits` ≥ 1, optional `validity_days`
- **THEN** the system SHALL create the row

#### Scenario: Create a workshop ticket plan
- **WHEN** the request has `kind='workshop_ticket'`, `price_cents`, `currency`
- **THEN** the system SHALL create the row

### Requirement: Active / inactive plans

Owners and managers SHALL be able to deactivate a pricing plan.

#### Scenario: Deactivate a plan
- **WHEN** an owner or manager submits `PATCH /pricing-plans/:id` with `active=false`
- **THEN** the system SHALL set `active=false`; the plan SHALL no longer be selectable for new memberships, packs, or invoices, but existing ones SHALL continue to function

### Requirement: Issue a membership to a student

Profiles holding `school.canManageFinance` SHALL be able to issue a membership.

#### Scenario: Issue a 30-day membership
- **WHEN** a profile with `school.canManageFinance` submits `POST /schools/:schoolId/students/:studentProfileId/memberships` with `plan_id` (kind=`membership`) and optional `starts_at` (defaults to `now()`)
- **THEN** the system SHALL: validate the plan is active and of kind `membership`; validate the student is a `member_of_school`; compute `ends_at = starts_at + plan.validity_days days`; create a `memberships` row with `status='active'`, link `student=profiles:<pid>`, `plan=pricing_plans:<id>`, `school=schools:<id>`; emit `memberships.issued`; record an `audit_logs` entry. (Invoice creation is wired in Phase 8.)

#### Scenario: Plan-school mismatch
- **WHEN** the supplied plan belongs to a different school than the URL school
- **THEN** the system SHALL return HTTP 409 `CONFLICT`

### Requirement: Issue a class pack to a student

Profiles holding `school.canManageFinance` SHALL be able to issue a class pack.

#### Scenario: Issue a 10-class pack
- **WHEN** a profile with `school.canManageFinance` submits `POST /schools/:schoolId/students/:studentProfileId/class-packs` with `plan_id` (kind=`class_pack`)
- **THEN** the system SHALL: validate plan + student membership; create a `class_packs` row with `credits_total = plan.credits`, `credits_remaining = plan.credits`, `expires_at = now() + plan.validity_days` (or null if `validity_days` is null), `status='active'`; emit `class_packs.issued`; audit-log. (Invoice creation is wired in Phase 8.)

### Requirement: Credits ledger (atomic)

The system SHALL record every credit movement in `credit_transactions`. The ledger row and the `class_packs.credits_remaining` update SHALL be performed inside a single SurrealDB transaction (`BEGIN TRANSACTION; ... COMMIT TRANSACTION;`) so the balance and the ledger never diverge.

#### Scenario: Booking decrements
- **WHEN** an enrollment confirms via a class pack (Phase 6 calls `class_packs.decrement(packId, 'enrollment')`)
- **THEN** the system SHALL atomically (a) UPDATE `class_packs` setting `credits_remaining = credits_remaining - 1` (rejecting if `credits_remaining = 0` or `status != 'active'`), and (b) CREATE a `credit_transactions` row with `delta=-1`, `reason='enrollment'`, `class_pack` link. If the new `credits_remaining = 0`, the system SHALL transition `status` to `exhausted` and emit `class_packs.exhausted`.

#### Scenario: Cancellation refund increments
- **WHEN** an enrollment is cancelled before the cancellation deadline and used a class pack (Phase 6 calls `class_packs.increment(packId, 'cancellation_refund')`)
- **THEN** the system SHALL atomically UPDATE the pack's `credits_remaining + 1` (rejecting if it would exceed `credits_total`) and insert a `credit_transactions` row. If the pack was previously `exhausted`, status flips back to `active`.

#### Scenario: Ledger is append-only
- **WHEN** any client attempts to UPDATE or DELETE a `credit_transactions` row
- **THEN** the operation SHALL fail at the repository layer (no `update`/`delete` methods exposed)

#### Scenario: Read the ledger for a pack
- **WHEN** a profile with `class_pack.canView` calls `GET /class-packs/:id/transactions`
- **THEN** the system SHALL return the ledger entries for that pack ordered by `occurred_at` descending

### Requirement: Expiry handling

The system SHALL prevent use of expired memberships and packs and SHALL flip their status accordingly via a nightly cron task.

#### Scenario: Expired membership rejected at booking
- **WHEN** a booking attempts to use a membership where `ends_at <= now()` or `status != 'active'`
- **THEN** the system SHALL return HTTP 422 `MEMBERSHIP_EXPIRED`

#### Scenario: Expired pack rejected at booking
- **WHEN** a booking attempts to use a class pack where `expires_at <= now()` or `credits_remaining <= 0` or `status != 'active'`
- **THEN** the system SHALL return HTTP 422 `PACK_EXPIRED` (or `PACK_EMPTY` if `credits_remaining = 0`)

#### Scenario: Nightly expiry sweep
- **WHEN** the cron task `mark_expired_memberships_and_packs` runs nightly at 03:00 UTC
- **THEN** the system SHALL set `status='expired'` on every membership/pack whose `ends_at` (or `expires_at`) is in the past; for memberships about to expire within 7 days, the system SHALL emit `membership.expiring` so the notifications consumer can warn the student

### Requirement: Promo codes are out of scope

The MVP SHALL NOT include promo codes. The schema SHALL reserve the field shape via the `pricing_plans` row's `name` (free-form) but no `promo_codes` table is added in this change.

#### Scenario: No promo code endpoint
- **WHEN** a client calls any path containing `/promo`
- **THEN** the system SHALL return HTTP 404 `NOT_FOUND`

