## Why

The `bootstrap-dance-school-mvp` change shipped a complete backend (HTTP surface, ReBAC, auth, events, notifications, audit, cron) but every frontend task and every end-to-end smoke test was deferred inline because (a) the frontend workspace existed only as a bare Vite shell and (b) no real SurrealDB / Firebase / Iggy stack was wired up during that change. Bootstrap is otherwise complete and ready to archive — we want to land its 15 capability specs into `openspec/specs/` and unblock follow-up changes (notably `add-platform-subscription-plans`) without dragging the deferred work along.

This change carves out that deferred work into one delivery vehicle: build the React frontend that sits on top of the bootstrap backend, and run the cross-stack smoke walkthroughs that prove the system works end-to-end on a live local environment.

## What Changes

- **Frontend shell**: scaffold `studio-manager-front` with Firebase Web SDK, TanStack Router, TanStack Query, React Hook Form, Zod, Tailwind + shadcn/ui, `date-fns`, `axios`. Establish the auth context (`useFirebaseUser` hook + axios bearer interceptor). Build the auth pages (`/auth/signup`, `/auth/login`, `/auth/forgot`, `/auth/reset`) and the onboarding flow (`/onboarding/verify-email`, `/onboarding/profile`, `/onboarding/organization`, `/onboarding/school`) with a route guard that respects the `account-and-onboarding` capability scenarios.
- **Per-feature pages** delivering the back-office UX that the bootstrap backend already supports: `OrgSettingsPage`, `SchoolSettingsPage`, `LocationsPage`, `RoomsPage`, `InvitationsPage`, `StaffPage`, `StudentsPage`, `StudentDetailPage`, `InstructorDetailsPage`, `SchedulePage` (FullCalendar-React with day/week/month + filter sidebar + session detail drawer), `ClassTemplatesPage` with RRULE preset picker, `PricingPlansPage`, `IssueMembershipModal`, `IssueClassPackModal`, `RosterPage` (instructor-facing, tablet-first attendance with 44px+ tap targets and optimistic updates), `PaymentsPage`, `InvoicesPage`, `DashboardPage`, `AuditLogPage`, plus a notification preferences toggle on the profile page.
- **End-to-end smoke walkthroughs** against a real local stack (SurrealDB + Firebase project + Iggy + the consumer process), one per phase, plus a single full-system walkthrough covering sign-up → onboarding → catalog → booking → attendance → payment → notification → dashboard → audit log.

## Capabilities

### New Capabilities
- `frontend-shell`: defines the React SPA's structural contract — the routing tree, the auth/onboarding guard, the API client + Firebase token wiring, and the per-feature page set the back-office requires. (The backend HTTP surface is already specified by the bootstrap capabilities; this spec only describes the shell that consumes them.)

### Modified Capabilities
- *(none — all behavior beyond the new `frontend-shell` capability is already covered by the bootstrap specs)*

## Impact

- **Workspace**: `studio-manager-front/` gains real source — `src/lib/firebase.ts`, `src/lib/api.ts`, `src/lib/session.ts`, the routing tree under `src/routes/`, page components under `src/pages/`, shared UI primitives via shadcn under `src/components/ui/`.
- **New deps in `studio-manager-front`**: `firebase`, `@tanstack/react-router`, `@tanstack/react-query`, `react-hook-form`, `zod`, `axios`, `tailwindcss`, `@fullcalendar/react`, `date-fns`, plus the shadcn primitives initialized via `bunx shadcn@latest init`.
- **Env vars (frontend)**: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_API_URL`. `studio-manager-front/.env.example` documents them.
- **No backend changes**: this change does not touch `studio-manager-api` source. If the smoke walkthroughs surface backend bugs, those land as one-line fix tasks here, not as new requirements.
- **Operational prerequisite**: a runnable local stack — `docker compose up` (Surreal + MinIO + Iggy), a Firebase project with email/password enabled, `SMTP_*` configured for notification smokes, and `bun run consumer` running for event-driven tests.
- **Out of scope**: native mobile app, marketing site, role-aware UI for student-self-service flows beyond what bootstrap requires (book class, view bookings, view membership status). Those land in follow-up changes once the back-office shell is proven.
