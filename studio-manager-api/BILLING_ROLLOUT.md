# Billing rollout runbook

This document is the ops checklist for shipping the
`add-platform-subscription-plans` change to a real environment. Read it
end-to-end before you start. Steps 1–3 are safe at any time; step 4 is
the point of no return for *new* orgs (they'll need to run Checkout);
step 5 affects every org.

## 0. Before you begin

- Stripe account set up in test mode (and later live mode). At minimum:
  - One Subscription Product per plan you plan to launch.
  - One Price object per plan — monthly *OR* annual, consistent across
    plans. The service bills annually — use `interval=year`.
  - One Webhook endpoint pointing at `https://<your-domain>/webhooks/stripe`
    with the event types:
    `checkout.session.completed`, `customer.subscription.updated`,
    `invoice.payment_failed`, `customer.subscription.deleted`.
  - The `whsec_…` signing secret from that webhook.
- SMTP credentials wired to a sandbox (Mailtrap) or real provider
  (Postmark, SES). The consumer must be running or renewal reminders
  and payment-failure alerts will queue in `notifications` without
  delivering.
- A Firebase UID in hand — the human you'll elevate to platform admin.

## 1. Deploy with the gate OFF

Deploy the new code with:

```env
SUBSCRIPTION_GATE_ENABLED=false
STRIPE_SECRET_KEY=sk_test_…
STRIPE_WEBHOOK_SECRET=whsec_…
STRIPE_CHECKOUT_SUCCESS_URL=https://app.your-domain/billing/success
STRIPE_CHECKOUT_CANCEL_URL=https://app.your-domain/billing/cancel
STRIPE_CUSTOMER_PORTAL_RETURN_URL=https://app.your-domain/billing
```

Keep `SUBSCRIPTION_GATE_ENABLED=false` until step 5. While it's off,
every mutating route passes regardless of subscription state — exactly
the behaviour every existing org had before this change.

## 2. Run migrations

```bash
bun migrate
```

Migrations 001–005 run:

- `001_add_user_platform_admin.surql` — adds the `is_platform_admin` flag.
- `002_add_org_created_by.surql` — adds the `created_by` record link on
  organizations (option-typed so the backfill has somewhere to land).
- `003_backfill_org_created_by.surql` — populates `created_by` from the
  earliest `member_of_org` owner edge for each existing org. Orgs with
  zero owner edges are silently skipped — find them with:
  ```sql
  SELECT id FROM organizations WHERE created_by IS NONE;
  ```
  Fix by hand (assign an owner, re-run the migration).
- `004_seed_founding_admin.surql` — no-op marker. Real elevation happens
  in step 3.
- `005_seed_founding_plan_and_subscriptions.surql` — creates the
  `founding` comp plan and gives every existing org a 10-year active
  subscription pointing at it. This is what lets you flip the gate on
  later without locking anyone out.

## 3. Elevate the founding admin

```bash
FOUNDING_ADMIN_UID=<firebase-uid> bun scripts/seed-founding-admin.ts
```

This flips `users.is_platform_admin = true` for the user whose
`uid` matches `FOUNDING_ADMIN_UID`. Idempotent — re-running on an
already-elevated admin just touches the same row.

If the founding admin hasn't signed up yet, the script exits with
code 2. Have them create a Firebase account first.

## 4. Seed the real plan catalog

Authenticate as the platform admin, then create plans and add-ons via
the REST API (or from a platform admin UI once one ships).

```http
POST /platform/subscription-plans
{
  "slug": "studio",
  "name": "Studio",
  "description": "Up to 2 schools and 500 students",
  "annual_price_cents": 99900,
  "currency": "EUR",
  "stripe_price_id": "price_1PqXYZ…",
  "entitlements": {
    "max_schools": 2,
    "max_students": 500,
    "max_staff": 10,
    "features": ["waitlist"]
  },
  "sort_order": 10,
  "active": true
}
```

The service validates each `stripe_price_id` against Stripe via
`prices.retrieve` — a typo surfaces as `422 INVALID_STRIPE_PRICE_ID`
before the row is inserted.

Repeat for each plan and add-on. If you want to snapshot the catalog
for replay across environments:

```bash
bun scripts/dump-plans.ts > catalog.json
```

(That script is referenced here but stubbed — land it if you need cross-env
seeding.)

## 5. Flip the gate ON

Edit the environment:

```env
SUBSCRIPTION_GATE_ENABLED=true
```

Redeploy. All existing orgs keep working (their founding comp
subscription is active for another 10 years). New orgs that sign up
after this moment must go through Checkout before they can create a
school / session / payment / etc.

From this point forward:

- `POST /orgs/:id/subscription/checkout` returns a Stripe Checkout URL.
- Webhook events update `subscriptions.status` locally.
- The daily `mark_expired_subscriptions` cron (04:00 UTC) sweeps
  subscriptions past their `ends_at`.
- The daily `subscription_renewal_reminders` cron (09:00 UTC) emits
  `subscription.renewal_due` events at T-30 and T-7.

## Rollback

If anything goes wrong after step 5, flip the env var back:

```env
SUBSCRIPTION_GATE_ENABLED=false
```

and redeploy. Every mutating route stops 402-ing immediately. The
catalog rows and any Stripe subscriptions created in Step 4+ remain; the
gate just stops enforcing.

## Monitoring

- `notifications` rows with `status='failed'` and
  `kind='subscription_payment_failed'` = orgs whose card decline couldn't
  be delivered to the owner. Reach out manually.
- `notifications` rows with `status='failed'` and
  `kind='subscription_expired'` = orgs who got expired AND their owner
  is unreachable. High-touch follow-up.
- `audit_logs` rows with `action='subscription.payment_failed'` or
  `action='subscription.expired'` populate the dashboard of at-risk and
  lost accounts.
- `subscriptions.last_event_at` older than 1 hour on any active row is
  fine (quiet period); older than 7 days suggests webhook drift —
  cross-check against Stripe and consider a reconciliation pass.

## Out of scope (for v1)

- Proration for mid-term plan upgrades (Stripe handles it at their
  end; we snapshot the new state on `customer.subscription.updated`).
- Promo code UI (Stripe coupons work transparently through Checkout
  if the user enters one).
- Tax-compliant invoicing beyond Stripe's hosted invoice PDF.
- Trial periods / freemium.
- Per-school or per-student split billing.
