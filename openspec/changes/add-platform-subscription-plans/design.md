## Context

The `bootstrap-dance-school-mvp` change delivered a fully working dance-school operations platform but it has no monetization layer — anyone who creates an organization gets unbounded free access. The platform team needs to publish a catalog of subscription tiers, route org owners through Stripe Checkout, and gate write access for orgs that haven't paid (or whose subscription has lapsed). This change layers all of that onto the existing ReBAC + Firebase auth + audit-log + notifications stack without altering any existing module's request shape.

The dance-school product also has its own `pricing_plans` feature today — that's *per-school class pricing* (drop-in, monthly membership, class pack) sold by schools to their students. The naming used in this change (`subscription_plans`, `subscription_addons`, `subscriptions`) is deliberately distinct so the two never collide.

The user clarified four scoping decisions ahead of this design:
1. Plans are **flat tier + add-ons** (a base plan plus zero or more add-on packs).
2. **Stripe Checkout is in scope** for this change — webhook-driven activation, no manual record-keeping flow.
3. The "main admin" of an org — the only profile allowed to manage the subscription — is **the profile that created the organization**, stored as a record link.
4. Lapsed orgs are **read-only** — `GET` keeps working so the user can renew, mutations return **402 PAYMENT_REQUIRED**.

## Goals / Non-Goals

**Goals**

- Platform team can CRUD plans and add-ons via authenticated routes; the catalog is publicly readable so the frontend can render a pricing page.
- Each organization has at most one active `subscriptions` row; that row carries the Stripe IDs and the 12-month window.
- Org owners (and only org owners) can start a Checkout, view their subscription, attach/detach add-ons, transfer ownership, and cancel.
- Write access to org-scoped resources (schools, students, sessions, payments, etc.) is automatically blocked when the org's subscription is not `active`.
- Subscription state is driven by Stripe webhooks; the local DB is the source of truth *for entitlements*, Stripe is the source of truth *for billing/invoices*.
- Lifecycle notifications fire on purchase, T-30 / T-7 renewal, payment failure, and expiry.
- Catalog and lifecycle changes land in the audit log.

**Non-Goals**

- Self-serve plan creation by org owners (catalog is platform-only).
- Mid-term upgrades with proration accounting on our side. We let Stripe handle proration, then snapshot the new state on `customer.subscription.updated`.
- Per-school or per-student split billing — the org pays for its whole footprint.
- Promo-code UI exposure — Stripe Coupon objects work transparently through Checkout if the user enters one, but we don't expose a code-management UI.
- Trial periods / freemium — explicitly out for v1.
- Tax-compliant invoicing beyond Stripe's hosted invoice PDF.
- Frontend billing page — ships with the frontend scaffold change.

## Decisions

### Decision 1 — Plan shape: catalog rows + JSON entitlements

`subscription_plans` is a flat catalog. Each row carries:
```
slug                string  unique           e.g. 'solo' | 'studio' | 'network'
name                string                  display label
description         option<string>
annual_price_cents  number
currency            string                  ISO-4217 (single-currency MVP: 'EUR')
stripe_price_id     string                  set by platform admin per plan
entitlements        object                  { max_schools, max_students, max_staff, features: ['waitlist','sms',…] }
sort_order          number
active              bool
```

`subscription_addons` mirrors that shape with one extra column: `addon_kind` ∈ `{seats_extension, schools_extension, feature_pack}`. The `entitlements` patch on an add-on is *added* to the plan's entitlements when computing the org's effective allowance.

**Why JSON entitlements (vs. dedicated columns):** entitlement fields will churn as we add features (SMS, advanced reports, multi-language, …). Stuffing them in `entitlements` keeps schema migrations cheap. We trade SQL queryability for forward flexibility — fine because we never *query* by entitlement, only *read* it for the active org. The runtime exposes a typed reader (`getEntitlements(orgId): Promise<Entitlements>`).

**Alternatives considered:** per-feature boolean columns (rigid), separate `plan_features` join table (overkill for a small enum-like set).

### Decision 2 — Org owner = `organizations.created_by` record link

Store a `record<profiles>` field on `organizations`, set on creation, immutable except via the dedicated transfer route. This is the user's explicit ask: "the person who created the organization." Two consequences:

- **Backfill migration**: existing orgs need a value before the column becomes `NOT NULL`. The migration looks at `member_of_org` edges with `role='owner'` ordered by `created_at ASC` and picks the earliest one. Orgs with zero owner edges (shouldn't exist, but defensively) are flagged in the migration log and skipped — we'll fix them by hand.
- **Transfer**: a `POST /orgs/:orgId/transfer-ownership` route lets the current owner hand off to another profile that is already a member of the org with role=owner. Transfer is audited (`organization.owner_changed`).

The ReBAC catalog gains `organization.canManageBilling = (org.created_by === profileId)`. That's a strict equality check, *not* a graph traversal — billing access is the one place where org-membership-with-role-owner is **not** sufficient. (A co-owner can be promoted via `transfer-ownership` if they need billing.)

**Alternatives considered:** "any owner-role profile can do billing" — rejected because the user explicitly named the *creator*; co-owners are useful for ops, but billing belongs to one accountable party.

### Decision 3 — Platform admin = `users.is_platform_admin` flag

A boolean on the auth-shadow `users` row. Default `false`. Set out-of-band: a numbered SurrealDB migration creates the founding admin; subsequent ops can flip the flag via SQL. There is no API to elevate users — by design, it stays out of band so the platform-admin role can't be hijacked through a normal ReBAC mistake.

The ReBAC catalog gains `platform.canManageCatalog = (resolveUser(profileId).is_platform_admin === true)`. The plan-catalog and addon-catalog controllers all gate on this single permission. We resolve the user from the profile via the existing `profiles.user` record link.

**Alternatives considered:**
- *Dedicated "platform" org* — coupling admin status to membership in a special org reuses ReBAC primitives but scatters the meaning of "owner" across org-types. Rejected for clarity.
- *JWT custom claim from Firebase* — would require setting custom claims via Firebase Admin and refreshing tokens; works but adds a moving part for a feature that almost never changes value.

### Decision 4 — `subscriptions` table is the entitlement source of truth

```
organization        record<organizations>  unique, NOT NULL
plan                record<subscription_plans>
status              string  ∈ {pending, active, past_due, cancelled, expired}
starts_at           datetime
ends_at             datetime         starts_at + 12 months
cancel_at_period_end bool            mirrors Stripe field; if true, status flips to cancelled at ends_at
stripe_customer_id  string
stripe_subscription_id string
last_event_at       datetime         last webhook ingest timestamp
last_event_id       string           Stripe event id, used for idempotency
```

Add-ons are joined via the `subscription_addons_attached` relation: `subscriptions → subscription_addons` with a `quantity: number` field on the edge.

**Status semantics:**
- `pending` — Checkout session created, webhook not yet received. No write access.
- `active` — webhook delivered `customer.subscription.created` or `.updated` with a paid status. Full write access.
- `past_due` — payment retry in flight (Stripe is retrying). **Write access stays open** for the 23-day Stripe smart-retry window — we don't punish for a card hiccup.
- `cancelled` — `cancel_at_period_end=true` and we're between cancellation and `ends_at`. Full write access continues until `ends_at`.
- `expired` — `ends_at < now()` *or* Stripe sent `customer.subscription.deleted`. Read-only.

The cron task only sets `expired` when `ends_at < now()` AND `status ∈ {active, cancelled, past_due}` — never overrides `pending`.

### Decision 5 — Stripe webhook is a thin, raw-body, signature-verified endpoint

Mounted as `POST /webhooks/stripe` directly in `app.ts` (not an elykit feature). It:

1. Reads the raw request body (Elysia exposes it via `request.text()` in a custom `parser`).
2. Verifies `Stripe-Signature` against `STRIPE_WEBHOOK_SECRET` using the `stripe.webhooks.constructEvent` helper.
3. **Idempotency**: if `event.id` matches the row's `last_event_id` *or* an entry in a small `webhook_events_seen` set, return 200 without further work.
4. Switches on event type:
   - `checkout.session.completed` → look up the Checkout session metadata for our `org_id`, create/upgrade `subscriptions`, set status from the Stripe subscription, fire purchase notification, audit `subscription.created`.
   - `customer.subscription.updated` → patch local row (status, period dates, cancel_at_period_end), audit `subscription.renewed` if `starts_at` advances.
   - `invoice.payment_failed` → set status `past_due`, fire payment-failure notification, audit `subscription.payment_failed`.
   - `customer.subscription.deleted` → set status `expired`, audit `subscription.expired`.
5. Always returns 200 unless signature verification fails (return 400).

Failures during DB write are **not** propagated to Stripe (we return 200 and log) because Stripe's retry would create duplicate effects given we've already acked. Instead, a daily reconciliation job (out of scope of v1, noted in Risks) compares our state against Stripe's.

### Decision 6 — `requireActiveSubscription` middleware lives in `shared/subscription.ts`

Mirror of `requirePermission` from `shared/rebac.ts`. Signature:

```ts
requireActiveSubscription(orgIdResolver: (ctx) => Promise<string>)
```

Each org-scoped controller composes this *after* `requirePermission`:

```ts
.use(requireFirebaseAuth)
.use(requireVerifiedEmail)
.use(requirePermission(/* ReBAC check */))
.use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params.schoolId)))
```

The middleware:
1. Skips on `GET`/`HEAD`/`OPTIONS` requests (read-only is always allowed).
2. Loads the org's subscription (single SurrealDB query, cached for the request via `AsyncLocalStorage`).
3. If `status ∈ {active, past_due, cancelled}`, allow.
4. Else respond `402 PAYMENT_REQUIRED` with `{ code: 'SUBSCRIPTION_REQUIRED', plan_required: true }`.

Org-creation routes (the `POST /organizations` flow) and subscription-management routes themselves are **not** behind this gate — otherwise an org could never start a subscription.

### Decision 7 — Notifications via existing pipeline

Reuse the React Email + nodemailer pipeline added in Phase 9 of the bootstrap change. Four new event types feed the consumer:

- `subscription.created`
- `subscription.renewal_due` (T-30 and T-7, dispatched by a new cron `subscription_renewal_reminders`)
- `subscription.payment_failed`
- `subscription.expired`

Each maps to a single React Email template (`subscription-notification.tsx`) parameterized by event type — same shape as the existing `notification-email.tsx`. Recipient is the org owner's profile email.

### Decision 8 — Audit log additions

The bootstrap change established an append-only `audit_logs` table. This change adds the following actions to the recognized vocabulary (no schema change — `action` is a string column):

- `subscription.created`, `subscription.renewed`, `subscription.cancelled`, `subscription.expired`, `subscription.payment_failed`
- `organization.owner_changed`
- `platform.plan_created`, `platform.plan_updated`, `platform.addon_created`, `platform.addon_updated`

Each carries `actor=profile_id` (or `actor='system'` for cron/webhook-driven flips), `target_kind='subscription' | 'organization' | 'subscription_plan' | 'subscription_addon'`, `target_id`, and a `details` JSON payload.

### Decision 9 — Stripe Price IDs live on plan rows, not in env

Each `subscription_plans` row stores its `stripe_price_id`. Same for `subscription_addons`. Rationale: plans are added/edited at runtime by the platform admin, and rebuilding/redeploying just to add a new plan is silly. The platform admin pastes the Stripe Price ID when creating the plan via the admin UI (or the platform CLI script we add).

We accept the risk that a plan can be created with a wrong / typo'd Price ID — the first checkout will surface it as a Stripe error and the admin can fix it. Validation pings Stripe at write-time when `STRIPE_SECRET_KEY` is set (a `prices.retrieve` call) to catch typos early.

### Decision 10 — `subscription_addons_attached` as elykit relation, not embedded array

We use a relation row per addon (with `quantity` field) instead of an array column on `subscriptions`. Reasons:
- Add-ons may need their own audit timestamps (when attached / detached).
- Elykit's `add-relation` already gives us a service + repository for free.
- Querying "which subs have add-on X" is trivial via graph traversal.

The trade-off (an extra join when reading a subscription) is fine — subscription reads are infrequent.

## Risks / Trade-offs

- **[Webhook drift]** — If Stripe changes a subscription server-side and our webhook ingest fails (DB outage, Iggy hiccup), our DB falls behind reality. → Mitigation: `last_event_at` and `last_event_id` are persisted; a follow-up `reconcile_subscriptions` cron (not in this change, tracked as an Open Question) will diff against Stripe's API once per day. For now, the `GET /orgs/:orgId/subscription` endpoint reads through to Stripe if our row is older than 1 hour.
- **[402 lockout for legitimate ops]** — A genuine card decline could lock a working school out of operations. → Mitigation: `past_due` keeps writes open during Stripe's 23-day retry window. Only after Stripe gives up (`customer.subscription.deleted`) do we expire.
- **[Backfill loses owner]** — Existing orgs without an owner-role member edge would be skipped by the migration and end up with `created_by=NULL`. → Mitigation: schema makes the column `option<record<profiles>>` for one release cycle; a follow-up release tightens to NOT NULL after a manual cleanup pass. Surfaces as an operational checklist item.
- **[Webhook replay attacks]** — Stripe signs payloads but signature reuse within the 5-minute window is theoretically possible. → Mitigation: `webhook_events_seen` set keyed on `event.id` makes any retry idempotent regardless of who sent it.
- **[Catalog drift across environments]** — Platform admin creates plan in prod; staging has no row. → Mitigation: we expose a `bun run scripts/dump-plans.ts` script that emits the catalog as JSON; staging/dev seed scripts can replay it.
- **[Org owner becomes unreachable]** — If the owner profile is deleted or their email bounces, billing notifications go nowhere and the org gradually expires. → Mitigation: the renewal-reminder consumer marks the notification as `failed` if the recipient mailbox is invalid; platform admins can list `notifications` with `status=failed` to find at-risk orgs and reach out manually. Out of scope: automated escalation to a co-owner.
- **[Stripe vendor lock]** — All payment paths funnel through Stripe. Switching to another PSP would require rewriting the Checkout / webhook layer. → Accepted — Stripe's Checkout-hosted UX is the lowest-friction option for an early-stage product. The internal `subscriptions` table is PSP-agnostic so the data layer survives a migration.

## Migration Plan

1. **Schema migrations**
   - `00X_add_user_platform_admin.surql` — `DEFINE FIELD is_platform_admin ON users TYPE bool DEFAULT false;`
   - `00X_add_org_created_by.surql` — `DEFINE FIELD created_by ON organizations TYPE option<record<profiles>>;` (option-typed for one release cycle).
   - `00X_backfill_org_created_by.surql` — populates from earliest `member_of_org` owner edge; logs orgs left null.
   - Feature schemas via elykit: `subscription_plans`, `subscription_addons`, `subscriptions`, plus the `subscription_addons_attached` relation.
2. **Code rollout** (in this order, single deploy)
   - Land schemas + features + Stripe SDK + env-var docs.
   - Land webhook endpoint + `requireActiveSubscription` middleware **with a kill-switch env var** `SUBSCRIPTION_GATE_ENABLED=false`. Default: false on first deploy.
   - Once platform admins have created the catalog and seeded subscriptions for existing orgs (either via "founding-customer" comp plan or by routing them through Stripe), flip `SUBSCRIPTION_GATE_ENABLED=true`.
3. **Founding-customer comp plan**: a one-off SurrealDB migration inserts an `active` subscription for every existing org pointing at a special `founding` plan with a far-future `ends_at`, so flipping the gate doesn't lock anyone out.
4. **Rollback**: set `SUBSCRIPTION_GATE_ENABLED=false`. The rest of the new code paths are read-only / additive and don't touch any existing route.

## Open Questions

- Should the `subscription_renewal_reminders` cron also reach a *secondary* contact (e.g. all `member_of_org` profiles with role=owner) to mitigate the unreachable-owner risk? Leaning yes for the T-7 reminder.
- Do we want a public webhook for *outbound* subscription state to the frontend (Server-Sent Events on `/orgs/:orgId/subscription/stream`) so the post-Checkout return page reflects state without polling? Probably yes, but defer.
- Stripe has both `customer.subscription.updated` and `invoice.paid` — should we double-process or pick one as the "source"? Going with `customer.subscription.updated` for state and `invoice.paid` only for receipt notification.
- Reconciliation cron: nightly diff against Stripe — needed before going past beta but not for this change.
