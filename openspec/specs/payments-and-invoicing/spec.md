# payments-and-invoicing Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Manual payment recording

Profiles holding `school.canManageFinance` SHALL be able to record a payment received by card, cash, bank transfer, or manual means.

#### Scenario: Record a cash payment
- **WHEN** a profile with `school.canManageFinance` submits `POST /payments` with `amount_cents`, `currency` (3-char ISO), `method='cash'`, `school_id`, optional `received_at` (defaults to now), optional `invoice_id`, optional `note`
- **THEN** the system SHALL create a `payments` row with `status='recorded'`, `recorded_by` = the caller's profile, link the invoice if supplied, recompute the linked invoice's status (`recomputeStatus`), emit `payments.recorded`, and record an `audit_logs` entry with `action='payment.recorded'`

#### Scenario: Currency must match the invoice
- **WHEN** the payment's `currency` differs from the invoice's `currency`
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR`

#### Scenario: Cannot pay a refunded invoice
- **WHEN** the linked invoice is already `status='refunded'`
- **THEN** the system SHALL return HTTP 409 `CONFLICT`

#### Scenario: Method must be one of card/cash/bank/manual
- **WHEN** the request has any other `method` value
- **THEN** the system SHALL return HTTP 422 `VALIDATION_ERROR` (TypeBox-rejected at the controller level)

### Requirement: Invoice records

The system SHALL generate and maintain `invoices` rows for every chargeable event (membership, pack, booking-with-drop-in, workshop ticket). Invoice creation is performed via direct service-to-service calls from the upstream feature; failure to create the invoice is logged but does NOT block the upstream operation (admin can re-issue manually).

#### Scenario: Invoice on membership issuance
- **WHEN** `memberships.issue(...)` succeeds
- **THEN** the system SHALL call `invoices.createForPlan({ planId, studentProfileId, schoolId })` which creates an `invoices` row + one `invoice_lines` row referencing the plan, with `subtotal_cents = plan.price_cents`, `tax_cents = 0`, `discount_cents = 0`, `total_cents = subtotal_cents`, `status='unpaid'`, `number = nextNumber(schoolId, now)`, `issued_at = now()`. Emits `invoices.issued`.

#### Scenario: Invoice on class pack issuance
- **WHEN** `class_packs.issue(...)` succeeds
- **THEN** the system SHALL create an analogous invoice via the same service call.

#### Scenario: Invoice on drop-in booking
- **WHEN** an enrollment confirms with `pricing_source='drop_in'` and a `drop_in_plan_id` is supplied
- **THEN** the system SHALL validate the plan is `kind='drop_in'` and belongs to the same school as the session, then call `invoices.createForPlan(...)` to create the unpaid invoice.

#### Scenario: Drop-in without plan id
- **WHEN** an enrollment confirms with `pricing_source='drop_in'` and no `drop_in_plan_id`
- **THEN** the enrollment SHALL still confirm, but no invoice is created (admin can issue one manually). The `drop_in_plan_id` field is optional in the booking body for this reason.

#### Scenario: Invoice creation failure is non-fatal
- **WHEN** `invoices.createForPlan(...)` throws while issuing a membership/pack/booking
- **THEN** the upstream operation SHALL still succeed; the failure SHALL be logged at ERROR level with the upstream entity id so admins can re-issue the invoice manually.

### Requirement: Invoice number is unique within a school

The system SHALL allocate sequential invoice numbers per school.

#### Scenario: Numbering
- **WHEN** an invoice is created in a school where the highest existing `number` is `INV-2026-0007`
- **THEN** the new invoice SHALL receive `number = 'INV-2026-0008'`; numbering resets per calendar year

### Requirement: Refund flag

The system SHALL allow an owner or manager to flag an invoice as refunded for record-keeping. Actual refund processing is out of MVP scope.

#### Scenario: Mark refunded
- **WHEN** an owner or manager submits `POST /invoices/:id/refund` with a `note`
- **THEN** the system SHALL set `status='refunded'`, append a `note` to the invoice, emit `invoice.refunded`, and record an `audit_logs` entry

### Requirement: Read invoices and payments

Owners, managers, receptionists, and the student that owns the invoice SHALL be able to read it.

#### Scenario: Staff list invoices for a school
- **WHEN** an owner/manager/receptionist calls `GET /schools/:schoolId/invoices?status=unpaid`
- **THEN** the system SHALL return invoices of the school filtered by status, with student name and total

#### Scenario: Student lists their own invoices
- **WHEN** a student calls `GET /me/invoices?school=:schoolId`
- **THEN** the system SHALL return only invoices where `student=self`

### Requirement: Payment confirmation notification

The system SHALL emit `payment.recorded` so the notifications consumer can email the student a payment receipt.

#### Scenario: Receipt on payment
- **WHEN** `payment.recorded` is published
- **THEN** the notifications consumer SHALL queue an email to the student with payment amount, method, date, and invoice number

