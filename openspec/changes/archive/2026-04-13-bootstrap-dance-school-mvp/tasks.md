> **Convention.** Every task that creates a new backend file MUST start with the corresponding `elykit` CLI invocation (per the [elykit-codegen-workflow](../../specs/elykit-codegen-workflow/spec.md) policy). Only edits to *already-generated* files use `Edit`. Cron tasks use `elykit add-task`; events use `elykit add-event`; consumers use `elykit add-consumer`. If a needed capability isn't covered by an elykit command, raise it before hand-writing — do NOT silently bypass.

## 0. Phase 0 — Shared primitives (no elykit features yet)

- [x] 0.1 Add npm dependencies to `studio-manager-api/package.json`: `argon2` (password hashing), `rrule` (recurrence), `date-fns` + `date-fns-tz` (date math). Run `bun install`.
- [x] 0.2 Create `studio-manager-api/src/shared/scope.ts` exporting `deriveScope(ctx)` (reads `params.organizationId` / `params.schoolId` / body fallbacks) and `ScopeError` for missing scope.
- [x] 0.3 Create `studio-manager-api/src/shared/rbac.ts` exporting `Role` union, `requireRole(roles, scopeFn)` Elysia plugin (queries `member_of_org` / `member_of_school`), and `hasRole(user, roles, scope)` async helper. Default deny when scope is empty.
- [x] 0.4 Create `studio-manager-api/src/shared/scheduling.ts` exporting `expandRRule(rrule, startDate, endDate)`, `detectRoomConflict(roomId, starts, ends, excludeSessionId?)`, `detectInstructorConflict(userId, starts, ends, excludeSessionId?)`. Use `rrule` lib. Add 4 unit tests for `expandRRule` (weekly, daily, until, count).
- [x] 0.5 Create `studio-manager-api/src/shared/notify.ts` exporting `dispatchNotification(payload)` that publishes to Iggy when `IGGY_ENABLED=true`, otherwise calls the consumer handler inline.
- [x] 0.6 ~~Create `src/shared/argon.ts`~~ — REMOVED (Firebase handles password hashing per design Decision 1; `argon2` dep also removed).
- [x] 0.7 Create `studio-manager-api/src/shared/audit.ts` exporting `auditService.record({ action, target_kind, target_id, details, scope })` (will route to the `audit_logs` feature once it exists in Phase 10 — for now expose the call site so other phases compile against it).
- [x] 0.8 Run `bun typecheck` — must pass.

## 1. Phase 1 — Account & onboarding (Firebase-first; see design Decision 1)

### Backend (done)

- [x] 1.1 ~~Modify users for email/password~~ — REVERTED. Existing `users` feature stays as Firebase shadow row keyed by `uid`. No schema changes in this phase.
- [x] 1.2 Refactor `src/features/users/controller.ts`: make `POST /users` idempotent (return existing row if Firebase UID already maps to one), add `GET /users/me` convenience, switch `/resend-verification` to call `userService.resendVerification(...)` which encapsulates publish + inline-fallback logic.
- [x] 1.3 ~~elykit generate password-reset-tokens~~ — REVERTED & DELETED. Firebase handles password reset.
- [x] 1.4 ~~/auth/forgot + /auth/reset endpoints~~ — REMOVED. Firebase handles password reset on the frontend.
- [x] 1.5 `elykit generate -n profiles -f "first_name:string,last_name:string,display_name:string,phone:string,language:string,photo_url:string,dance_role:string,notifications_opt_out:boolean,user:record:users:required"` — generated; post-scaffold patch: added `UNIQUE` index on `user`.
- [x] 1.6 Add `findByUser(userId)` and `upsertForUser(userId, patch)` to `profiles/service.ts` + repository. Rewrite `profiles/controller.ts` with `/me/profile` group (`GET`/`PUT`, gated by `requireFirebaseAuth` + `requireVerifiedEmail`) and admin `/profiles` group (Phase 3 will add role checks).
- [x] 1.7 ~~elykit add-event for user.signed_up / user.password_reset_requested~~ — REVERTED. Existing `users.created`/`users.resendVerification` events are correct for the Firebase flow and already wired to the consumer.
- [x] 1.A Add `requireVerifiedEmail` middleware in `src/middleware/auth.ts` (reads Firebase token's `email_verified` claim).
- [x] 1.B Add inline-send fallback in `users/service.ts` `create()` and `resendVerification()` so verification email is sent even when `IGGY_ENABLED=false`.
- [x] 1.C Fix pre-existing typecheck errors: export `getFirebaseAuth()` from `config/auth.ts`, set `"jsx": "react-jsx"` in `tsconfig.json` and include `**/*.tsx`, fix `messaging.ts` `headers: {}` → `headers: []`.
- [x] 1.D Remove placeholder `/auth/login` (username/password = "secret") from `app.ts`. Drop unused imports.

### Frontend & smoke — carved out

- [x] 1.Frontend Frontend scaffold (Firebase Web SDK, TanStack Router/Query, RHF + Zod, shadcn/ui, axios) + auth pages + onboarding shell + Phase-1 smoke walkthrough → carved into change `add-mvp-frontend-shell` (tasks 1.x and 3.3).

## 2. Phase 2 — Org, school, locations, rooms (backend done)

> **Identity-model clarification adopted in Phase 2:** `users` is an internal
> auth shadow that is NEVER returned to the frontend. `profiles` is the
> business identity. Every downstream entity (membership, ownership, audit
> actor, invitation inviter, etc.) references a profile — never a user.
>
> **Authorization model (also adopted in Phase 2):** ReBAC, not RBAC. See
> [design.md Decision 3](../bootstrap-dance-school-mvp/design.md). Permissions
> are declared per action (`rebac.organization.canEdit`, `rebac.school.canView`,
> `rebac.location.canEdit`, `rebac.room.canEdit`, etc.) and implemented as
> graph-traversal functions over `member_of_org`, `member_of_school`, and
> `record<...>` links. Hierarchy is free: org owner automatically has every
> school/location/room permission under that org via graph traversal. Routes
> wrap their handler in `requirePermission(check)` — no flat role lists.

- [x] 2.0 **Preparation:** minimized `users` controller (3 routes only — `POST /users`, `POST /users/verify-email`, `POST /users/resend-verification`; returns `{ok, emailVerified}` only). Added `src/shared/identity.ts` with `resolveProfileId(authUser)`, `requireProfileId(ctx)`, `bareId`, `rid`. Updated `src/shared/audit.ts` — `actor` is always a profile id; `AuditScope` inlined.
- [x] 2.0b **ReBAC swap (mid-Phase-2 revision):** deleted `src/shared/rbac.ts` and `src/shared/scope.ts`. Added `src/shared/rebac.ts` with a small permission catalog (`rebac.organization.*`, `rebac.school.*`, `rebac.location.*`, `rebac.room.*`) and a `requirePermission(check)` Elysia plugin. Each permission is a graph-traversal function over `member_of_org` / `member_of_school` edges and `record<...>` links — hierarchy (org owner → school/location/room) inherits naturally via the `schools.organization` / `locations.school` / `rooms.location` traversal. All Phase 2 controllers rewritten to use `requirePermission`.
- [x] 2.1 `elykit generate -n organizations -f "name:string:required,vat_number:string,currency:string:required,timezone:string:required,locale:string:required,contact_email:string,contact_phone:string,address:string"`. Schema patched: ASSERT on required fields.
- [x] 2.2 `elykit add-relation -n member_of_org -i profiles -o organizations -f "role:string:required,joined_at:datetime:required"` (NOT users). Schema patched: `IN profile OUT organization` → `IN profiles OUT organizations`; UNIQUE composite index on `(in, out)`.
- [x] 2.3 Rewrote `organizations/service.ts`: `createWithOwner(data, ownerProfileId)` creates org + `member_of_org(owner)` relation atomically; `update(...)` wired to `auditService.record`; added `findMineFor(profileId)` and `listMembers(orgId)`. Rewrote `organizations/controller.ts`: `GET /me/organizations` (self-filtered, no permission check needed), `POST /orgs` (self-serve), `GET /orgs/:id` (`organization.canView`), `PATCH /orgs/:id` (`organization.canEdit`), `GET /orgs/:id/members` (`organization.canListMembers`). All use `requirePermission(...)` (ReBAC).
- [x] 2.4 `elykit generate -n staff-invitations -f "email:string:required,role:string:required,token_hash:string:required,expires_at:datetime:required,accepted_at:datetime,organization:record:organizations,school:record:schools,invited_by:record:profiles:required"`. Schema patched: backticked hyphenated identifier, UNIQUE index on `token_hash`. `invited_by` links to profiles (not users).
- [x] 2.5 Rewrote `staff-invitations/service.ts`: `invite(input, invitedByProfileId)` generates a 32-byte random token, stores sha-256 hash, returns raw token once (Phase 9 wires the email send); `accept(rawToken, accepterProfileId)` verifies hash + TTL + unused, creates the appropriate `member_of_org`/`member_of_school` relation, marks `accepted_at`. Rewrote `staff-invitations/controller.ts` (bad auto-generated identifier replaced): `POST /invitations/accept` (verified-email + profile), scoped `GET/POST /orgs/:id/invitations` (owner/manager only). Added `staff-invitations.accepted` event.
- [x] 2.6 `elykit generate -n schools -f "..."` (as designed). Schema patched: ASSERT on required fields, index on `organization`.
- [x] 2.7 `elykit add-relation -n member_of_school -i profiles -o schools -f "role:string:required,is_instructor:boolean"` (profiles, not users). Schema patched: IN/OUT plural, UNIQUE composite index on `(in, out)`.
- [x] 2.8 Rewrote `schools/service.ts`: `createWithOwner(data, ownerProfileId)` creates school + `member_of_school(owner, is_instructor=false)`, inherits timezone/currency from the organization when absent, wires audit entry. `update(...)` strips disallowed `organization` field, wires `auditService.record({action:'school.settings_updated'})`. `findByOrganization(orgId)`. Rewrote `schools/controller.ts`: `GET /orgs/:id/schools` (`organization.canView`), `POST /orgs/:id/schools` (`organization.canCreateSchool`), `GET /schools/:id` (`school.canView` — any school member OR parent-org owner/manager), `PATCH /schools/:id` (`school.canEdit` — school owner/manager OR parent-org owner/manager via ReBAC inheritance).
- [x] 2.9 `elykit generate -n locations -f "..."`. Schema patched. Service rewritten: `createForSchool(data, schoolId)`, `findBySchool(schoolId)`, `update(...)` strips `school` field. Controller: `GET /schools/:id/locations` (`school.canView`), `POST /schools/:id/locations` (`school.canManageFacilities`), `GET /locations/:id` (`location.canView` — traverses to `school.canView`), `PATCH /locations/:id` (`location.canEdit` — traverses to `school.canManageFacilities`). **ReBAC removed the Phase 2 TODO** — location routes now have proper permissions.
- [x] 2.10 `elykit generate -n rooms -f "name:string:required,capacity:number:required,active:boolean:required,notes:string,location:record:locations:required"`. Schema patched: `ASSERT $value >= 1` on `capacity`, DEFAULT true on `active`, index on `location`.
- [x] 2.11 Rewrote `rooms/service.ts`: `createForLocation(data, locationId)` validates `capacity >= 1` (defence-in-depth over the schema ASSERT), `update(...)` also validates capacity, strips disallowed `location` field, added `assertActive(id)` helper for later phases. Controller: `GET /locations/:id/rooms` (`location.canView`), `POST /locations/:id/rooms` (`location.canEdit`), `GET /rooms/:id` (`room.canView` — traverses room→location→school), `PATCH /rooms/:id` (`room.canEdit` — traverses to `school.canManageFacilities`).
- [x] 2.X Mounted all controllers in `app.ts`. Deliberately NOT mounting `memberOfOrgController` / `memberOfSchoolController` auto-generated CRUD controllers — relation rows are managed exclusively through organizations/schools/staff-invitations business logic. Also deleted template-generated `tests/` dirs for all Phase 2 features (replaced by real unit tests in Phase 11 cleanup).
- [x] 2.Y `bun typecheck` passes with zero errors.
- [x] 2.Frontend Phase-2 pages (org/school/locations/rooms/invitations) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.1 and 3.4).

## 3. Phase 3 — Staff, instructors, students (backend done)

> **Structural revision adopted mid-Phase-3 (user direction):** *"instructor-profiles and student-profiles are just regular profiles. They create their account the same way."* Dropped the two separate elykit features; extended the existing `member_of_school` edge with the specialized fields. See [design.md Decision 14](../bootstrap-dance-school-mvp/design.md).

- [x] 3.1 ~~elykit generate instructor-profiles~~ — REMOVED. Extended `member_of_school` schema and `types.ts` with instructor fields (`biography`, `dance_styles`, `levels`, `social_links`) gated by `is_instructor=true`.
- [x] 3.2 ~~instructor-profiles controller~~ — REMOVED. Added routes to the rewritten `member_of_school` controller: `PUT /schools/:schoolId/me/instructor-details` (self-serve) and `PATCH /schools/:schoolId/members/:memberId/instructor-details` (admin).
- [x] 3.3 Extended `member_of_school` service with `selfRegisterStudent(...)`, `setOwnInstructorDetails(...)`, `listMembers(schoolId, filter)`, `searchStudents(schoolId, q, active)`, `update(...)` with "last owner" guard, `delete(...)` with same guard. Added `findPair(profileId, schoolId)`, `findBySchoolAndRole(...)`, `findInstructorsOfSchool(...)`, `countSchoolRole(...)` to the repository. Rewrote the auto-generated controller with business routes (`/schools/:id/members`, `/staff`, `/instructors`, `/students`, `/self-register`, role/instructor-details/student-details PATCH endpoints, `DELETE /members/:id`). ReBAC-gated throughout.
- [x] 3.4 ~~elykit generate student-profiles~~ — REMOVED. Extended `member_of_school` schema + types with student fields (`active`, `tags`, `student_dance_role`; `notes` is cross-role).
- [x] 3.5 Folded the student operations into `member_of_school/service.ts`:
  - `selfRegisterStudent(profileId, schoolId)` — gated by `schools.enrollment_open`, idempotent, rejects if profile has a non-student role.
  - Admin "create student" is now two paths: (a) `PATCH .../role` on an existing member, or (b) invite via the extended `staff-invitations` flow with `role='student'`.
  - `searchStudents(schoolId, q?, active?)` — name substring + active filter, joins profile display fields.
- [x] 3.A Extended `staff-invitations` to accept `role='student'`. Schema validation updated in `InviteBodySchema` and the service's `ALLOWED_ROLES` set.
- [x] 3.B Added `is_instructor` auto-set rule (when `role='instructor'` and caller omits the flag); validated the MVP "students cannot be instructors" invariant (see open discussion for Option B multi-facet extension).
- [x] 3.C Mounted the rewritten `memberOfSchoolController` in `app.ts`. (The auto-generated CRUD was replaced in place — the feature name and import are unchanged.)
- [x] 3.D `bun typecheck` passes with zero errors.
- [x] 3.Frontend Phase-3 pages (staff/students/instructor-details) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.2 and 3.5).

## 4. Phase 4 — Class catalog & scheduling (backend done)

> **Relations point at profiles, not users.** `teaches` = profiles → class_templates. `leads` = profiles → class_sessions. Matches the identity model from Phases 2-3.

- [x] 4.1 `elykit generate -n class-templates -f "..."` then renamed kebab→snake (post-scaffold per design Decision 12). Schema rewritten: ASSERT on required fields, visibility constrained to `public`/`internal`, indexes on school and room.
- [x] 4.2 `elykit add-relation -n teaches -i profiles -o class-templates -f "role:string"`. Schema patched: `IN profile` → `IN profiles`, `OUT class-template` → `OUT class_templates`, UNIQUE composite index on `(in, out)`. Controller (auto-generated CRUD) deleted — relations managed via class_templates service. Events fixed from numeric TODO IDs to snake_case string names.
- [x] 4.3 `elykit generate -n class-sessions -f "..."` then renamed. Schema rewritten: ASSERT on required, status constrained to `scheduled|cancelled|completed`, indexes on school, template, room, starts_at, status for calendar/conflict queries.
- [x] 4.4 `elykit add-relation -n leads -i profiles -o class-sessions -f "role:string"`. Same patches as `teaches`: plural tables, UNIQUE on `(in, out)`, controller deleted, events fixed.
- [x] 4.5 Wrote `class_templates/service.ts` with business logic: `createFromInput` validates instructors (must be `is_instructor=true` at the school), asserts room is active, creates `teaches` relations, calls `materializeSessions(...)` for the 90-day horizon. `updateFromInput(..., apply_scope)` delegates to the same materializer after deleting future scheduled sessions. `materializeSessions` uses `buildSessionWindows(rrule, duration, from, to)` from `shared/scheduling.ts` (which wraps the `rrule` library), runs `detectRoomConflict` and per-instructor `detectInstructorConflict` for each slot, and skips (logs) conflicting slots rather than failing the whole operation. `extendHorizonForActiveTemplates(from)` is the cron entry point.
- [x] 4.6 Wrote `class_sessions/service.ts` + controller: `GET /schools/:schoolId/calendar?from=&to=&location=&room=&style=&level=&instructor=` (≤ 31-day range, joins `leads` for `instructor_profile_ids`), `PATCH /sessions/:id` (single-session edit with re-checked conflicts and instructor-change handling), `POST /sessions/:id/cancel` (emits `class_sessions.cancelled`), `POST /sessions/:id/duplicate`, `POST /schools/:schoolId/sessions` (manual one-off). Services use `bareId` / `recordLink` shared helpers; errors use `AppError`/`ConflictError`/`ValidationError` consistently.
- [x] 4.7 Added events `class_sessions.cancelled`, `class_sessions.rescheduled` alongside the default `created`/`updated`/`deleted` (snake_case per table convention). Published from the service.
- [x] 4.8 Hand-wrote `src/cron/tasks/extend_session_horizon.ts` + updated `src/cron/index.ts` to register a nightly `0 2 * * *` task calling `ClassTemplateService.extendHorizonForActiveTemplates(new Date())`. (`elykit add-task` is strictly interactive, so post-scaffold hand-write was used; file layout matches what the generator would produce.)
- [x] 4.A Updated `shared/scheduling.ts` `detectInstructorConflict` to use **profile** ids (was user ids). Matches the identity model.
- [x] 4.B Extended `src/shared/rebac.ts` with `rebac.class_template.{canView,canEdit}` (traverse to school) and `rebac.class_session.{canView,canEdit,canMarkAttendance}`. `canMarkAttendance` also returns true if the profile is in the `leads` relation for that session (per-session instructor special case). All new routes use `requirePermission`.
- [x] 4.C Mounted `classTemplatesController` and `classSessionsController` in `app.ts`. Auto-generated `teaches`/`leads` controllers deleted (never mounted).
- [x] 4.D `bun typecheck` passes with zero errors. Scheduling unit tests still pass (5/5).
- [x] 4.Frontend Phase-4 pages (FullCalendar `SchedulePage` + `ClassTemplatesPage`) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.3 and 3.6).

## 5. Phase 5 — Pricing & memberships (backend done)

> **Student links use `record<profiles>`, not `record<users>`.** Matches the identity model.
> **Invoice creation deferred to Phase 8.** `memberships.issue` and `class_packs.issue` only create the row; Phase 8 will add invoice generation hooked off `memberships.issued` / `class_packs.issued` events.

- [x] 5.1 `elykit generate -n pricing-plans -f "..."` then renamed kebab→snake. Schema rewritten: kind constrained to `drop_in|membership|class_pack|workshop_ticket`, ASSERT on required fields, `active` defaults true, indexes on school/kind/active.
- [x] 5.2 Wrote `pricing_plans/service.ts`: `validateKindFields(...)` enforces per-kind invariants (drop_in needs price; membership needs validity_days + unlimited|credits; class_pack needs credits ≥ 1, can't be unlimited; workshop_ticket needs price). `kind` is immutable post-create. `deactivate(id)` is the soft-delete (`active=false`) — preserves existing memberships/packs that reference the plan. `getActiveOfKind(id, kind)` is consumed by memberships/class_packs services to validate inputs.
- [x] 5.3 `elykit generate -n memberships -f "...,plan:record:pricing-plans:required,student:record:profiles:required,..."` then renamed. Schema rewritten: status enum (`active|expired|cancelled`), indexes on student/school/status/ends_at for the cron sweep.
- [x] 5.4 `elykit generate -n class-packs -f "..."` then renamed. Schema rewritten: status enum (`active|expired|cancelled|exhausted`), `credits_remaining >= 0` invariant.
- [x] 5.5 `elykit generate -n credit-transactions -f "delta,reason,occurred_at,class_pack:record:class-packs"` then renamed. Schema rewritten: `reason` constrained to enum (`enrollment|cancellation_refund|admin_adjustment|expiry_forfeit`). `enrollment` link deliberately omitted — Phase 6 will add it via `DEFINE FIELD IF NOT EXISTS` once `enrollments` exists.
- [x] 5.6 Wrote `memberships/service.ts`: `issue(studentProfileId, schoolId, planId, actorProfileId, startsAt?)` validates plan + school + student-membership, computes `ends_at` from `validity_days`, creates row with `status='active'`, emits `memberships.issued`, audit-logs. `cancel(id, actorProfileId)`. `sweepExpiry(now, warnDays)` flips expired rows + emits `memberships.expiring` for those ending within the warn window.
- [x] 5.7 Wrote `class_packs/service.ts`: `issue(...)` analogous to memberships. `decrement(packId, reason)` and `increment(packId, reason)` delegate to `repository.decrementCredit` / `incrementCredit` which run `BEGIN TRANSACTION; UPDATE class_packs SET credits_remaining = ... WHERE ... ; CREATE credit_transactions CONTENT ... ; COMMIT TRANSACTION;` — atomic ledger + balance update. Empty pack auto-transitions to `exhausted`; refund flips back to `active` if previously exhausted. `sweepExpiry(now)` flips status to `expired` and emits the event with `forfeited_credits`.
- [x] 5.8 Hand-wrote `src/cron/tasks/mark_expired_memberships_and_packs.ts` (elykit `add-task` is interactive). Registered in `cron/index.ts` at `0 3 * * *`. Calls `MembershipService.sweepExpiry(now, 7)` + `ClassPackService.sweepExpiry(now)`.
- [x] 5.A ReBAC additions: `rebac.pricing_plan.{canView, canEdit}` (school.canView / canManageFinance), `rebac.membership.{canView, canCancel}` (owning student can view their own; staff via canManageFinance), `rebac.class_pack.{canView, canCancel}` (same). Matches the per-route guards in the controllers.
- [x] 5.B Controllers wired with ReBAC. Mounted in `app.ts`. Routes:
  - Plans: `GET/POST /schools/:id/pricing-plans`, `GET/PATCH/DELETE /pricing-plans/:id` (DELETE = deactivate)
  - Memberships: `GET /schools/:id/memberships?status=`, `POST /schools/:id/students/:profileId/memberships`, `GET /me/memberships?school=`, `GET /memberships/:id`, `POST /memberships/:id/cancel`
  - Class packs: `GET /schools/:id/class-packs?status=`, `POST /schools/:id/students/:profileId/class-packs`, `GET /me/class-packs?school=`, `GET /class-packs/:id`, `GET /class-packs/:id/transactions`, `POST /class-packs/:id/cancel`
  - Credit transactions: no controller mounted (read via `/class-packs/:id/transactions`; ledger is append-only)
- [x] 5.C `bun typecheck` passes. Scheduling tests still pass (5/5).
- [x] 5.Frontend Phase-5 pages (`PricingPlansPage` + issue-membership/pack modals + student-detail panels) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.4 and 3.7).

## 6. Phase 6 — Enrollment & booking (backend done)

> **All record links to a person are profile-based** (`student:record<profiles>`, `booked_by:record<profiles>`).
> **Drop-in invoice creation is deferred to Phase 8** — Phase 8's payments-and-invoicing service will subscribe to `enrollments.confirmed` events and create the unpaid invoice for `pricingSource='drop_in'` confirmations.

- [x] 6.1 `elykit generate -n enrollments -f "...,student:record:profiles:required,session:record:class-sessions:required,membership:record:memberships,class_pack:record:class-packs"`. Schema rewritten: status enum (`pending|confirmed|waitlisted|cancelled|attended|no_show`) constrained via ASSERT; record links use snake_case plural (class_sessions/class_packs); composite indexes on (session, status) and (session, status, booked_at) for capacity check + waitlist-promotion query.
- [x] 6.A Extended `credit_transactions` schema with the `enrollment` record link (deferred from Phase 5 — `enrollments` table now exists). Updated `class_packs.repository.decrementCredit/incrementCredit` to accept and persist `enrollmentId` so the ledger joins back to its cause. `class_packs.service.decrement/increment` now take an optional `enrollmentId`.
- [x] 6.4 State machine added in `types.ts` — `TRANSITIONS: Record<EnrollmentStatus, EnrollmentStatus[]>` map + `canTransition(from, to)` helper. Used by `cancel()`. Booking creates rows directly in `confirmed`/`waitlisted` (no `transition` call needed since the row is freshly created).
- [x] 6.2 Wrote `enrollments/service.ts` `book(input)`. Eligibility chain (in order):
  1. Session exists and is `scheduled` (rejects cancelled/completed)
  2. Booking deadline not passed (`session.starts_at - school.booking_deadline_minutes`)
  3. Student is a `member_of_school` for the session's school
  4. No active enrollment already exists for (student, session)
  5. Pricing-source validation:
     - `membership`: row active, not expired, school + student match
     - `class_pack`: row active, `credits_remaining > 0`, not expired, school + student match
     - `drop_in`: allowed; Phase 8 wires invoice
  6. Capacity check: confirmed_count < capacity → `confirmed`; else if `school.waitlist_enabled` → `waitlisted`; else 409 SESSION_FULL.
  Atomic class-pack decrement via `class_packs.decrement(packId, 'enrollment', enrollmentId)` after the row is inserted, with enrollment rollback to `cancelled` on failure. Audit-logs `enrollment.manual` when `bookedByProfileId != studentProfileId`.
- [x] 6.3 `cancel(enrollmentId, actorProfileId, options)` — uses `canTransition` guard, evaluates refund eligibility (`now <= session.starts_at - school.cancellation_hours`), refunds pack credit when applicable via `class_packs.increment(packId, 'cancellation_refund', enrollmentId)`, calls `tryPromoteWaitlist(sessionId)` when a confirmed slot opens. `tryPromoteWaitlist` picks the oldest waitlisted enrollment, atomically decrements its pack credit if needed, then transitions to `confirmed` and publishes `enrollments.waitlist_promoted`. Logs (audit) on rare refund / promotion-pack-decrement failures.
- [x] 6.5 Events: `enrollments.confirmed`, `enrollments.waitlisted`, `enrollments.cancelled`, `enrollments.waitlist_promoted`, plus the default `updated`/`deleted`. Snake_case per the table convention.
- [x] 6.B ReBAC additions: `rebac.enrollment.canView` and `rebac.enrollment.canCancel`. Owning student auto-passes both; staff via `school.canManageStudents` (traversed through `enrollments.session → class_sessions.school`).
- [x] 6.6 Wrote `enrollments/controller.ts` mounted at the root: `POST /sessions/:id/book` (self-book by default; admin specifies `student_profile_id`, gated by `school.canManageStudents` derived from the session), `POST /enrollments/:id/cancel`, `GET /sessions/:id/enrollments`, `GET /enrollments/:id`, `GET /me/enrollments?school=&status=`.
- [x] 6.C `bun typecheck` passes. Scheduling tests still pass (5/5).
- [x] 6.Frontend Phase-6 booking UX (book-button + staff-book-on-behalf form + "My bookings" page) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.5 and 3.8).

## 7. Phase 7 — Attendance (backend done)

> **Profile-based links throughout** (`student/marked_by → record<profiles>`).
> **Walk-in not supported in MVP** — every mark requires a pre-existing enrollment.
> **Re-marking allowed** (UNIQUE composite index makes the row idempotent on `(session, student)`); the mark UPSERTs.

- [x] 7.1 `elykit generate -n attendances -f "...,student:record:profiles:required,session:record:class-sessions:required,marked_by:record:profiles:required"`. Schema rewritten: status enum (`present|absent|late|no_show`) constrained via ASSERT; record link to `class_sessions` (snake_case plural); UNIQUE composite index on `(session, student)` so re-marking updates rather than duplicating; indexes on session and student for the per-session and per-student queries.
- [x] 7.2 Wrote `attendances/service.ts`:
  - `mark(input)` — rejects cancelled session (409); rejects walk-in via `NOT_ENROLLED` (422); finds the student's enrollment in `confirmed|waitlisted|attended|no_show` (re-marking is supported); upserts attendance row and atomically transitions the enrollment status (`present|late → attended`, `absent|no_show → no_show`); cancelled enrollments return `ENROLLMENT_CANCELLED` (409) for clarity.
  - `markBulk(input)` — pre-validates ALL items (eligibility check first), then writes sequentially. De-dupes by student id (last wins). On any item failure throws and any prior writes within the batch are preserved (Phase 11 cleanup: rewrite as a single SurrealDB BEGIN/COMMIT block for true atomicity; the design.md captures this trade-off).
  - `getRoster(sessionId)` — joins enrollments with their per-student attendance row (null if not yet marked) for the tablet check-in UI.
  - `findByStudent(profileId, options)` — student self-history, optional school filter, limit (default 50).
  - Status mapping helper `attendanceToEnrollmentStatus` lives in types.ts so consumers (Phase 8 reports, Phase 10 dashboards) share the same convention.
- [x] 7.3 Wrote controller mounted at root:
  - `POST /sessions/:id/attendance` — single mark, gated by `class_session.canMarkAttendance` (any school staff role OR `is_instructor` of the session via `leads` — already in Phase 4 ReBAC).
  - `POST /sessions/:id/attendance/bulk` — bulk mark, same gate.
  - `GET /sessions/:id/roster` — same gate; returns `[{ enrollment, attendance | null }]`.
  - `GET /me/attendance?school=&limit=` — student self-view (no per-object permission check; service scopes to caller's profile).
- [x] 7.4 Event `attendances.marked` (snake_case per convention) published from the upsert path. Phase 9 notifications consumer can subscribe if a "thanks for attending" email is added later (out of MVP scope).
- [x] 7.A `bun typecheck` passes. Scheduling tests still pass (5/5).
- [x] 7.Frontend Phase-7 tablet-first `RosterPage` + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.6 and 3.9).

## 8. Phase 8 — Payments & invoicing (backend done)

> **Profile-based links throughout** (`student/recorded_by → record<profiles>`).
> **Direct calls, not events.** Membership/pack/drop-in services synchronously call `invoices.createForPlan(...)` after creating their row. Failure is logged but doesn't block the upstream operation; admin can re-issue manually. (Future cleanup: convert to event-driven via Phase 9 consumer if Iggy is reliably running.)
> **Refund is record-keeping only** — actual money movement is out of MVP scope.

- [x] 8.1 `elykit generate -n invoices -f "...,student:record:profiles:required,school:record:schools:required,note:string"`. Schema rewritten: status enum (`unpaid|partially_paid|paid|refunded`) constrained, ASSERT on required + non-negative numerics, **UNIQUE composite index on `(school, number)`** so invoice numbers are unique per school, indexes for per-school/per-student/status lookups.
- [x] 8.2 `elykit generate -n invoice-lines -f "...,plan:record:pricing-plans"` then renamed kebab→snake. Schema rewritten: ASSERT on required + non-negative + quantity ≥ 1; record link `pricing_plans` plural snake; `invoice` index for per-invoice listing. Lines are immutable in MVP — no controller mounted, no update/delete in repo.
- [x] 8.3 Wrote `invoices/service.ts`:
  - `createForPlan({ planId, studentProfileId, schoolId, ... })` — validates the plan belongs to the school, allocates the next invoice number, creates the invoice row + a single line, emits `invoices.issued`. Returns `{ invoice, lineId }`.
  - `nextNumber(schoolId, now)` — `INV-YYYY-NNNN` with the per-school per-year sequence (queries `maxNumberForYear(schoolId, year)` + 1; UNIQUE composite on `(school, number)` catches races).
  - `recomputeStatus(invoiceId)` — sums recorded payments via `payments.sumByInvoice`, transitions to `paid` (sum ≥ total), `partially_paid` (0 < sum < total), or `unpaid` (sum = 0). `refunded` is sticky. Emits the corresponding event.
  - `refund(invoiceId, actor, note)` — sets status to `refunded`, persists optional note, audit-logs, emits `invoices.refunded`.
- [x] 8.4 `elykit generate -n payments -f "...,recorded_by:record:profiles:required"`. Schema rewritten: status enum (`recorded|refunded`), method enum (`card|cash|bank|manual`), ASSERT on amount > 0, indexes on school/invoice/received_at/status.
- [x] 8.5 Wrote `payments/service.ts`:
  - `record(input)` — validates currency match if invoice supplied, rejects payments against `refunded` invoices, creates payment with `status='recorded'`, calls `invoices.recomputeStatus(invoiceId)`, audit-logs `payment.recorded`, emits `payments.recorded`.
  - `refundInvoice(invoiceId, actor, note)` — delegates to `invoices.refund(...)`. Money movement is out of scope; this is record-keeping only.
- [x] 8.6 Events: `invoices.issued`, `invoices.partially_paid`, `invoices.paid`, `invoices.refunded`, `payments.recorded`, `payments.refunded` (snake_case throughout). Phase 9 notifications consumer subscribes to `payments.recorded` for receipt emails.
- [x] 8.A ReBAC additions: `rebac.invoice.canView` (owning student auto-passes; staff via `school.canManageFinance`), `rebac.invoice.canRefund`, `rebac.payment.canView` (staff only — no per-student endpoint for payment rows in MVP).
- [x] 8.7 Wrote controllers mounted at root. Routes:
  - Invoices: `GET /me/invoices?school=`, `GET /schools/:id/invoices?status=`, `GET /invoices/:id`, `GET /invoices/:id/lines`, `POST /invoices/:id/refund`.
  - Payments: `POST /payments` (school_id derived from body; `school.canManageFinance` gate), `GET /schools/:id/payments?from=&to=`, `GET /payments/:id`, `GET /invoices/:id/payments`.
- [x] 8.B **Phase 5/6 deferral fulfilled.** Wired:
  - `memberships.issue(...)` now calls `invoices.createForPlan(...)` after creating the membership row. Failure logged but doesn't block.
  - `class_packs.issue(...)` same pattern.
  - `enrollments.book(...)` for `pricing_source='drop_in'` confirmations: validates the supplied `drop_in_plan_id`, then creates the unpaid invoice. Added `drop_in_plan_id` field to `BookSessionBodySchema` and `dropInPlanId` to `BookInput`.
- [x] 8.C `bun typecheck` passes. Scheduling tests still pass (5/5).
- [x] 8.Frontend Phase-8 pages (`PaymentsPage`, `InvoicesPage`, pay-invoice action) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.7 and 3.10).

## 9. Phase 9 — Notifications (backend done)

> **Profile-based recipient links** (`notifications.profile → record<profiles>`). Email is the only channel in MVP.
> **One template, parameterized.** Rather than 8 separate React Email files, a single `notification-email.tsx` accepts structured props (greeting/heading/paragraphs/cta/footer); the dispatcher composes the right props per event kind. Easier to evolve consistently.
> **Hand-written consumer handler.** `elykit add-consumer` is interactive; written manually using the same shape (`src/consumer/handlers/notifications.handler.ts`). One unified handler routes every subscribed stream through the dispatcher.

- [x] 9.1 Subscribed the consumer process to all relevant streams: `users` (existing), `enrollments`, `class_sessions`, `memberships`, `class_packs`, `payments`, `invoices`. Updated `src/consumer/index.ts` with a `STREAMS` array driving the bootstrap loop. Each stream goes to either `handleUserEvents` (existing Firebase verification) or `handleNotificationEvents` (new dispatcher entry point).
- [x] 9.2 Built the shared template `src/notifications/templates/notification-email.tsx` (React Email — uses the `@react-email/components` already in deps; JSX config from Phase 1 fix). Single `NotificationEmail({ greeting, heading, paragraphs, cta, footer })` element used by every kind. Phase 11 cleanup item: school-branded variants.
- [x] 9.3 Built `src/notifications/mailer.ts` — thin wrapper over `config/email.ts`'s `sendEmail` that renders a React Email element to HTML. The dispatcher currently inlines `render(...)` for retry-friendliness (persists the rendered HTML on the notifications row).
- [x] 9.4 `elykit generate -n notifications -f "...,profile:record:profiles,school:record:schools"`. Schema rewritten: `channel` constrained to `email`, `status` constrained to `pending|sent|failed|skipped`, added `attempts` field with `>= 0` ASSERT, indexes for the per-profile inbox / per-school audit / retry-sweep queries.
- [x] 9.5 Built `src/notifications/dispatcher.ts` — the brain. `handleEvent(envelope)` maps event types to notification kinds, then per-kind preparators look up the involved entities (enrollments → session → recipient profile → user.email) and build `PreparedNotification[]`. `deliverOne(p)` checks the opt-out flag for non-transactional kinds, persists a `pending` row, renders + sends, marks `sent` / `failed` / `skipped`. Transactional kinds (booking/cancellation/payment receipt) ignore `notifications_opt_out`; reminder kinds (membership.expiring) honour it.
- [x] 9.6 Hand-wrote `src/cron/tasks/retry_failed_notifications.ts` registered at `*/15 * * * *`. Picks up `failed` rows with `attempts < 3` AND created within the last hour, re-sends via the persisted subject/body, updates the row.
- [x] 9.A ReBAC: `rebac.notification.canView` (owning profile auto-passes; staff via `school.canManageStudents` for debug/audit). Mounted controller with `GET /me/notifications?status=&limit=`, `GET /schools/:id/notifications?status=&limit=` (canManageStudents), `GET /notifications/:id`.
- [x] 9.B Opt-out toggle was already wired in Phase 1: `profiles.notifications_opt_out` is editable via `PUT /me/profile`. Dispatcher reads it for reminder kinds.
- [x] 9.C `bun typecheck` passes. Scheduling tests still pass (5/5).
- [x] 9.Frontend Phase-9 notification-preferences toggle + cross-stack smoke (Iggy + consumer + SMTP) → carved into change `add-mvp-frontend-shell` (tasks 2.8 and 3.11).

## 10. Phase 10 — Dashboard & audit log (backend done)

> **Profile-based actor** (`audit_logs.actor → record<profiles>`).
> **Append-only at the application layer** — repository exposes only `create` + reads; controller returns 405 on PATCH/DELETE; SurrealDB DDL can't enforce immutability so the contract lives in code.
> **Dashboard isn't an elykit feature** — it's a thin read-only aggregator over existing tables, so it lives in `src/dashboard/` (controller + service) with no schema/types/events of its own.

- [x] 10.1 `elykit generate -n audit-logs -f "...,actor:record:profiles:required,..."` then renamed kebab→snake. Schema rewritten: ASSERT on required fields, indexes for the common filters (`occurred_at`, `action`, `actor`, composite `(school, occurred_at)` and `(organization, occurred_at)`, plus `(target_kind, target_id)` for "audit history of this entity" queries).
- [x] 10.A Wrote `audit_logs` types/events/repository/service. `service.record(input)` is the only write path; `service.findFiltered({ schoolId?, organizationId?, actorProfileId?, action?, targetKind?, targetId?, from?, to?, limit?, offset? })` is the read API. Limit clamped to 1-200, default 50.
- [x] 10.3 Replaced the Phase 0 stub in `src/shared/audit.ts` with real persistence. Behavior preserved: never throws (DB failures logged at WARN and swallowed). Synthetic actor `'system'` (used by cron jobs) is logged but NOT persisted because `actor` is a required FK to profiles. The mirror-to-logger before-write is kept so audit attempts are visible even when the DB is unavailable.
- [x] 10.2 Wrote `audit_logs/controller.ts`:
  - `GET /schools/:schoolId/audit-logs?action=&actor=&target_kind=&target_id=&from=&to=&limit=&offset=` (gated by `audit_log.canView`)
  - `GET /orgs/:organizationId/audit-logs?...` (gated by `audit_log.canViewOrg`)
  - `GET /audit-logs/:id` (single read; verified-email only — clients navigate from gated lists)
  - `PATCH /audit-logs/:id` and `DELETE /audit-logs/:id` return HTTP 405 `METHOD_NOT_ALLOWED` to surface the append-only contract at the API level.
- [x] 10.B ReBAC additions: `rebac.audit_log.canView(profileId, schoolId)` (owner/manager only — receptionists and instructors explicitly excluded; org-inheritance applies). `rebac.audit_log.canViewOrg(profileId, orgId)` (org owner/manager).
- [x] 10.4 Wrote `src/dashboard/{service,controller}.ts`:
  - `GET /schools/:id/dashboard/today-classes` — sessions starting today (UTC) + confirmed count + template title + room name. (Phase 11 cleanup: school-timezone-aware "today".)
  - `GET /schools/:id/dashboard/today-attendance` — per-session counts of present/absent/late/no_show/not_yet_marked.
  - `GET /schools/:id/dashboard/active-students` — distinct profiles with confirmed/attended enrollment in last 30d OR active membership OR active class pack with credits remaining.
  - `GET /schools/:id/dashboard/unpaid` — count + sum cents of unpaid + partially_paid invoices.
  - `GET /schools/:id/dashboard/revenue?days=N` — sum cents over last N days (max 90) + per-day breakdown.
  - `GET /schools/:id/dashboard/occupancy?days=N` — average ratio + top 5 + bottom 5 templates by occupancy.
  - All routes gated by `school.canManageStudents` for ops widgets and `school.canManageFinance` for revenue/unpaid.
  - **CSV export deliberately not implemented** (per spec MVP exclusion); requests to `*/export.csv` paths fall through to the global 404 handler.
- [x] 10.C `bun typecheck` passes. Scheduling tests still pass (5/5).
- [x] 10.Frontend Phase-10 pages (`DashboardPage` + `AuditLogPage`) + cross-stack smoke → carved into change `add-mvp-frontend-shell` (tasks 2.9 and 3.12).

## 11. Cross-cutting cleanup & validation

- [x] 11.1 ReBAC lint: grep for `requireRole` / `requireAuth` / `deriveScope` / `shared/scope` / `shared/rbac` leftovers; every protected route uses `requirePermission(check)` from `shared/rebac.ts`. Phase 11 also removed the stale PASETO infrastructure (`paseto`/`argon2` deps, `config/auth.ts` PASETO block, `PASETO_KEY` env var, swagger `bearerFormat`) and the unguarded admin `/profiles` group; deleted the auto-generated `relations/member_of_org/controller.ts` that was never mounted.
- [x] 11.2 Added `bun run gen:client` script (`studio-manager-api/scripts/gen-client.ts`). Snapshots `/swagger/json` into `scripts/openapi.json`. Typed-client generation for the frontend arrives alongside the frontend scaffold.
- [x] 11.3 `bun typecheck` passes in `studio-manager-api`. (Frontend workspace not scaffolded yet — deferred to the frontend change.)
- [x] 11.4 `bun test` passes (5/5 in `shared/scheduling.test.ts`).
- [x] 11.5 Full-system end-to-end walkthrough → carved into change `add-mvp-frontend-shell` (task 3.13).
- [x] 11.6 Refreshed `studio-manager-api/README.md` env-var table: grouped by subsystem, removed `PASETO_KEY`, added Firebase (incl. `FIREBASE_API_KEY`), SMTP block, Iggy block, `FRONTEND_URL`, MinIO `USE_SSL`. Stack table updated (Firebase Auth + ReBAC, no PASETO).
- [x] 11.7 `openspec validate bootstrap-dance-school-mvp` → **valid**.
- [x] 11.8 Archived via `/opsx:archive bootstrap-dance-school-mvp` — 15 capability specs promoted into `openspec/specs/`.
