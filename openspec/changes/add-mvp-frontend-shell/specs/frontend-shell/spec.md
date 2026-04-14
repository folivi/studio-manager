## ADDED Requirements

### Requirement: SPA bootstraps with Firebase auth and a typed router

The system SHALL boot as a Vite + React SPA whose top-level provider tree exposes (a) the Firebase auth state via a React context, (b) a TanStack Query client, and (c) a TanStack Router instance with a typed file-based route tree.

#### Scenario: Firebase auth state is accessible everywhere
- **WHEN** any descendant component calls `useFirebaseUser()`
- **THEN** the system SHALL return `{ user: User | null, loading: boolean }` reflecting the latest `onAuthStateChanged` event from Firebase, with `loading=true` only on the initial subscription wait

#### Scenario: API requests carry a fresh Firebase ID token
- **WHEN** any frontend code calls a function in `src/lib/api.ts`
- **THEN** the underlying axios request SHALL include `Authorization: Bearer <token>` where `<token>` is the result of `auth.currentUser.getIdToken()` — which Firebase auto-refreshes when within 5 minutes of expiry

#### Scenario: Unauthenticated requests have no Authorization header
- **WHEN** the axios interceptor runs while `auth.currentUser` is null (signup/login pages)
- **THEN** the request SHALL be sent without an `Authorization` header — it is up to the calling page to only invoke endpoints that don't require auth

### Requirement: Onboarding guard enforces the account-and-onboarding cascade

Every authenticated route SHALL be wrapped in an `<OnboardingGuard>` that mirrors the `account-and-onboarding` capability's redirect rules.

#### Scenario: Unauthenticated user hits a guarded route
- **WHEN** an unauthenticated browser visits any path other than `/auth/*`
- **THEN** the guard SHALL redirect to `/auth/login` and preserve the requested path as a `?redirect=` query param so the user lands back on it after login

#### Scenario: Authenticated but unverified user
- **WHEN** `firebaseUser` exists but `firebaseUser.emailVerified === false`
- **THEN** the guard SHALL redirect to `/onboarding/verify-email` regardless of the requested path

#### Scenario: Verified user without a profile
- **WHEN** `firebaseUser.emailVerified === true` AND `GET /me/profile` returns 404 `PROFILE_NOT_FOUND`
- **THEN** the guard SHALL redirect to `/onboarding/profile`

#### Scenario: Profiled user without an organization
- **WHEN** the user has a profile AND `GET /me/organizations` returns an empty array
- **THEN** the guard SHALL redirect to `/onboarding/organization`

#### Scenario: Org-member without a school
- **WHEN** the user is a member of at least one organization that owns zero schools
- **THEN** the guard SHALL redirect to `/onboarding/school` for that organization

#### Scenario: Fully onboarded user
- **WHEN** all preconditions pass
- **THEN** the guard SHALL render the requested route

### Requirement: Auth pages cover the Firebase email/password flow

The system SHALL ship four public auth pages: `/auth/signup`, `/auth/login`, `/auth/forgot`, `/auth/reset`.

#### Scenario: Sign-up creates the Firebase user and the API shadow row
- **WHEN** the user submits the sign-up form with email + password
- **THEN** the page SHALL call `createUserWithEmailAndPassword`, wait for `firebaseUser` to populate, call `POST /users` with the new ID token to create the API shadow row, trigger `sendEmailVerification`, and redirect to `/onboarding/verify-email`

#### Scenario: Login uses Firebase, then hands off to the guard
- **WHEN** the user submits the login form with email + password
- **THEN** the page SHALL call `signInWithEmailAndPassword`, then redirect to either `?redirect=<path>` if present or `/` so the `<OnboardingGuard>` can decide where to go next

#### Scenario: Forgot-password sends the Firebase reset email
- **WHEN** the user submits an email on `/auth/forgot`
- **THEN** the page SHALL call `sendPasswordResetEmail` and display a confirmation message regardless of whether the email exists (no user enumeration)

#### Scenario: Reset page consumes the oobCode
- **WHEN** the user lands on `/auth/reset?oobCode=<code>` from the Firebase email
- **THEN** the page SHALL call `verifyPasswordResetCode` followed by `confirmPasswordReset` with the user's new password, then redirect to `/auth/login`

### Requirement: Back-office page set covers the MVP capabilities

The system SHALL ship one page (or grouped page) per back-office capability the bootstrap backend exposes, accessed through a primary navigation that is visible to fully-onboarded users.

#### Scenario: Pages render against a fresh dataset
- **WHEN** an owner with one school and zero domain data navigates to each top-level page
- **THEN** each of `OrgSettingsPage`, `SchoolSettingsPage`, `LocationsPage`, `RoomsPage`, `InvitationsPage`, `StaffPage`, `StudentsPage`, `SchedulePage`, `ClassTemplatesPage`, `PricingPlansPage`, `PaymentsPage`, `InvoicesPage`, `DashboardPage`, `AuditLogPage` SHALL render without throwing, with an empty-state component prompting the user to create the first row

#### Scenario: Pages CRUD via the bootstrap REST surface
- **WHEN** the user creates / edits / deletes a row from any back-office page
- **THEN** the page SHALL invoke the corresponding bootstrap endpoint via `src/lib/api.ts`, optimistically update the TanStack Query cache, and roll back on a non-2xx response surfacing the server's `error`/`code` to a `<Toast>`

### Requirement: Attendance roster is tablet-first

`RosterPage` SHALL be optimized for tablet input by an instructor.

#### Scenario: Tap targets large enough for a finger
- **WHEN** the page renders the per-student attendance row
- **THEN** every interactive control (status toggle, notes input) SHALL be at least 44px in its smallest dimension

#### Scenario: Optimistic updates with rollback
- **WHEN** the instructor taps a status (`present` / `absent` / `late` / `no_show`)
- **THEN** the page SHALL update the row's UI immediately, fire the `PATCH /class-sessions/:id/attendance/:studentId` mutation in the background, and revert to the previous state with a toast on failure

#### Scenario: Long rosters are virtualized
- **WHEN** a session has more than 80 enrolled students
- **THEN** the roster list SHALL be rendered through `@tanstack/react-virtual` so scrolling stays at 60fps on a mid-range iPad

### Requirement: Calendar uses FullCalendar with day/week/month views

`SchedulePage` SHALL provide day, week, and month views over `class_sessions` with filter controls for school, location, room, instructor, style, and level.

#### Scenario: Date range drives the query
- **WHEN** the user changes the calendar's date range (via FullCalendar's `datesSet`)
- **THEN** the page SHALL re-query `GET /class-sessions?from=<start>&to=<end>` with the active filters, and display each session at its `starts_at` in the user's local timezone

#### Scenario: Click a session opens the detail drawer
- **WHEN** the user clicks a session
- **THEN** the page SHALL open a `<Sheet>` containing the session details (title, instructor, room, capacity, confirmed enrollments) plus actions for cancel / reschedule (gated on the user's permissions per the bootstrap ReBAC catalog)

### Requirement: Smoke walkthroughs prove the cross-stack contract

The system SHALL ship `studio-manager-front/SMOKES.md` containing one walkthrough per phase plus a single full-system walkthrough, each consisting of an ordered checklist a human can run against a live local stack.

#### Scenario: Walkthroughs cover every bootstrap phase
- **WHEN** the file is read
- **THEN** it SHALL contain a section per bootstrap phase (1 through 10) with explicit click-by-click steps and assertions, plus a final "Phase 11" section walking the full sign-up → onboarding → catalog → booking → attendance → payment → notification → dashboard → audit log path

#### Scenario: Walkthroughs gate the change archive
- **WHEN** any walkthrough fails during the apply phase
- **THEN** the corresponding implementation task in this change SHALL be reopened — the change SHALL NOT archive with red smokes
