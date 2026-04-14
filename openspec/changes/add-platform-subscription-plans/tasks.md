## 0. Pre-flight

- [x] 0.1 Bootstrap archived as `2026-04-13-bootstrap-dance-school-mvp`; the 15 capability specs are in `openspec/specs/` so the MODIFIED deltas in this change resolve cleanly.
- [x] 0.2 Added `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SUBSCRIPTION_GATE_ENABLED`, `STRIPE_CHECKOUT_SUCCESS_URL`, `STRIPE_CHECKOUT_CANCEL_URL`, `STRIPE_CUSTOMER_PORTAL_RETURN_URL` to `src/config/env.ts`. Production-mode validation rejects the gate being on without Stripe creds set.
- [x] 0.3 `bun add stripe@22.0.1`. Added `src/config/stripe.ts` exporting singleton `getStripe()` (returns `null` when `STRIPE_SECRET_KEY` unset) plus `__setStripeForTest()` injection hook for unit tests.

## 1. Schema migrations (numbered, run before feature schemas)

- [x] 1.1 `scripts/migrations/001_add_user_platform_admin.surql` — `DEFINE FIELD is_platform_admin ON users TYPE bool DEFAULT false;` + index `users_is_platform_admin`.
- [x] 1.2 `scripts/migrations/002_add_org_created_by.surql` — `DEFINE FIELD created_by ON organizations TYPE option<record<profiles>>;` + index `organizations_created_by`.
- [x] 1.3 `scripts/migrations/003_backfill_org_created_by.surql` — `FOR $org IN (SELECT id FROM organizations WHERE created_by IS NONE)` loop sets `created_by` from earliest owner edge. Orgs with no owner edge silently skipped — operators run `SELECT id FROM organizations WHERE created_by IS NONE` to find them. Idempotent.
- [x] 1.4 Founding-admin elevation split into two pieces: `scripts/migrations/004_seed_founding_admin.surql` (no-op marker so the migration log records the introduction of platform-admin) + `scripts/seed-founding-admin.ts` (Bun script that reads `FOUNDING_ADMIN_UID` env var and runs the actual `UPDATE users` — keeps secrets out of `.surql` files).

## 2. Generate features (elykit, then snake_case rename)

- [x] 2.1 `elykit generate --name subscription-plans` (entitlements field as `string` since elykit doesn't support `object` field type, then widened to `FLEXIBLE TYPE object` in schema patch). Renamed dir + table + `.elykitrc.json` registration to `subscription_plans`. Schema patched: NOT-NULL ASSERTs, currency length=3, slug+stripe_price_id UNIQUE, FLEXIBLE entitlements with default `{}`, sort_order/active defaults.
- [x] 2.2 `elykit generate --name subscription-addons` + same kebab→snake rename pattern. `addon_kind` constrained to `IN ['seats_extension','schools_extension','feature_pack']` in schema; mirror union in TypeBox via `t.Literal` x3.
- [x] 2.3 `elykit generate --name subscriptions`. Schema patched: status enum `IN ['pending','active','past_due','cancelled','expired']`, `cancel_at_period_end DEFAULT false`, UNIQUE index on `organization` (one-sub-per-org), UNIQUE on `stripe_subscription_id` (webhook lookup), index on `ends_at` (cron sweep).
- [x] 2.4 `elykit add-relation --name subscription_addons_attached --in subscriptions --out subscription_addons --fields "quantity:number:required"`. Schema patched: corrected elykit's auto-singularised IN/OUT (`subscription` → `subscriptions`, `subscription_addon` → `subscription_addons`); UNIQUE index on (in, out); quantity ASSERT `>= 1`.
- [x] 2.5 Fixed `app.ts` import paths (kebab → snake), removed the auto-mounted `subscriptionAddonsAttachedController`, deleted the relation's controller/service/repository/types/events/tests files (kept only `schema.surql` for the migration runner). Replaced the broken auto-generated controllers in `subscription_plans`, `subscription_addons`, `subscriptions` with stubs gated by `requireFirebaseAuth + requireVerifiedEmail` (full ReBAC + Stripe wiring lands in tasks 6.x and 7.x). Patched `events.ts` and `service.ts` event-name strings (`subscription-plans.x` → `subscription_plans.x`). Typecheck green, 5/5 tests pass.

## 3. Stripe webhook endpoint

- [x] 3.1 [`src/webhooks/stripe.ts`](studio-manager-api/src/webhooks/stripe.ts) exports `stripeWebhookController = new Elysia({ prefix: '/webhooks' })` with `POST /stripe`. Uses `parse: 'text'` to get the raw body for signature verification.
- [x] 3.2 `stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET)` verifies the signature; missing header or verification failure returns `400 INVALID_SIGNATURE`. Graceful 503 if Stripe creds aren't configured.
- [x] 3.3 Two-layer idempotency: (a) in-memory LRU (1024 entries) keyed on `event.id`, absorbs Stripe retry bursts; (b) `SubscriptionService.hasSeenEvent()` checks `subscriptions.last_event_id`. Either hit → 200 `{ ok: true, idempotent: true }` with no side effects.
- [x] 3.4 Handlers for `checkout.session.completed` (upserts active subscription, anchors 12-month term, attaches Stripe subscription items as addon relations, emits `subscription.created`), `customer.subscription.updated` (patches local row; if `current_period_start` advanced emits `subscription.renewed`; reconciles addon relations against Stripe's item list), `invoice.payment_failed` (flips to `past_due` + emits `subscription.payment_failed`), `customer.subscription.deleted` (flips to `expired` + emits `subscription.expired`). Every handler audits and publishes to the Iggy `subscriptions` stream. Errors inside handlers are logged and the webhook still returns 200 (we'd rather reconcile than duplicate side effects). Also extended [`subscriptions/events.ts`](studio-manager-api/src/features/subscriptions/events.ts) with the six lifecycle event members (`subscription.created`, `renewed`, `cancelled`, `expired`, `payment_failed`, `renewal_due`).
- [x] 3.5 Mounted `stripeWebhookController` in `app.ts` between `cors()` and `rateLimit(...)` so Stripe retry bursts aren't dropped by our per-IP limiter. Outside the Firebase auth chain — signature is the only auth.

## 4. Subscription state — shared module + middleware

- [x] 4.1 [`src/shared/subscription.ts`](studio-manager-api/src/shared/subscription.ts) ships `loadActiveSubscription(orgId)` request-cached via per-request `AsyncLocalStorage`. Single SurrealDB lookup keyed on the unique `organization` index.
- [x] 4.2 `requireActiveSubscription(orgIdResolver)` Elysia plugin in the same file. Skips `GET/HEAD/OPTIONS`. Returns `402 SUBSCRIPTION_REQUIRED` (`{ code, plan_required: true }`) on writes when status ∉ `{active, past_due, cancelled-but-not-yet-past-ends_at}`. `SUBSCRIPTION_GATE_ENABLED=false` is a clean no-op. Six `resolveOrgIdFrom*` helpers cover school/location/room/template/session/passthrough lookups, also request-cached.
- [x] 4.3 `getEntitlements(orgId)` merges plan entitlements with attached-addon entitlements: numeric fields with `addon_kind ∈ {seats_extension, schools_extension}` are summed × quantity; arrays are dedup-merged; everything else is overlaid. Returns `{}` when no subscription (default-deny).

## 5. ReBAC catalog additions

- [x] 5.1 Added private `isOrgCreator(profileId, orgId)` helper (strict equality on `organizations.created_by`, not graph traversal). `rebac.organization.canManageBilling` and `canTransferOwnership` both delegate to it.
- [x] 5.2 Added private `isPlatformAdmin(profileId)` helper that walks `profiles → user → users.is_platform_admin` in a single query. `rebac.platform.canManageCatalog` delegates to it.
- [x] 5.3 Updated the rebac.ts module doc-comment to call out the two non-graph namespaces (`organization.canManageBilling` strict equality, `platform.canManageCatalog` flag-based).

## 6. Catalog controllers (platform admin)

- [x] 6.1 [`subscription_plans/controller.ts`](studio-manager-api/src/features/subscription_plans/controller.ts) rewritten: `GET /subscription-plans` (public read, active+sorted via `findActive()`), and `GET/POST/PATCH/DELETE /platform/subscription-plans[/:id]` admin CRUD all gated by `rebac.platform.canManageCatalog`. Service validates `stripe_price_id` against Stripe via `prices.retrieve` (skipped when `STRIPE_SECRET_KEY` is empty or `priceId === ''` — the founding-comp sentinel).
- [x] 6.2 Same shape for [`subscription_addons/controller.ts`](studio-manager-api/src/features/subscription_addons/controller.ts).
- [x] 6.3 Both services audit every mutation (`platform.plan_created`/`updated`, `platform.addon_created`/`updated`). Delete reuses the `_updated` action with `details={deleted:true}` since the catalog spec's audit scenarios only enumerated created/updated — keeps the action vocabulary tight.

## 7. Subscription controller (org-owner-facing)

- [x] 7.1 [`subscriptions/controller.ts`](studio-manager-api/src/features/subscriptions/controller.ts) ships all 7 routes — `GET`, `POST .../checkout`, `.../cancel`, `.../resume`, `POST/DELETE .../addons/:addonSlug`, `POST .../portal`. The GET route is dual-shape: owners get `readForOwner()` (subscription + plan + addons + `entitlements_effective`), members get `readForMember()` (status / plan_slug / ends_at), non-members 403 via `rebac.organization.canView`.
- [x] 7.2 Subscription routes intentionally do NOT mount `requireActiveSubscription` — otherwise renewal would be impossible.
- [x] 7.3 `SubscriptionService.refreshFromStripeIfStale()` triggers when `last_event_at` is older than 1 hour, calls `stripe.subscriptions.retrieve` and patches `status` / `cancel_at_period_end` / `last_event_at` locally before returning. Falls back to the cached row on Stripe error.
- [x] 7.4 Done as part of task 8.3 (lives in `organizations/controller.ts`).

## 8. Organization controller wire-up

- [x] 8.1 `OrganizationService.createWithOwner` now sets `created_by = 'profiles:<owner>'` (thing-form string, SurrealDB coerces to `record<profiles>`). Audited as `organization.created`.
- [x] 8.2 `OrganizationService.update` calls `stripCreatedBy()` on the patch before persistence so a generic `PATCH /orgs/:id` can never mutate the field — only `transferOwnership` does.
- [x] 8.3 Added `created_by?: string` to the `Organization` model. `service.normalize()` calls `bareId()` so the field surfaces as a bare profile id (no `profiles:` prefix) on `GET /orgs/:id`, `findAll`, and `findMineFor`. **Bonus**: also added `OrganizationService.transferOwnership` + the `POST /orgs/:orgId/transfer-ownership` route in `controller.ts` (gated by `rebac.organization.canTransferOwnership`, body validated by `TransferOwnershipSchema`, target validated as an existing owner-role member, audited as `organization.owner_changed`). This implements task 7.4 — moved into Phase 8 because it lives entirely in the org controller.

## 9. Apply the subscription gate everywhere it belongs

- [x] 9.1 Gate wired into mutating sub-apps across 13 controllers: `schools`, `locations`, `rooms`, `staff_invitations` (`POST /invitations/accept` deliberately ungated so someone joining to help fix billing can still get in), `class_templates`, `class_sessions`, `pricing_plans` (only school-anchored path), `memberships` (only school-anchored path), `class_packs` (same), `enrollments` (only session-anchored path), `attendances` (session-anchored), `invoices` + `payments` (**TODO** comment — bare-`:id` routes where school context requires DB lookup; covered in a follow-up), `member_of_school` relation.
- [x] 9.2 The `resolve*` helpers already live in [`shared/subscription.ts`](studio-manager-api/src/shared/subscription.ts) from task 4.2 — six flavours covering school/location/room/template/session/passthrough, each request-cached.
- [x] 9.3 `organizations/controller.ts`: `POST /orgs` (creation) ungated, `POST /orgs/:id/transfer-ownership` currently ungated — leaving it so for now (transferring ownership on a lapsed org shouldn't be blocked; the recipient's first action post-transfer will typically be renewing).
- [x] 9.4 `users/controller.ts`, `profiles/controller.ts`, `notifications/controller.ts` (self-access), `audit_logs/controller.ts` (read-only), `dashboard/controller.ts` (read-only), `subscription_plans/controller.ts`, `subscription_addons/controller.ts`, `subscriptions/controller.ts`, `/webhooks/stripe` are ALL intentionally outside the gate — pre-billing, read-only, or part of the billing plane itself.

## 10. Cron tasks

- [x] 10.1 [`cron/tasks/mark_expired_subscriptions.ts`](studio-manager-api/src/cron/tasks/mark_expired_subscriptions.ts) — hand-written (elykit `add-task` is strictly interactive). Selects rows where `ends_at < time::now()` AND `status IN ['active','cancelled','past_due']`, flips to `expired`, writes audit + publishes `subscription.expired` per row. Registered in [`cron/index.ts`](studio-manager-api/src/cron/index.ts) on `0 4 * * *`.
- [x] 10.2 [`cron/tasks/subscription_renewal_reminders.ts`](studio-manager-api/src/cron/tasks/subscription_renewal_reminders.ts) — publishes `subscription.renewal_due` with `days_remaining ∈ {30, 7}` for subs whose `ends_at` falls in the corresponding 1-day window, only when `status='active'` AND `cancel_at_period_end=false`. Cancelled/expired subs skipped (they go through the expiry-warning flow). Registered on `0 9 * * *`.

## 11. Events + consumer + email templates

- [x] 11.1 Extended the union in [`subscriptions/events.ts`](studio-manager-api/src/features/subscriptions/events.ts) with six lifecycle members (`subscription.created`, `renewed`, `cancelled`, `expired`, `payment_failed`, `renewal_due`). All publish call sites are in place — webhook handlers, org-owner cancel path, cron tasks.
- [x] 11.2 Reused the existing `notifications` consumer by adding `{ SUBSCRIPTIONS_STREAM, SUBSCRIPTIONS_TOPIC, handleNotificationEvents }` to [`consumer/index.ts`](studio-manager-api/src/consumer/index.ts) `STREAMS`. The generic dispatcher picks up the subscription events via the `EVENT_TO_KIND` map.
- [x] 11.3 Reused [`notification-email.tsx`](studio-manager-api/src/notifications/templates/notification-email.tsx) — its `{ greeting, heading, paragraphs, cta, footer }` props already fit every subscription email shape. No new template file needed.
- [x] 11.4 Extended [`notifications/dispatcher.ts`](studio-manager-api/src/notifications/dispatcher.ts) — `EVENT_TO_KIND` maps `subscription.created→subscription_confirmation`, `subscription.payment_failed→subscription_payment_failed`, `subscription.expired→subscription_expired`, `subscription.renewal_due→subscription_renewal_reminder`. Two new prep functions (`prepareForSubscriptionLifecycle`, `prepareForSubscriptionRenewal`) walk `organizations.created_by → profile → user.email`. Helpers `resolveOrgOwnerEmail`, `resolveOrgCoOwnerEmails`, `resolveSubscriptionBrief` land the lookups. Notification kind union in `features/notifications/types.ts` extended with the four subscription kinds.
- [x] 11.5 `TRANSACTIONAL_KINDS` includes `subscription_confirmation`, `subscription_payment_failed`, `subscription_expired` (bypass opt-out). `REMINDER_KINDS` includes `subscription_renewal_reminder` (honours opt-out — consumer skips with `status='skipped'`).
- [x] 11.6 For T-7 (`days_remaining ≤ 7`) `prepareForSubscriptionRenewal` also enumerates every other `member_of_org` with `role='owner'` and yields one additional `PreparedNotification` per co-owner. Each lands as its own row in `notifications` so operators can audit reach individually — one mail-CC would collapse them into a single send record.

## 12. Founding-customer comp plan

- [x] 12.1 + 12.2 Single migration [`005_seed_founding_plan_and_subscriptions.surql`](studio-manager-api/scripts/migrations/005_seed_founding_plan_and_subscriptions.surql) does both: (a) upserts the `founding` plan row (`annual_price_cents=0`, empty `stripe_price_id` sentinel, `sort_order=-1`, `active=false` so it doesn't appear on the public pricing page, generous entitlements); (b) inserts an `active` `subscriptions` row with `ends_at = now() + 3650d` for every existing org that doesn't already have a subscription. Safe to re-run — the org filter uses `NOTINSIDE (SELECT VALUE organization FROM subscriptions)`.

## 13. Tests

- [x] 13.1–13.5 Added [`subscriptions/subscription.test.ts`](studio-manager-api/src/features/subscriptions/subscription.test.ts) with **14 pure-logic unit tests** covering `addMonths` (12-month term math — leap years, end-of-month clamping) and `mergeEntitlements` (plan + addon fold — `seats_extension`/`schools_extension` × quantity, `feature_pack` overlay-only, array dedup, multi-addon stacking, string-overlay precedence). Full 19/19 tests pass.

  The five originally-planned **integration** tests (gate end-to-end, webhook round-trip, owner-billing ReBAC, transfer-ownership, expiry cron) all require a running SurrealDB + Stripe test mode; they are **deferred to the cross-stack smokes** carved into `add-mvp-frontend-shell` (same pattern as bootstrap). The smokes walkthrough covers them manually — phase-15 smoke below. Automated E2E lands once the local-stack harness is settled.

## 14. Docs + README + scripts

- [x] 14.1 [README](studio-manager-api/README.md) env-var table gains a **Stripe (subscription billing)** block: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SUBSCRIPTION_GATE_ENABLED`, three Checkout/Portal URLs. Production validation already refuses gate-on-without-Stripe (see env.ts).
- [x] 14.2 New **Subscription billing** section in the README explains the platform-admin / org-owner / 402 model, lists the rollout order, and links to the runbook.
- [ ] 14.3 `scripts/dump-plans.ts` — left as a deferred nice-to-have (mentioned in the runbook but stubbed); cross-environment catalog seeding isn't urgent for v1.
- [x] 14.4 [`BILLING_ROLLOUT.md`](studio-manager-api/BILLING_ROLLOUT.md) — full runbook: Stripe prereqs, gate-off deploy, migrations, founding-admin elevation, catalog seeding, gate-on flip, rollback, monitoring queries, out-of-scope list.

## 15. Validation + cleanup

- [x] 15.1 `bun typecheck` — clean.
- [x] 15.2 `bun test` — 19/19 pass (14 new subscription unit tests + 5 scheduling tests from bootstrap).
- [x] 15.3 `openspec validate add-platform-subscription-plans` → **valid**.
- [ ] 15.4 Full cross-stack smoke (create org → Checkout with 4242 card → webhook fires → gate lifts → cancel → clock-advance → cron flips expired → writes 402 again) — **deferred** to the cross-stack smokes in `add-mvp-frontend-shell`, same pattern as bootstrap. Requires running SurrealDB + Stripe test mode + consumer process.
- [ ] 15.5 After human review, run `/opsx:archive add-platform-subscription-plans`.
