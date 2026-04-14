## MODIFIED Requirements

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

#### Scenario: Subscription created
- **WHEN** the Stripe webhook handler activates a `subscriptions` row from `checkout.session.completed`
- **THEN** the system SHALL insert an `audit_logs` row with `action='subscription.created'`, `actor='system'`, `target_kind='subscription'`, `target_id`=the subscription id, `details`=JSON with `{ plan_slug, addons, ends_at }`

#### Scenario: Subscription renewed
- **WHEN** `customer.subscription.updated` advances `starts_at`
- **THEN** the system SHALL insert an `audit_logs` row with `action='subscription.renewed'` and `details`=JSON with `{ previous_ends_at, new_ends_at }`

#### Scenario: Subscription cancelled
- **WHEN** the org owner calls `POST /orgs/:orgId/subscription/cancel`
- **THEN** the system SHALL insert an `audit_logs` row with `action='subscription.cancelled'`, `actor`=the requesting profile, `details`=JSON with `{ effective_at: ends_at }`

#### Scenario: Subscription expired
- **WHEN** either the cron `mark_expired_subscriptions` flips a row to `expired` OR Stripe sends `customer.subscription.deleted`
- **THEN** the system SHALL insert an `audit_logs` row with `action='subscription.expired'` and `actor='system'`

#### Scenario: Subscription payment failed
- **WHEN** the webhook handler processes `invoice.payment_failed`
- **THEN** the system SHALL insert an `audit_logs` row with `action='subscription.payment_failed'`, `actor='system'`, `details`=JSON with `{ stripe_invoice_id, amount_due_cents }`

#### Scenario: Organization owner changed
- **WHEN** the current owner calls `POST /orgs/:orgId/transfer-ownership` successfully
- **THEN** the system SHALL insert an `audit_logs` row with `action='organization.owner_changed'`, `actor`=the requesting (outgoing) profile, `target_kind='organization'`, `target_id`=the org id, `details`=JSON with `{ from_profile_id, to_profile_id }`

#### Scenario: Catalog mutation by platform admin
- **WHEN** a platform admin creates or updates a row in `subscription_plans` or `subscription_addons`
- **THEN** the system SHALL insert an `audit_logs` row with `action ∈ {platform.plan_created, platform.plan_updated, platform.addon_created, platform.addon_updated}`, `actor`=the platform admin's profile, `target_kind ∈ {subscription_plan, subscription_addon}`, `target_id`=the row id, `details`=JSON with the changed fields
