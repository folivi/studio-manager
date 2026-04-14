## 1. Frontend scaffold + auth + onboarding (carried over from bootstrap Phase 1)

- [x] 1.1 Scaffold `studio-manager-front`: install `firebase`, `@tanstack/react-router`, `@tanstack/react-query`, `react-hook-form`, `zod`, `@hookform/resolvers`, `tailwindcss`, `@fullcalendar/react` (+ daygrid/timegrid/interaction plugins), `date-fns`, `axios`, `@tanstack/react-virtual`. Initialize shadcn/ui via `bunx shadcn@latest init` (the `components.json` is already present).
- [x] 1.2 Add `src/lib/firebase.ts` (Firebase app init from `VITE_FIREBASE_*` env vars + `getAuth`), `src/lib/api.ts` (axios with interceptor that fetches the current Firebase ID token via `auth.currentUser.getIdToken()`), `src/lib/session.ts` (`useFirebaseUser()` hook subscribing to `onAuthStateChanged`).
- [x] 1.3 Build pages `/auth/signup`, `/auth/login`, `/auth/forgot` (calls `sendPasswordResetEmail`), `/auth/reset` (consumes Firebase oobCode); shadcn `<Form>`/`<Input>`/`<Button>` throughout.
- [x] 1.4 On successful Firebase sign-up: call `POST /users` (with the ID token); show `/onboarding/verify-email` until `firebaseUser.emailVerified`. Build the onboarding shell — `/onboarding/profile` (calls `PUT /me/profile` with only `first_name` + `last_name`; do NOT include `dance_role` or any other optional profile fields), `/onboarding/organization`, `/onboarding/school`. `<OnboardingGuard>` route guard that redirects per the `account-and-onboarding` spec scenarios.
- [x] 1.5 `studio-manager-front/.env.example` lists `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_API_URL`. `studio-manager-front/README.md` walks through "create a Firebase project + enable email/password" in 5 steps.

## 2. Back-office pages (carried over from bootstrap phases 2–10)

- [ ] 2.1 Phase 2 pages: `OrgSettingsPage`, `SchoolSettingsPage`, `LocationsPage`, `RoomsPage`, `InvitationsPage` (CRUD with shadcn `<Table>` and modal forms).
- [ ] 2.2 Phase 3 pages: `StaffPage` (list + invite + role edit), `StudentsPage` (search + create + deactivate), `StudentDetailPage`, `InstructorDetailsPage` (self-serve).
- [ ] 2.3 Phase 4 pages: FullCalendar React integration; `SchedulePage` with day/week/month + filter sidebar + session detail drawer; `ClassTemplatesPage` with RRULE preset picker.
- [ ] 2.4 Phase 5 pages: `PricingPlansPage`, `IssueMembershipModal`, `IssueClassPackModal`, student-detail panels for active membership/pack.
- [ ] 2.5 Phase 6 pages: student "Book" button on session drawer with pricing-source picker; staff "Book on behalf of student" form; "My bookings" page.
- [ ] 2.6 Phase 7 pages: `RosterPage` for instructors — large tap targets (44px+), present/absent/late/no_show toggle group per row, optimistic update with revert on failure. Tablet form factor. Long rosters virtualized with `@tanstack/react-virtual`.
- [ ] 2.7 Phase 8 pages: `PaymentsPage` (search + record-payment modal), `InvoicesPage`, "Pay invoice" action that opens the record-payment modal pre-filled.
- [ ] 2.8 Phase 9 pages: notification preferences toggle on the profile page (writes `profiles.notifications_opt_out`).
- [ ] 2.9 Phase 10 pages: `DashboardPage` (shadcn Cards), `AuditLogPage` (filter form + table).

## 3. Cross-stack smoke walkthroughs (carried over from every bootstrap phase)

- [ ] 3.1 Stand up the local stack: `docker compose up -d` (Surreal + MinIO + Iggy), Firebase project with email/password enabled and the founding admin's `is_platform_admin=true`, SMTP creds wired to a sandbox like Mailtrap, `bun run consumer` running.
- [ ] 3.2 Create `studio-manager-front/SMOKES.md` and populate one section per bootstrap phase plus a final full-system walkthrough.
- [ ] 3.3 Phase 1 smoke: sign up → verify email → complete profile → see redirect to `/onboarding/organization`. Run `bun typecheck` in both workspaces. Run `bun migrate` against the local SurrealDB.
- [ ] 3.4 Phase 2 smoke: create org → create school → create location → create room → invite staff → accept in another session. Verify `member_of_org` and `member_of_school` rows exist with `role='owner'`.
- [ ] 3.5 Phase 3 smoke: invite staff + student, accept in another session, verify `member_of_school` rows; self-register a student at an open-enrollment school.
- [ ] 3.6 Phase 4 smoke: create a weekly recurring template → N sessions in calendar → cancel one → verify event published → room conflict rejection.
- [ ] 3.7 Phase 5 smoke: create plans of each kind → issue membership → issue pack → consume credits → verify ledger entries → verify expiry sweep flips status.
- [ ] 3.8 Phase 6 smoke: book via membership → confirmed; book past capacity with waitlist on → waitlisted; cancel before deadline → credit refunded + waitlisted student promoted; cancel after deadline → no refund.
- [ ] 3.9 Phase 7 smoke: book 3 students → mark 1 present, 1 late, 1 no_show via bulk → verify each enrollment status reflects the mapping.
- [ ] 3.10 Phase 8 smoke: issue a membership → unpaid invoice appears → record cash payment for full amount → invoice flips to `paid`; record half amount → flips to `partially_paid`.
- [ ] 3.11 Phase 9 smoke: book a class → verify `notifications` row with `status='sent'`. Cancel a session → verify each enrolled student gets a cancelled-email row. Record a payment → verify receipt row.
- [ ] 3.12 Phase 10 smoke: dashboard cards populated with realistic numbers after running phases 1-9 happy-path. Audit log shows role changes, payments, cancellations, manual enrollments.
- [ ] 3.13 Phase 11 (full-system) smoke: sign up → onboarding → create staff/instructor/student → create template → schedule appears → student books → instructor marks attendance → receptionist records payment → dashboard reflects activity → audit log shows actions.

## 4. Validation + archive

- [ ] 4.1 `bun typecheck` passes in `studio-manager-front`.
- [ ] 4.2 All 11 smoke walkthroughs pass without reopening any implementation task.
- [ ] 4.3 `openspec validate add-mvp-frontend-shell` resolves clean.
- [ ] 4.4 After human review, run `/opsx:archive add-mvp-frontend-shell` to promote `frontend-shell` into `openspec/specs/`.
