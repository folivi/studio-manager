## Why

The MVP today has no concept of paid platform access — any organization that signs up can use every feature indefinitely for free. To turn the platform into a sustainable product we need a billing layer where the platform team publishes a catalog of subscription plans (with optional add-ons), each organization picks one, payment is collected via Stripe, and access lapses when the 12-month subscription expires unrenewed. We also need a clear notion of *who* in an organization is allowed to manage that subscription — the user who originally created the organization.

## What Changes

- **Platform-managed catalog**: a new `subscription_plans` table (base tiers — `solo` / `studio` / `network` etc., set by the platform team) and a `subscription_addons` table (optional packs an org can attach: extra schools, extra students, SMS bundle, etc.). Plans and add-ons each carry an `annual_price_cents` and a JSON `entitlements` field describing limits and feature flags.
- **Per-org subscription state**: a new `subscriptions` table linking an organization to one plan, with `starts_at`, `ends_at = starts_at + 12 months`, `status ∈ {pending, active, past_due, cancelled, expired}`, and Stripe identifiers (`stripe_customer_id`, `stripe_subscription_id`).
- **Add-on attachments**: a new `subscription_addons_attached` relation joining a subscription to one or more add-ons, each carrying a `quantity`.
- **Org owner record**: organizations gain a `created_by record<profiles>` field (set on creation, immutable, backfilled for existing orgs from the earliest `member_of_org` edge with role=`owner`). This profile is the **only** profile allowed to manage that org's subscription. Org owners can transfer ownership via a dedicated route (audited).
- **Stripe Checkout integration**: org owners initiate purchase via `POST /orgs/:orgId/subscription/checkout` which returns a Stripe Checkout session URL. A `POST /webhooks/stripe` endpoint receives `checkout.session.completed`, `customer.subscription.updated`, `invoice.payment_failed`, and `customer.subscription.deleted` events to drive subscription state. Webhook signatures are verified.
- **Platform admin role**: a new `users.is_platform_admin` boolean flag (set out-of-band by DB migration / ops) gates the catalog-management routes (`/platform/subscription-plans`, `/platform/subscription-addons`). The catalog is read-only to org owners through `GET /subscription-plans`.
- **Subscription-required gate**: a new `requireActiveSubscription` middleware applied to every mutating route inside an org's resource tree (schools, students, sessions, payments, etc.). Returns **402 PAYMENT_REQUIRED** with `code: SUBSCRIPTION_REQUIRED` for orgs in `pending`/`expired`/`cancelled` state. GETs are not gated, so a lapsed org can still review its data and renew.
- **Cron**: a daily task `mark_expired_subscriptions` flips active subs whose `ends_at < now()` to `expired`.
- **Notifications**: subscription confirmation, T-30 / T-7 renewal reminders, payment-failure alert, expiry alert.
- **Audit log**: new actions `subscription.created`, `subscription.renewed`, `subscription.cancelled`, `subscription.expired`, `subscription.payment_failed`, `organization.owner_changed`, `platform.plan_created`, `platform.plan_updated`, `platform.addon_created`, `platform.addon_updated`.

## Capabilities

### New Capabilities
- `platform-subscription-billing`: catalog of subscription plans and add-ons, per-org subscription state machine, Stripe Checkout + webhook integration, 402 gate for lapsed orgs, renewal/expiry notifications, platform-admin catalog management, daily expiry cron.

### Modified Capabilities
- `organization-management`: organizations gain an immutable `created_by` profile record link (the org owner). Owner-only routes are introduced for billing actions and ownership transfer. Org-creation flow now sets `created_by` from the requesting profile.
- `audit-logging`: adds subscription/billing/ownership/catalog audit actions to the catalog of recorded events.
- `notifications`: adds subscription-lifecycle email templates (purchase confirmation, renewal reminder, payment failure, expiry warning).

## Impact

- **New feature dirs (elykit-generated, snake_case tables)**: `subscription-plans`, `subscription-addons`, `subscriptions`. New relation: `subscription-addons-attached` (subscriptions → subscription_addons, with `quantity` field). New cron task: `mark-expired-subscriptions`. Stripe webhook is *not* an elykit feature — it is a thin webhook controller mounted directly under `/webhooks/stripe` (no authentication, signature-verified).
- **Modified existing tables**: `users` adds `is_platform_admin: bool`. `organizations` adds `created_by: record<profiles>` (NOT NULL after backfill migration).
- **New env vars**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_PREFIX` (or per-plan stripe_price_id stored in plan rows). README and `.env.example` updated.
- **New dep**: `stripe` (Node SDK) added to `studio-manager-api/package.json`.
- **New shared module**: `shared/subscription.ts` exposes `loadActiveSubscription(orgId)` + `requireActiveSubscription` Elysia plugin. Used by every controller that mutates org-scoped data.
- **ReBAC catalog (`shared/rebac.ts`)** gains `organization.canManageBilling` (owner only) and `platform.canManageCatalog` (`is_platform_admin` flag).
- **Data migration**: `scripts/migrations/00X_backfill_org_owner.surql` populates `organizations.created_by` from the earliest org-owner edge so existing orgs aren't orphaned.
- **Webhook ingress**: a single `POST /webhooks/stripe` route with raw-body access for signature verification — sits outside the Firebase auth chain.
- **Frontend (out of scope of this change)**: the frontend will need a billing settings page; that ships with the frontend scaffold change.
- **Out of scope**: invoicing for tax/legal compliance beyond what Stripe issues, proration on mid-term plan upgrades (treated as new subscription replacing the old), per-school / per-student split billing (the org pays for its whole footprint), promo codes (Stripe's coupon support is hooked but no UI exposed), trial period.
