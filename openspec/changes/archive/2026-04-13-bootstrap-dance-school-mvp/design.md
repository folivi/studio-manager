## Context

The repository today has:
- `studio-manager-api/` — elykit-scaffolded Bun/ElysiaJS backend with one feature (`users`, currently username/password PASETO auth) and the standard elykit infrastructure (Pino logging, request-ID middleware, security headers, AppError, Iggy fire-and-forget event publishing, SurrealDB three-phase migration runner, `@elysiajs/cron`, `@elysiajs/swagger`, `@react-email/components`).
- `studio-manager-front/` — empty Vite/React shell.
- The [elykit-codegen-workflow](../../specs/elykit-codegen-workflow/spec.md) policy that requires every new backend feature/relation/event/consumer/cron task be created via the elykit CLI before manual edits.

The product owner has provided a full vision and an MVP scope. The MVP is what we build now. The full vision is informational — anything in the full vision that isn't in the MVP is explicitly a non-goal of this change (see proposal).

Constraints:
- Single contributor today, scaling to small team. Implementation must be phased so each phase is shippable.
- Backend stack is fixed by elykit (Bun, Elysia, SurrealDB, MinIO, Iggy, PASETO, Pino).
- Frontend stack is open (Vite/React is the only constraint).
- No production data exists — schema-breaking changes to the placeholder `users` feature are acceptable.

Stakeholders: school owners (decision makers), school managers and receptionists (daily users), instructors (mark attendance from a tablet), students (book classes online).

## Goals / Non-Goals

**Goals:**
- Ship the MVP feature set end-to-end so a single school can run its operations from one app: schedule → booking → attendance → simple sales → dashboard.
- Keep the code path uniform: every backend feature/relation goes through `elykit generate` / `elykit add-relation`. No bespoke scaffolds.
- RBAC is enforced server-side on every authenticated route (defence in depth: frontend hides what the user can't do, backend rejects what shouldn't have been called).
- Multi-tenancy: org → school → location → room → session is enforced at the data and authorization layer so the same backend safely serves many orgs.
- Calendar and roster flows are fast on tablet (instructors mark attendance live in class).
- Each phase in [tasks.md](tasks.md) is independently shippable and smoke-testable.

**Non-Goals (re-stated for clarity):**
- Anything in the proposal's "Non-goals for this change" list.
- Optimizing for thousands of concurrent users (correctness first; perf later).
- Pixel-perfect design system (functional UI in MVP, design polish later).
- 100% test coverage (smoke + critical-path tests in MVP).

## Decisions

### Decision 1: Firebase Authentication (already wired) is the auth provider

The existing `users` feature was scaffolded for Firebase: `requireFirebaseAuth` middleware verifies ID tokens, the consumer process sends Firebase verification emails (`sendVerificationEmail` uses `admin.auth().generateEmailVerificationLink`), and `POST /users/verify-email` applies the Firebase oobCode and flips `email_verified=true` on the shadow row. We keep this in full and build on it.

**Auth shape:**
- **Sign-up:** Frontend uses Firebase Web SDK directly (`createUserWithEmailAndPassword`). Frontend obtains an ID token.
- **Login:** Frontend `signInWithEmailAndPassword` → ID token in `localStorage` (or a secure-cookie upgrade later).
- **Logout:** Frontend calls Firebase `signOut()` and discards the local token. Stateless on the backend.
- **Password reset:** Frontend calls Firebase `sendPasswordResetEmail`. The reset link goes through Firebase; nothing on our backend.
- **Email verification:** On `POST /users` (the *first* authenticated backend call after frontend sign-up), the backend creates the shadow `users` row keyed by Firebase UID **and** triggers a verification email send. Send path: publish `users.created` (consumer routes to `sendVerificationEmail`), with an inline `sendVerificationEmail(...)` fallback when `IGGY_ENABLED=false` so local dev works without the messaging stack. The user clicks the link → frontend receives the oobCode → calls `POST /users/verify-email` (public, oobCode is self-authenticating) → backend applies the code and flips `email_verified=true`.
- **Verified-email gate:** A new `requireVerifiedEmail` middleware (added in `src/middleware/auth.ts`) reads `user.emailVerified` from the verified Firebase token claim. Place AFTER `requireFirebaseAuth` on every onboarding/back-office route. Returns 403 `EMAIL_NOT_VERIFIED` if the token's `email_verified` claim is false. Two routes deliberately do NOT use this guard: `POST /users` (creates the shadow row before verification can happen) and `POST /users/resend-verification` (the user needs to be able to re-trigger the email even while unverified).
- **`POST /users` is idempotent:** if a shadow row already exists for the Firebase UID, return it instead of creating a duplicate. This makes the frontend's "call it once after sign-up" contract robust to retries and double-mounts in React strict mode.

**Why:** The user explicitly directed: "use the existing users feature for authentication. Auth with email and password, reset password etc are handled by Firebase." This avoids hand-rolling password storage/reset/verification — Firebase already does it. The shadow `users` row gives us a stable internal id for ownership of `profiles`, `organizations`, etc., independent of the Firebase UID format.

**Required env vars (already declared in `config/env.ts`):** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (base64), `FIREBASE_API_KEY`, plus `SMTP_*` and `EMAIL_FROM` for the verification email send, and `FRONTEND_URL` for the verification link target.

**Pre-existing bugs fixed as part of this decision:**
- `getFirebaseAuth()` now exported from `config/auth.ts` (was referenced by `send-verification.ts` but never exported).
- `tsconfig.json` now sets `"jsx": "react-jsx"` and includes `**/*.tsx` so the React Email template compiles.
- `messaging.ts` `headers: {}` corrected to `headers: []` to match the apache-iggy `HeaderEntry[]` type.

**Alternatives considered:**
- *Hand-rolled email/password + argon2id + custom `/auth/forgot`/`/auth/reset`* — rejected by user direction. We attempted this in an earlier revision and reverted; the deletion includes `src/shared/argon.ts`, the `password-reset-tokens` elykit feature, and the `/auth/*` routes that were temporarily added.
- *Make `requireVerifiedEmail` look up `users.email_verified` instead of trusting the token claim* — rejected: the Firebase token already carries the verified claim and is signed by Firebase, so the DB lookup is redundant. The `users.email_verified` row is updated by `POST /users/verify-email` for our own audit/reporting, but is not consulted on each request.

### Decision 2: One elykit feature per MVP entity, plus relations for many-to-many edges

Mapping entity → elykit command:

| Entity | elykit command | Notes |
|---|---|---|
| `users` (existing) | already generated | Firebase shadow row keyed by `uid`; no schema change in this Phase 1 (the original Firebase scaffold is correct). |
| `profiles` | `elykit generate -n profiles -f "first_name:string,last_name:string,display_name:string,phone:string,language:string,photo_url:string,dance_role:string,notifications_opt_out:boolean,user:record:users:required"` | One per user. Edited post-scaffold to add a `UNIQUE` index on `user`. |
| `organizations` | `elykit generate -n organizations -f "name:string:required,vat_number:string,currency:string:required,timezone:string:required,locale:string:required,contact_email:string,contact_phone:string,address:string"` | |
| `organization_members` | RELATION via `elykit add-relation -n member_of_org -i users -o organizations -f "role:string:required,joined_at:datetime:required"` | Edge fields carry the role |
| `schools` | `elykit generate -n schools -f "name:string:required,timezone:string,currency:string,cancellation_hours:number,enrollment_open:boolean,waitlist_enabled:boolean,booking_deadline_minutes:number,branding_logo_url:string,contact_email:string,organization:record:organizations:required"` | |
| `school_members` | RELATION via `elykit add-relation -n member_of_school -i users -o schools -f "role:string:required,is_instructor:boolean"` | |
| `locations` | `elykit generate -n locations -f "name:string:required,address:string,city:string,country:string,school:record:schools:required"` | |
| `rooms` | `elykit generate -n rooms -f "name:string:required,capacity:number:required,active:boolean:required,notes:string,location:record:locations:required"` | |
| ~~`instructor_profiles`~~ | **REMOVED (Phase 3 revision)** | Instructors are regular profiles. Their at-this-school instructor context (biography, dance_styles, levels, social_links) lives on the `member_of_school` edge, gated by `is_instructor=true`. |
| ~~`student_profiles`~~ | **REMOVED (Phase 3 revision)** | Students are regular profiles. Their at-this-school student context (active, tags, notes, student_dance_role) lives on the `member_of_school` edge, gated by `role='student'`. |
| `class_templates` | `elykit generate -n class_templates -f "title:string:required,description:string,dance_style:string,level:string,duration_minutes:number:required,capacity:number:required,recurrence_rrule:string,start_date:datetime:required,end_date:datetime,visibility:string:required,allowed_pricing_types:string,school:record:schools:required,location:record:locations,room:record:rooms"` | RFC 5545 RRULE string for recurrence |
| `instructor_assignments` | RELATION via `elykit add-relation -n teaches -i users -o class_templates -f "role:string"` | role: lead/assistant |
| `class_sessions` | `elykit generate -n class_sessions -f "starts_at:datetime:required,ends_at:datetime:required,status:string:required,capacity:number:required,template:record:class_templates,room:record:rooms,school:record:schools:required"` | Materialized session row per occurrence; `status` ∈ scheduled/cancelled/completed |
| `session_instructors` | RELATION via `elykit add-relation -n leads -i users -o class_sessions -f "role:string"` | Per-session override of template instructors |
| `enrollments` | `elykit generate -n enrollments -f "status:string:required,booked_at:datetime:required,booked_by:record:user,student:record:user:required,session:record:class_sessions:required,membership:record:memberships,class_pack:record:class_packs"` | status ∈ pending/confirmed/waitlisted/cancelled/attended/no_show |
| `attendances` | `elykit generate -n attendances -f "status:string:required,marked_at:datetime:required,marked_by:record:user:required,student:record:user:required,session:record:class_sessions:required"` | status ∈ present/absent/late/no_show |
| `pricing_plans` | `elykit generate -n pricing_plans -f "name:string:required,kind:string:required,price_cents:number:required,currency:string:required,credits:number,validity_days:number,unlimited:boolean,active:boolean:required,school:record:schools:required"` | kind ∈ drop_in/membership/class_pack/workshop_ticket |
| `memberships` | `elykit generate -n memberships -f "starts_at:datetime:required,ends_at:datetime:required,status:string:required,plan:record:pricing_plans:required,student:record:user:required,school:record:schools:required"` | status ∈ active/expired/cancelled |
| `class_packs` | `elykit generate -n class_packs -f "credits_total:number:required,credits_remaining:number:required,expires_at:datetime,status:string:required,plan:record:pricing_plans:required,student:record:user:required,school:record:schools:required"` | |
| `credit_transactions` | `elykit generate -n credit_transactions -f "delta:number:required,reason:string:required,occurred_at:datetime:required,class_pack:record:class_packs,enrollment:record:enrollments"` | Append-only ledger for credit movements |
| `invoices` | `elykit generate -n invoices -f "number:string:required,issued_at:datetime:required,subtotal_cents:number:required,tax_cents:number:required,discount_cents:number:required,total_cents:number:required,currency:string:required,status:string:required,student:record:user:required,school:record:schools:required"` | status ∈ unpaid/paid/partially_paid/refunded |
| `invoice_lines` | `elykit generate -n invoice_lines -f "description:string:required,quantity:number:required,unit_price_cents:number:required,total_cents:number:required,invoice:record:invoices:required,plan:record:pricing_plans"` | |
| `payments` | `elykit generate -n payments -f "amount_cents:number:required,currency:string:required,method:string:required,status:string:required,received_at:datetime:required,note:string,invoice:record:invoices,recorded_by:record:user:required,school:record:schools:required"` | method ∈ card/cash/bank/manual; status ∈ recorded/refunded |
| `notifications` | `elykit generate -n notifications -f "kind:string:required,channel:string:required,recipient:string:required,subject:string,body:string,status:string:required,sent_at:datetime,error:string,user:record:user,school:record:schools"` | channel ∈ email; status ∈ pending/sent/failed |
| `audit_logs` | `elykit generate -n audit_logs -f "action:string:required,actor:record:user:required,target_kind:string:required,target_id:string:required,details:string,occurred_at:datetime:required,organization:record:organizations,school:record:schools"` | Append-only |
| ~~`password_reset_tokens`~~ | **REMOVED** | Firebase handles password reset; no DB token needed. |
| `staff_invitations` | `elykit generate -n staff-invitations -f "email:string:required,role:string:required,token_hash:string:required,expires_at:datetime:required,accepted_at:datetime,organization:record:organizations,school:record:schools,invited_by:record:users:required"` | Hyphenated feature name → schema needs backticks; record fields use plural table names. |

**Why this granularity:** Each entity gets its own elykit feature so (a) the standard CRUD/sanitization/event-publishing scaffold applies uniformly, (b) controllers stay narrow, (c) migrations are per-feature and idempotent. Many-to-many edges (member_of_org, member_of_school, teaches, leads) use `add-relation` so they get RELATION semantics with `findByIn`/`findByOut`.

**Alternatives considered:**
- *Embed `organization_members` / `school_members` as JSON arrays inside `organizations`/`schools`* — rejected: prevents efficient "what schools is this user a member of" queries and breaks per-membership audit.
- *One mega-feature for "scheduling" containing templates, sessions, enrollments, attendance* — rejected: violates elykit's one-feature-per-entity convention and bloats the controller.

### Decision 3: ReBAC via graph-traversal permission checks (adopted in Phase 2)

**Revised during Phase 2 implementation** — original design called for flat RBAC (`requireRole(['owner','manager'], scope)`); we swapped to Relationship-Based Access Control because the data is already graph-shaped in SurrealDB and RBAC had friction at every layer (ad-hoc org→school escalation in `hasRole`, deferred scope derivation for location/room routes, repeated role lists across controllers).

We add `src/shared/rebac.ts` exporting:

```ts
type Role = 'owner' | 'manager' | 'instructor' | 'receptionist' | 'student';

rebac.organization.canView/canEdit/canDelete/canInviteStaff/canListMembers/canCreateSchool
rebac.school.canView/canEdit/canDelete/canManageFacilities/canManageStudents/
               canManageStaff/canMarkAttendance/canManageFinance
rebac.location.canView/canEdit
rebac.room.canView/canEdit

requirePermission(check: (profileId, ctx) => Promise<boolean>): ElysiaPlugin
```

Each permission is a small function that walks the graph:
- `rebac.organization.canEdit` → reads role on `member_of_org` edge
- `rebac.school.canEdit` → checks `member_of_school` edge OR (via `schools.organization` link) the parent `member_of_org` edge (natural inheritance)
- `rebac.location.canEdit` → follows `locations.school` → delegates to `school.canManageFacilities`
- `rebac.room.canEdit` → follows `rooms.location` → `locations.school` → same

Low-level primitives: `edgeRole(edgeTable, fromTable, fromId, toTable, toId)` and `recordLink(fromTable, fromId, field)`. Each is one SurrealDB query.

**Payoff:**
1. **Hierarchy is free.** Org owner can edit every school/location/room/template under their org without any explicit escalation code — the `school.canEdit` function already checks the parent org. Same for sessions, templates, enrollments added in Phases 4-10.
2. **Object-scoped permissions land cleanly.** "Can this instructor mark attendance on *this* session" will be a one-liner in Phase 7 using the existing `leads` relation.
3. **No deferred TODO.** The Phase 2 "location/room routes skip requireRole because scope derivation is deferred" is gone: `rebac.location.canEdit(pid, locationId)` just works.
4. **Single source of truth.** Controllers never hard-code role lists. If the policy for "who can edit a school" changes, we touch one function.

**Elysia wiring:** each protected route is wrapped in a small sub-app that installs `requirePermission(check)` for that route. The plugin's `.resolve()` computes `profileId` once, runs the check, and exposes `profileId` on the ctx for the handler. Deny paths return 401 (no auth), 403 `PROFILE_REQUIRED` (no profile yet), or 403 `FORBIDDEN` (permission denied).

**Alternatives considered:**
- *Flat RBAC with `requireRole(roles, scope)`* — rejected after prototype: escalation logic kept leaking into ad-hoc spots, location/room scope derivation was painful.
- *OpenFGA / external ReBAC engine* — rejected: heavy runtime dependency for a use case already well-served by SurrealDB's native graph. Stays revisitable if cross-service permission sharing becomes a need.
- *Casbin/CASL* — same rejection as the original: overkill for a graph already in SurrealDB.

**Migration note:** `src/shared/rbac.ts` and `src/shared/scope.ts` are deleted. `resolveProfileId(authUser)` moved to `src/shared/identity.ts`. `AuditScope` interface inlined in `audit.ts` since audit scope is data, not auth.

### Decision 4: Multi-tenancy by record link, not separate databases

Every domain row (school, location, room, class_template, session, enrollment, attendance, pricing_plan, membership, class_pack, invoice, payment, notification, audit_log) carries a `school` (and transitively `organization`) record link. Repository queries always filter by the scope param the controller derives from the user's membership.

**Why:** SurrealDB record links are cheap; one DB keeps ops simple; per-row scoping is enforced in the repository layer plus the RBAC guard.

**Alternatives considered:**
- *Database-per-org* — rejected: ops complexity, cost, painful schema migrations.
- *Namespace-per-org in Surreal* — rejected: prevents cross-org reporting and complicates the connection pool.

### Decision 5: Recurrence stored as RFC 5545 RRULE string; sessions materialized eagerly into `class_sessions`

Class templates carry an RRULE (e.g. `FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260601T000000Z`). When a template is created or edited, the service expands the RRULE for the next 90 days and writes/updates rows in `class_sessions`. A nightly cron task (`extend_session_horizon`) extends the horizon for active templates.

**Why:** Materialized sessions make calendar reads, conflict checks, and bookings simple SELECTs. RRULE is the standard. 90-day horizon balances DB size vs. lookahead.

**Alternatives considered:**
- *Compute sessions on read* — rejected: makes booking/attendance/conflict logic awkward (no stable ID per occurrence).
- *Custom recurrence DSL* — rejected: RRULE is well-supported (`rrule` npm package, ~25 KB) and survives import/export.

**Library:** [`rrule`](https://www.npmjs.com/package/rrule) (MIT, Bun-compatible).

### Decision 6: Conflict prevention is service-layer, not DB-constraint

Room and instructor conflicts are detected in the service layer before insert/update. The check is a single SurrealDB query: `SELECT * FROM class_sessions WHERE status = 'scheduled' AND room = $room AND starts_at < $ends_at AND ends_at > $starts_at`.

**Why:** SurrealDB lacks general-purpose exclusion constraints; doing it in code keeps the rule explicit and lets us return a structured `ConflictError` with the conflicting session ID.

**Risk:** TOCTOU race. Mitigation: SurrealDB transactions wrap the check + insert. If a race still occurs, the second insert fails on a follow-up integrity check at session-confirmation time.

### Decision 7: Booking is a state machine with eligibility check

Status transitions: `pending → confirmed | waitlisted | cancelled`; `confirmed → cancelled | attended | no_show`; `waitlisted → confirmed | cancelled` (when capacity opens).

Eligibility check (in this order):
1. Session not cancelled.
2. Session in the future (or within the booking-deadline grace).
3. Student has membership covering this class kind, OR an active class pack with credits, OR has paid drop-in (placeholder ok in MVP).
4. Capacity available → `confirmed`. If full and `waitlist_enabled` → `waitlisted`. Else reject.
5. On confirm via membership: no credit consumed. On confirm via pack: deduct one credit (atomic via transaction, recorded in `credit_transactions`).

Cancellation refunds a pack credit if cancelled before `cancellation_hours`; otherwise the credit is forfeit.

### Decision 8: Notifications are event-driven via Iggy + a single consumer

Domain features publish events (`enrollment.confirmed`, `enrollment.waitlisted`, `enrollment.cancelled`, `session.cancelled`, `session.rescheduled`, `payment.recorded`, `membership.expiring`, `membership.expired`). A consumer (`elykit add-consumer` for these features) handles each event by composing a React Email template and sending via nodemailer.

**Why:** Decouples write paths from email I/O, makes failures retryable, keeps the controller fast. Iggy is already wired in elykit infra.

**Email templates** live under `src/notifications/templates/` (React Email components). The notification feature stores a row per send for audit/inspection (status, error, sent_at).

**Fallback:** if `IGGY_ENABLED=false` (already supported), the controller calls the consumer handler inline as a last resort. Capture this in an env-aware `dispatchNotification(...)` helper in `src/shared/notify.ts`.

### Decision 9: Frontend stack — Vite + React + TanStack Router + TanStack Query + shadcn/ui + FullCalendar

| Concern | Choice | Why |
|---|---|---|
| Routing | TanStack Router (file-based) | Type-safe, code-splitting, search-params as state |
| Data | TanStack Query | Cache + invalidation; pairs with REST |
| UI | shadcn/ui + Tailwind | Already aligned with `components.json` in `studio-manager-front/`; no runtime UI library; copy-paste components |
| Forms | React Hook Form + Zod | Type-safe forms, server-mirrorable schemas |
| Calendar | FullCalendar React | Battle-tested day/week/month views with drag/drop; covers MVP needs |
| Auth | PASETO token in `localStorage` + axios interceptor | Simple; secure-cookie upgrade is a later change |
| Date | `date-fns` + `date-fns-tz` | Light, tree-shakeable |

**Alternatives considered:**
- *Next.js* — rejected: SSR not needed for back-office MVP; would force a server runtime change.
- *Material UI / Mantine* — rejected: shadcn/ui is already presupposed by `components.json`.
- *React Big Calendar* — considered; FullCalendar wins on features/maturity for scheduling.

### Decision 10: Money in cents, dates in ISO-8601, IDs without table prefix in URLs

- All currency stored as integer cents in the smallest unit; never as floats.
- Datetimes are SurrealDB `datetime` (ISO-8601 UTC). Display tz comes from school settings.
- URLs use `:id` without the table prefix (`/students/abc123` not `/students/user:abc123`); the repository layer prepends the table via the elykit `rid()` helper.
- Soft-delete is **not** used in MVP (status flags + cascading filters are enough). Full deletes are blocked at the service layer for entities with downstream references; instead, set `active = false` or `status = cancelled`.

### Decision 14: Instructor & student context lives on the `member_of_school` edge, not in separate tables (Phase 3 revision)

Original design had `instructor_profiles` (1:1 with user, carrying bio/styles/levels) and `student_profiles` (per-user-per-school, carrying tags/notes/active/dance_role). Adopted during Phase 3 on user guidance: *"instructor-profiles and student-profiles are just regular profiles. They create their account the same way."*

Everyone creates their account identically: Firebase sign-up → `POST /users` → verify email → `PUT /me/profile`. What makes someone an "instructor at School X" or a "student at School X" is the `member_of_school` edge between their profile and that school. The edge carries the specialized fields:

| Field | Applies when | Purpose |
|---|---|---|
| `role` | always | `owner` / `manager` / `receptionist` / `instructor` / `student` |
| `is_instructor` | any role | Marks that this member also teaches (orthogonal to role — an `owner` can also teach). Auto-set to true when `role='instructor'`. |
| `notes` | any | Admin scratchpad per member |
| `biography`, `dance_styles`, `levels`, `social_links` | `is_instructor=true` | Instructor display data |
| `active`, `tags`, `student_dance_role` | `role='student'` | Student roster fields |

**Why:** The original design treated instructor-profiles and student-profiles as distinct entity types, which implied distinct sign-up flows and separate CRUD surfaces. In reality there is one account type (a `profiles` row linked 1:1 to a `users` row), and the "what they do at this school" is a membership facet. Collapsing to one edge simplifies:
- Sign-up flow (one path, no branching by role).
- Data model (one membership row per profile-school pair).
- Permissions (ReBAC already reads the edge; no new object types).
- Frontend (one "my profile" page, not three).

**Cross-field invariants (enforced in the service layer):**
- `role='student'` must not carry `is_instructor=true` (MVP; see Phase 3 conversation on multi-facet memberships for future work).
- `role='instructor'` auto-sets `is_instructor=true` when the caller didn't specify.

**Implication for Phase 3 tasks:**
- Dropped elykit `generate` for `instructor-profiles` and `student-profiles`.
- Extended `member_of_school` schema + types + service + repository with the specialized fields.
- Rewrote the auto-generated `memberOfSchoolController` (previously unmounted) with business routes: `/schools/:id/members`, `/staff`, `/instructors`, `/students`, self-register, set-role, instructor-details, student-details, remove-member. Mounted it in app.ts.
- Extended `staff-invitations` to accept `role='student'` so admins can invite students via the same token flow as staff.

### Decision 13: `users` is the auth shadow; `profiles` is the business identity — nothing else links to `users`

Adopted during Phase 2 implementation on direct user guidance: *"user record is a technical data for auth. Never return it to the front. It is referenced by profile. All the rest of data is only linked to the profile model."*

Concretely:
- `users` table: stores only `email`, `uid` (Firebase UID), `email_verified`, timestamps. Never serialized in any response body.
- `POST /users` returns `{ ok: true, emailVerified: boolean }` only — the user row itself is not exposed. The admin CRUD routes (`GET /users`, `GET /users/:id`, `PATCH /users/:id`, `DELETE /users/:id`) are removed.
- `profiles` 1:1 with users (unique index on `profiles.user`). Every domain entity (memberships, invitations, ownership, audit actor, enrollments, attendance, payments, etc.) links to a profile, never a user.
- The chain per request: `Firebase token.sub` → users row (by `uid`) → profiles row (by `user` link) → memberships/ownership. `rbac.resolveProfileId(authUser)` does the chain; `rbac.hasRole(...)` and `requireRole(...)` use it internally.
- `shared/identity.ts` provides `requireProfileId(ctx)` which throws `ProfileRequiredError` (403 `PROFILE_REQUIRED`) when no profile exists yet — use in every controller that writes data owned by a profile.
- Relations: `member_of_org` is `profiles → organizations`, `member_of_school` is `profiles → schools`. `staff-invitations.invited_by` is `record<profiles>`. Same for every later relation introduced in Phases 3-10 (teaches, leads, enrollments.student/booked_by, attendances.student/marked_by, memberships.student, class_packs.student, invoices.student, payments.recorded_by, audit_logs.actor).

**Why:** Prevents user records from leaking into business responses; forces a clean separation between "how we authenticate" (Firebase + auth shadow) and "who owns things in the domain" (profile). Also means the auth provider can be swapped in the future (Firebase → something else) without touching any domain table.

**Implication for frontend:** No route ever returns a user record. After `POST /users` returns `{ok, emailVerified}`, the frontend works exclusively against `GET/PUT /me/profile`, `GET /me/organizations`, and downstream endpoints. The frontend never stores or displays the internal user id.

### Decision 12: elykit naming convention — snake_case tables, kebab-case feature dirs (where CLI forces it), plural record links

The elykit CLI constrains feature names to `[a-z0-9-]+` (rejects underscores). But SurrealDB treats hyphens as the subtraction operator in DDL, so a table literally named `staff-invitations` would require backticks everywhere and creates friction. **Resolution: the SurrealDB table name is always snake_case; the elykit feature-directory name can be snake_case too (preferred) or kebab-case only when the CLI forces it.**

Concretely:

1. **Prefer single-word or snake_case feature dirs.** Most features fit: `users`, `profiles`, `organizations`, `schools`, `locations`, `rooms`. The CLI accepts single words. For multi-word features, pass the feature name as kebab-case at generation (`staff-invitations`), then **rename the directory to snake_case** (`staff_invitations`) and update the `STAFFINVITATION_TABLE` constant + schema to snake_case. Snake_case matches relations (`member_of_org`, `member_of_school`) and yields clean DDL without backticks.
2. **Table names in `schema.surql` are always snake_case bare identifiers.** No backticks, no hyphens. If the generator emitted hyphens, patch the schema post-scaffold.
3. **The `*_TABLE` constant in `types.ts` matches the schema.** Queries using `type::table($table)` receive the snake_case string.
4. **Field record links always reference the actual table name.** Always spell the related feature in its plural/snake_case form in the `--fields` spec: `user:record:users:required`, not `user:record:user:required`. The `<field>:record:<table>:required` pattern.
5. **Relations can use snake_case directly** (`elykit add-relation -n member_of_org` was accepted by the CLI). No rename needed.

**Post-scaffold checklist after each `elykit generate`:**
- If the feature dir is hyphenated, rename to snake_case: `mv src/features/foo-bar src/features/foo_bar` + update `.elykitrc.json` + update `app.ts` import + rewrite the table constant in `types.ts` + rewrite `schema.surql` to use the snake_case identifier (no backticks).
- Re-typecheck to catch any stale imports.
- Verify the event stream/topic names in `events.ts` also match snake_case (consistency with the table).

**Record of features that went through this rename:** `staff_invitations` (was `staff-invitations` for one session before being renamed per user direction). Future multi-word features in Phases 4-10 (`class_templates`, `class_sessions`, `pricing_plans`, `class_packs`, `credit_transactions`, `invoice_lines`, `audit_logs`) should be generated as `class-templates`, etc., then immediately renamed.

This is captured here so every later phase reads it before running `elykit generate`. The entity-mapping table earlier in this design uses the final snake_case names — translate to kebab-case at generation time, then rename.

### Decision 11: Audit logging via a thin `auditService.record(...)` call, not a hook

Each sensitive action (role change, payment update, class cancellation, manual enrollment, settings change) calls `auditService.record({ action, target_kind, target_id, details, scope })` immediately after the mutation. We do NOT auto-derive audit entries from event handlers.

**Why:** Explicit calls are easier to read in a code review than a magic hook. Five callsites is manageable; we accept the redundancy.

## Risks / Trade-offs

- **[Risk] Scope explosion (15 capabilities, ~25 entities, frontend + backend):** The largest single change in the project's history.
  → **Mitigation:** Strict adherence to MVP exclusions (proposal). Phased delivery in [tasks.md](tasks.md). Each phase ends with a smoke test against the running stack.

- **[Risk] RRULE expansion bug produces wrong sessions:** A miscalculated UNTIL or BYDAY could publish a wrong schedule.
  → **Mitigation:** Wrap the `rrule` library calls in a `scheduling.expandTemplate(template, horizon)` helper with unit tests against fixed-clock fixtures. Surface generated session count back to the user on template create.

- **[Risk] TOCTOU race in conflict detection or capacity check:** Two concurrent bookings might both pass capacity check.
  → **Mitigation:** SurrealDB transaction wrapping check + insert. If the rare race happens, second writer's session-confirmation step detects the duplicate and returns `ConflictError`; user is notified and re-prompted.

- **[Risk] Email delivery failures silently lose user-facing notifications:** nodemailer failure means a student never sees their booking confirmation.
  → **Mitigation:** `notifications` table records `status='failed'` plus the error. Cron task `retry_failed_notifications` retries up to 3× with backoff. Dashboard shows count of failed notifications in the last 24h.

- **[Risk] RBAC guard bypass via missing scope param:** A controller forgets to pass `schoolId` to `requireRole`.
  → **Mitigation:** Default behaviour of `requireRole` when `scope` is empty is **deny**. Lint test (small custom AST check) verifies every authenticated route declares a scope.

- **[Risk] Frontend-backend type drift:** REST contract changes silently break the UI.
  → **Mitigation:** Generate a TypeScript client from the Swagger spec on each backend build (`bun run gen:client`); commit the generated file; CI fails if regenerated client differs from committed.

- **[Trade-off] No CSV export in MVP:** Some users will want it on day one. Acceptable per the explicit MVP exclusion. First post-MVP change.

- **[Trade-off] Couple-dance role balancing absent:** Acceptable per MVP scope. The `dance_role` field on profiles + enrollments is reserved so a later change can add the balancing logic without a schema migration.

- **[Trade-off] Stateless logout (no token revocation):** A leaked token stays valid until expiry. Acceptable for MVP. A `revoked_tokens` table is a clean later addition.

## Migration Plan

This is a greenfield change; "migration" is really "phased build-out". Each phase is independently shippable.

1. **Phase 0 — RBAC/scope/scheduling primitives** (`src/shared/rbac.ts`, `src/shared/scope.ts`, `src/shared/scheduling.ts`, `src/shared/notify.ts`). No elykit work — these are shared utilities.
2. **Phase 1 — Account & onboarding** — `profiles` feature; modify `users` for email/password; sign-up/login/reset flows; frontend auth shell; onboarding wizard.
3. **Phase 2 — Org, school, locations, rooms** — features + relations; settings UIs.
4. **Phase 3 — Staff, instructors, students** — staff invitations, role assignment, instructor profile, student profile, search.
5. **Phase 4 — Class catalog & scheduling** — class_templates, class_sessions, recurrence expansion, conflict detection, calendar view.
6. **Phase 5 — Pricing & memberships** — pricing_plans, memberships, class_packs, credit_transactions.
7. **Phase 6 — Enrollment & booking** — enrollments feature, eligibility check, waitlist, cancellation.
8. **Phase 7 — Attendance** — attendances feature, roster view, tablet-friendly check-in.
9. **Phase 8 — Payments & invoicing** — invoices, invoice_lines, payments; manual payment flow.
10. **Phase 9 — Notifications** — consumer + React Email templates; emit events from Phases 6/7/8.
11. **Phase 10 — Dashboard & audit log** — dashboard reads + audit log writes.

**Rollback:** Feature flags are intentionally NOT used (no deployment story yet). Rollback at any phase = `git revert`.

## Open Questions

- **Question:** Tax behaviour — is VAT inclusive or exclusive of `unit_price_cents`?
  **Tentative answer:** Exclusive in storage (`subtotal_cents` + `tax_cents` = `total_cents`). Each pricing_plan can carry an optional `tax_rate_basis_points`. Defer until a finance-aware change.
- **Question:** What is the canonical "active student" definition for the dashboard?
  **Tentative answer:** A student with at least one `confirmed` enrollment in the last 30 days OR an active membership/pack. Verify with the user during Phase 10.
- **Question:** Should we hash passwords with `argon2` or `bcrypt`?
  **Tentative answer:** `argon2id` via the `argon2` Bun-compatible package (memory-hard, current best practice). Falls back to `bcrypt` if Bun compatibility issues arise.
- **Question:** How much of the full-vision RBAC (assistant_instructor, finance_viewer) should be "reserved" in the schema now?
  **Tentative answer:** None. The `role` field is a free-form string at the DB layer; adding a new role later is a no-op schema-wise. Only the `requireRole` guard's union type changes.
