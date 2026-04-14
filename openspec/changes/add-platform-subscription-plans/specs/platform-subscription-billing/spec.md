## ADDED Requirements

### Requirement: Platform-managed subscription plan catalog

The system SHALL maintain a catalog of subscription plans editable only by users marked as platform administrators (`users.is_platform_admin = true`). Each plan SHALL carry a unique `slug`, a display `name`, an `annual_price_cents` denominated in `currency` (ISO-4217), a Stripe `stripe_price_id`, an `entitlements` JSON object describing limits and feature flags, an `active` boolean, and a `sort_order` integer.

#### Scenario: Platform admin creates a plan
- **WHEN** a profile whose linked user has `is_platform_admin = true` calls `POST /platform/subscription-plans` with `slug`, `name`, `annual_price_cents`, `currency`, `stripe_price_id`, and `entitlements`
- **THEN** the system SHALL persist a new `subscription_plans` row, validate the `stripe_price_id` against Stripe (when `STRIPE_SECRET_KEY` is set) by calling `prices.retrieve`, return the created plan, and emit `platform.plan_created` to the audit log

#### Scenario: Non-admin cannot manage the catalog
- **WHEN** any profile whose linked user has `is_platform_admin = false` (or not set) calls `POST`/`PATCH`/`DELETE /platform/subscription-plans/...`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

#### Scenario: Public read of active plans
- **WHEN** any authenticated profile calls `GET /subscription-plans`
- **THEN** the system SHALL return all plans where `active = true`, ordered by `sort_order` then `annual_price_cents`, including the `entitlements` payload so the frontend can render a pricing page

#### Scenario: Plan with invalid Stripe price id is rejected
- **WHEN** a platform admin submits a `stripe_price_id` that Stripe rejects via `prices.retrieve`
- **THEN** the system SHALL return HTTP 422 `INVALID_STRIPE_PRICE_ID` and SHALL NOT persist the plan

### Requirement: Platform-managed subscription add-on catalog

The system SHALL maintain a catalog of add-on packs editable only by platform administrators. Each add-on row SHALL carry the same shape as a plan plus an `addon_kind` field constrained to `seats_extension`, `schools_extension`, or `feature_pack`.

#### Scenario: Platform admin creates an add-on
- **WHEN** a platform admin calls `POST /platform/subscription-addons` with `slug`, `name`, `addon_kind`, `annual_price_cents`, `currency`, `stripe_price_id`, and `entitlements`
- **THEN** the system SHALL persist a new `subscription_addons` row, validate the Stripe price id, return the created add-on, and emit `platform.addon_created`

#### Scenario: Listing add-ons publicly
- **WHEN** any authenticated profile calls `GET /subscription-addons`
- **THEN** the system SHALL return all add-ons where `active = true`, ordered by `sort_order`

### Requirement: One subscription per organization, 12-month term

Each organization SHALL have at most one row in `subscriptions`. A subscription's `ends_at` SHALL be exactly 12 calendar months after `starts_at`. Status transitions are driven by Stripe webhook events, not by API callers.

#### Scenario: Term length is fixed
- **WHEN** the system creates or renews a `subscriptions` row from a Stripe webhook
- **THEN** the system SHALL set `ends_at = starts_at + 12 months` (using calendar arithmetic — Mar 15 → next-year Mar 15) regardless of any field on the Stripe payload

#### Scenario: Uniqueness per organization
- **WHEN** the webhook handler attempts to create a second active row for an organization that already has one
- **THEN** the system SHALL update the existing row in place rather than insert a duplicate

### Requirement: Org owner record link drives billing access

Each `organizations` row SHALL carry a `created_by` record link to the `profiles` table, set on creation and immutable except via the dedicated transfer route. Only the profile referenced by `created_by` SHALL be able to manage that organization's subscription.

#### Scenario: Org creation captures the owner
- **WHEN** an authenticated profile calls `POST /organizations` (or `POST /orgs`)
- **THEN** the system SHALL set `created_by = <requesting profile's record id>` on the new organization

#### Scenario: Owner-only billing routes
- **WHEN** a profile that is NOT the value of `organizations.created_by` calls `POST /orgs/:orgId/subscription/checkout`, `POST /orgs/:orgId/subscription/cancel`, `POST /orgs/:orgId/subscription/addons/:addonSlug`, or `DELETE /orgs/:orgId/subscription/addons/:addonSlug`
- **THEN** the system SHALL return HTTP 403 `FORBIDDEN`

#### Scenario: Ownership transfer
- **WHEN** the current owner calls `POST /orgs/:orgId/transfer-ownership` with `{ to_profile_id }` AND `to_profile_id` is already a member of the org with role `owner`
- **THEN** the system SHALL update `organizations.created_by` to the new profile, emit `organization.owner_changed` to the audit log, and return the updated organization

#### Scenario: Cannot transfer to a non-member
- **WHEN** the current owner calls `POST /orgs/:orgId/transfer-ownership` with a profile id that is not a member of the org with role `owner`
- **THEN** the system SHALL return HTTP 422 `INVALID_TRANSFER_TARGET`

### Requirement: Stripe Checkout initiates a subscription

The system SHALL expose a route that creates a Stripe Checkout session for a chosen plan and (optionally) add-ons, returning the hosted Checkout URL.

#### Scenario: Owner starts checkout
- **WHEN** the org owner calls `POST /orgs/:orgId/subscription/checkout` with `{ plan_slug, addons?: [{ slug, quantity }] }`
- **THEN** the system SHALL create a Stripe Checkout session using `mode='subscription'`, the plan's `stripe_price_id` as a line item, each add-on's `stripe_price_id` (with the requested quantity) as additional line items, set `success_url` and `cancel_url` to the configured frontend URLs, attach `metadata = { org_id, plan_slug }`, and return `{ checkout_url, session_id }`

#### Scenario: Checkout for an org that already has an active subscription
- **WHEN** the owner calls `POST /orgs/:orgId/subscription/checkout` while the existing subscription has `status = 'active'` AND `cancel_at_period_end = false`
- **THEN** the system SHALL return HTTP 409 `SUBSCRIPTION_ALREADY_ACTIVE` and refer the caller to `PATCH /orgs/:orgId/subscription` for plan changes

#### Scenario: Checkout while plan is inactive
- **WHEN** the requested `plan_slug` references a plan with `active = false`
- **THEN** the system SHALL return HTTP 422 `PLAN_INACTIVE`

### Requirement: Stripe webhook drives subscription state

The system SHALL expose `POST /webhooks/stripe`, verify the `Stripe-Signature` header against `STRIPE_WEBHOOK_SECRET`, deduplicate by `event.id`, and update local subscription state in response to Stripe events.

#### Scenario: Signature verification fails
- **WHEN** a request to `/webhooks/stripe` arrives with a missing or invalid `Stripe-Signature`
- **THEN** the system SHALL return HTTP 400 `INVALID_SIGNATURE` and SHALL NOT touch any database row

#### Scenario: Idempotent re-delivery
- **WHEN** the same `event.id` is delivered twice
- **THEN** the system SHALL return HTTP 200 on the second delivery without applying any state change

#### Scenario: checkout.session.completed activates subscription
- **WHEN** Stripe delivers `checkout.session.completed` carrying `metadata.org_id` and a `subscription` field
- **THEN** the system SHALL upsert the `subscriptions` row for that org with `status='active'`, `starts_at = now()`, `ends_at = starts_at + 12 months`, `stripe_customer_id`, `stripe_subscription_id`, attach the resolved add-ons, emit `subscription.created` to audit log, and publish a `subscription.created` event

#### Scenario: customer.subscription.updated reflects renewal
- **WHEN** Stripe delivers `customer.subscription.updated` for a known `stripe_subscription_id` AND the new `current_period_start` is later than the local `starts_at`
- **THEN** the system SHALL set `starts_at` to the new value, `ends_at = starts_at + 12 months`, `status='active'`, audit `subscription.renewed`, and publish `subscription.renewed`

#### Scenario: invoice.payment_failed flips to past_due
- **WHEN** Stripe delivers `invoice.payment_failed` for a known `stripe_subscription_id`
- **THEN** the system SHALL set `status='past_due'`, audit `subscription.payment_failed`, publish `subscription.payment_failed` so a notification fires; writes against the org SHALL remain allowed during Stripe's retry window

#### Scenario: customer.subscription.deleted expires the subscription
- **WHEN** Stripe delivers `customer.subscription.deleted`
- **THEN** the system SHALL set `status='expired'`, audit `subscription.expired`, and publish `subscription.expired`

### Requirement: Lapsed orgs are read-only

The system SHALL block mutating requests against any org-scoped resource when the org's subscription is not in an active state, while continuing to serve `GET`/`HEAD`/`OPTIONS` requests so users can review and renew.

#### Scenario: Mutation against an org without a subscription
- **WHEN** an authenticated profile sends `POST`, `PATCH`, `PUT`, or `DELETE` against any route under `/orgs/:orgId/...` or `/schools/:schoolId/...` (where the school belongs to that org) AND the org has no `subscriptions` row OR the row has `status ∈ {pending, expired, cancelled}` *and* `ends_at < now()`
- **THEN** the system SHALL return HTTP 402 `SUBSCRIPTION_REQUIRED`

#### Scenario: Read access during lapse
- **WHEN** the same profile sends a `GET` request against the same routes during the lapse
- **THEN** the system SHALL serve the request normally

#### Scenario: past_due keeps writes open
- **WHEN** the org's subscription has `status='past_due'`
- **THEN** writes SHALL continue to succeed; the gate SHALL only trigger after the status transitions to `expired`

#### Scenario: Subscription routes are not gated
- **WHEN** the owner sends `POST /orgs/:orgId/subscription/checkout` against an expired subscription
- **THEN** the gate SHALL NOT trigger — the route serves normally so the owner can renew

#### Scenario: Gate kill-switch
- **WHEN** the env var `SUBSCRIPTION_GATE_ENABLED` is `false`
- **THEN** the gate SHALL allow all requests regardless of subscription state — used during the rollout window before the catalog and founding-customer comp subscriptions are seeded

### Requirement: Add-ons attached via subscription_addons_attached relation

The system SHALL model add-ons attached to a subscription as rows in a graph relation `subscription_addons_attached` going from `subscriptions` to `subscription_addons`, each carrying a `quantity` field.

#### Scenario: Attach an add-on
- **WHEN** the org owner calls `POST /orgs/:orgId/subscription/addons/:addonSlug` with `{ quantity }`
- **THEN** the system SHALL update the Stripe subscription to include the add-on's price (creating a Subscription Item with the requested quantity), upsert the local relation row on webhook receipt, and audit `subscription.renewed` with the add-on diff

#### Scenario: Detach an add-on
- **WHEN** the org owner calls `DELETE /orgs/:orgId/subscription/addons/:addonSlug`
- **THEN** the system SHALL remove the matching Stripe Subscription Item and remove the local relation row on webhook receipt

### Requirement: Cron sweeps expire stale subscriptions

The system SHALL run a cron task `mark_expired_subscriptions` that flips eligible subscriptions to `expired` once `ends_at < now()`.

#### Scenario: Daily expiry sweep
- **WHEN** the cron task fires (default schedule `0 4 * * *`)
- **THEN** the system SHALL set `status='expired'` for every `subscriptions` row where `ends_at < now()` AND `status ∈ {active, cancelled, past_due}`, audit `subscription.expired` for each, and publish `subscription.expired`

#### Scenario: Pending subscriptions are not auto-expired
- **WHEN** the cron task encounters a row with `status='pending'` and `ends_at < now()`
- **THEN** the system SHALL leave the row as `pending` — those rows reflect abandoned Checkout sessions, handled separately

### Requirement: Renewal-reminder cron warns owners ahead of expiry

The system SHALL run a cron task `subscription_renewal_reminders` that publishes `subscription.renewal_due` events for org owners 30 and 7 days before `ends_at`.

#### Scenario: T-30 reminder
- **WHEN** the cron fires AND a subscription has `status='active'`, `cancel_at_period_end=false`, AND `ends_at` falls between 29 and 30 days from now
- **THEN** the system SHALL publish `subscription.renewal_due` with `{ days_remaining: 30 }` for that subscription's org

#### Scenario: T-7 reminder
- **WHEN** the cron fires AND a subscription has `status='active'`, `cancel_at_period_end=false`, AND `ends_at` falls between 6 and 7 days from now
- **THEN** the system SHALL publish `subscription.renewal_due` with `{ days_remaining: 7 }` for that subscription's org

#### Scenario: Cancelled subscriptions skip reminders
- **WHEN** a subscription has `cancel_at_period_end=true` OR `status ∈ {cancelled, expired}`
- **THEN** no renewal reminder SHALL be published — those orgs receive an expiry-warning email instead

### Requirement: Owner can cancel at period end

The system SHALL allow the org owner to cancel the subscription, taking effect at `ends_at` rather than immediately, so the org keeps service for the period it has paid for.

#### Scenario: Cancel
- **WHEN** the org owner calls `POST /orgs/:orgId/subscription/cancel`
- **THEN** the system SHALL call Stripe's `subscriptions.update(stripe_subscription_id, { cancel_at_period_end: true })`, set the local `cancel_at_period_end=true` and `status='cancelled'` (writes still allowed), audit `subscription.cancelled`, and return the updated subscription

#### Scenario: Resume
- **WHEN** the org owner calls `POST /orgs/:orgId/subscription/resume` BEFORE `ends_at` while `cancel_at_period_end=true`
- **THEN** the system SHALL call Stripe to clear `cancel_at_period_end`, set local `cancel_at_period_end=false` and `status='active'`, and return the updated subscription

### Requirement: Reading own subscription

The system SHALL expose `GET /orgs/:orgId/subscription` returning the org's current subscription, the chosen plan, and the attached add-ons.

#### Scenario: Read by org owner
- **WHEN** the org owner calls `GET /orgs/:orgId/subscription`
- **THEN** the system SHALL return `{ subscription, plan, addons: [{ slug, name, quantity }], entitlements_effective }` where `entitlements_effective` is the plan's entitlements merged with all attached add-ons' entitlements

#### Scenario: Read-through to Stripe when stale
- **WHEN** the local row's `last_event_at` is older than 1 hour
- **THEN** the system SHALL call Stripe's `subscriptions.retrieve` to refresh `status`, `current_period_start`, `current_period_end`, and `cancel_at_period_end` before returning

#### Scenario: Read by non-owner member
- **WHEN** any other member of the org calls `GET /orgs/:orgId/subscription`
- **THEN** the system SHALL return a redacted view: `{ status, plan_slug, ends_at }` only — no Stripe identifiers, no entitlements payload
