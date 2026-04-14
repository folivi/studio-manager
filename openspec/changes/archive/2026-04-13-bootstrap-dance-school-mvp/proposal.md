## Why

The `studio-manager` repository is greenfield: backend (`studio-manager-api`) has a single elykit-scaffolded `users` feature; frontend (`studio-manager-front`) is an empty Vite/React shell. The product goal is a **dance school management platform** that lets owners, managers, instructors, receptionists, and students run a school's day-to-day operations (schedule, students, classes, attendance, basic sales) from a single tool — replacing spreadsheets and fragmented systems.

We propose to land the **MVP scope** described in the user's prompt — explicitly excluding accounting, payroll, marketing automation, website builder, advanced analytics, complex couple-balancing, festival management, marketplace, deep multi-tenant enterprise complexity, native back-office mobile app, and multi-country legal invoicing. The full vision (roles like `assistant_instructor`/`finance_viewer`, instructor availability, partner/role-balancing booking, GraphQL, SMS/push, exports, etc.) is captured here as **non-goals for this change** so the boundary is unambiguous; subsequent OpenSpec changes will lift specific exclusions when needed.

This change is the foundation that every later product feature builds on — schema, RBAC, scheduling primitives, booking flow, and the frontend admin/student shells.

## What Changes

- Establish 15 backend capabilities in `studio-manager-api/`, each scaffolded via the elykit CLI per the [elykit-codegen-workflow](../../specs/elykit-codegen-workflow/spec.md) policy. Each capability becomes an elykit feature (or relation) plus business-logic fill-in.
- Add a frontend admin shell + student shell in `studio-manager-front/` covering the MVP user flows (onboarding, schedule, roster, attendance, students, payments, dashboard).
- Use **Firebase Authentication** for sign-up, login, password reset, and email verification. The frontend uses the Firebase Web SDK directly; the backend trusts Firebase ID tokens via `requireFirebaseAuth`. The existing `users` feature stays as a shadow row keyed by Firebase UID — `POST /users` (idempotent) creates the shadow row on first call and triggers a verification-email send. A `requireVerifiedEmail` middleware gates every onboarding/back-office route.
- Add **role-based authorization** scoped per organization and per school (RBAC primitives shared across capabilities).
- Add **transactional email** infrastructure (booking confirmation, schedule change, cancellation, payment confirmation, membership expiry alert) using `nodemailer` (already in `package.json`) + React Email templates.
- Add a **basic audit log** for role changes, payment updates, class cancellations, manual enrollments, and major settings changes.
- The placeholder `/auth/login` (username/password = "secret") in `app.ts` is removed — Firebase handles login client-side, so no `/auth/*` routes live on the backend.

### Non-goals for this change (explicit MVP exclusions)

- Full accounting, payroll, marketing automation, website builder, advanced analytics
- Complex couple-balancing automation (leader/follower balance, partner registration)
- Festival management, marketplace features
- Native mobile app, GraphQL API
- Advanced multi-country legal invoicing
- SMS/push notifications (email only)
- CSV exports and advanced reports beyond the simple dashboard
- Advanced roles (`assistant_instructor`, `finance_viewer`) — MVP roles are `owner`, `manager`, `instructor`, `receptionist`, `student`
- Instructor availability, holiday closures, room temporary closures
- Promo codes, refunds beyond a status flag, partial payments beyond a status flag
- Trial classes flow, walk-in handling, role-aware registration

## Capabilities

### New Capabilities

- `account-and-onboarding`: Firebase-handled sign-up/login/logout/password-reset on the frontend; backend creates a shadow `users` row on first authenticated `POST /users` call, triggers verification-email send via the existing consumer (with inline fallback when Iggy is disabled); profile creation; the linear onboarding flow (account → email-verified → profile → organization → school) gated by `requireVerifiedEmail`.
- `organization-management`: Create org, edit business details (name, VAT, currency, timezone, locale, contact), invite staff by email, accept invitation.
- `school-management`: Create school under an organization, edit school settings (contact, timezone, currency, cancellation rule, enrollment rule, waitlist toggle, booking deadline).
- `locations-and-rooms`: Create locations with address, create rooms with name/capacity/active flag/notes under a location.
- `staff-and-instructor-management`: Assign roles per org and per school, mark staff as instructor, store instructor profile (bio, dance styles, levels, social links, photo).
- `student-management`: Self-register or admin-create students; search; view profile (contact, enrollments, attendance, memberships, packs, payment status); active/inactive flag; basic tags and notes.
- `class-catalog`: Create class templates (title, description, dance style, level, duration, location, room, instructors, capacity, recurrence rule, start/end date, visibility, allowed pricing types).
- `scheduling`: Generate sessions from templates, day/week/month calendar views, filters, edit/cancel single session vs series, manual one-off sessions, room and instructor conflict prevention.
- `enrollment-and-bookings`: Self-booking and staff booking, capacity check, eligibility check (membership/pack/drop-in), waitlist, cancellation, status transitions (pending/confirmed/waitlisted/cancelled/attended/no-show).
- `attendance`: Mark per-session attendance from roster (present/absent/late/no-show), check-in flow optimized for tablet, link to student + session, optionally consume a credit per policy.
- `pricing-and-memberships`: Drop-in price, monthly recurring membership, prepaid class pack, workshop ticket; validity rules; class eligibility; remaining credits; active/inactive state; pack expiration.
- `payments-and-invoicing`: Manual payment recording (card/cash/bank/manual), simple invoice/receipt records, line items, taxes, discounts, totals, status (paid/unpaid/partially-paid/refunded), link to membership/pack/booking/workshop.
- `notifications`: Transactional email (booking confirmation, schedule change, cancellation, payment confirmation, membership expiry, optional reminder) via nodemailer + React Email; per-user opt-in flags; future SMS/push left as extension points.
- `dashboard-and-reports`: Today's classes, today's attendance, active student count, unpaid items, basic revenue indicator, simple class occupancy indicator (no CSV export in MVP).
- `audit-logging`: Append-only log of role changes, payment updates, class cancellations, manual enrollments, and major settings changes; queryable by org/school/actor/date.

### Modified Capabilities

- `elykit-codegen-workflow`: No requirement changes — this change is a *consumer* of that policy, not an amendment to it. (Listed for completeness; no delta spec needed.)

## Impact

- **Backend (`studio-manager-api/`)**:
  - Existing `users` feature **modified** (email/password auth, profile fields appended) — done via `Edit` after the elykit scaffold is in place; no re-generation.
  - ~18 new elykit-generated features and relations covering the MVP entities (`profiles`, `organizations`, `organization_members`, `schools`, `school_members`, `locations`, `rooms`, `instructor_profiles`, `student_profiles`, `class_templates`, `class_sessions`, `enrollments`, `attendances`, `pricing_plans`, `memberships`, `class_packs`, `credit_transactions`, `invoices`, `invoice_lines`, `payments`, `notifications`, `audit_logs`) plus relations between them.
  - New consumer for booking/cancellation/payment events that triggers email sends.
  - New cron task: nightly job to mark expired memberships/packs inactive and surface today's reminders.
  - New shared modules: `src/shared/rbac.ts` (role/permission guards), `src/shared/scope.ts` (org/school scoping helpers), `src/shared/scheduling.ts` (recurrence expansion + conflict detection).
- **Frontend (`studio-manager-front/`)**:
  - Auth shell (sign-up, login, password reset, post-login redirect to onboarding if profile/org/school missing).
  - Admin shell (sidebar with: Dashboard, Schedule, Students, Staff, Classes, Locations, Memberships, Payments, Settings).
  - Student shell (browse schedule, book/cancel, view memberships, view payments, view profile).
  - Calendar component (day/week/month) with conflict highlights.
  - Roster + tablet-friendly attendance view.
- **Dependencies**: `nodemailer`, `@react-email/components`, `react` (already in API workspace), `@elysiajs/swagger` (already present). Frontend will need a date library (e.g. `date-fns`), a calendar component, and a state/data-fetching solution. Dependency choices captured in [design.md](design.md).
- **Schema**: ~22 new SurrealDB tables + relation tables. Migrations are idempotent feature schemas managed by elykit + numbered seed migrations under `scripts/migrations/`.
- **RBAC**: All routes will be protected via `requirePasetoAuth` plus a new `requireRole(...)` guard that consults `organization_members` / `school_members` records for the requesting user.
- **Scope**: This is the largest single change the project will see. Implementation is phased in [tasks.md](tasks.md) so each phase is independently verifiable (sign-up works → onboarding works → schedule works → booking works → attendance works → payments work → notifications work → dashboard works).
- **Risk**: Scope is broad. Mitigation in [design.md](design.md): strict adherence to MVP exclusions, elykit-first code paths to keep boilerplate consistent, and per-phase smoke tests.
