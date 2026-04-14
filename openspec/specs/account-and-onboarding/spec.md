# account-and-onboarding Specification

## Purpose
TBD - created by archiving change bootstrap-dance-school-mvp. Update Purpose after archive.
## Requirements
### Requirement: Frontend handles Firebase email/password sign-up

The system SHALL delegate email/password sign-up, login, logout, and password reset to Firebase Authentication. The frontend uses the Firebase Web SDK directly. The backend SHALL NOT expose `/auth/signup`, `/auth/login`, `/auth/logout`, `/auth/forgot`, or `/auth/reset` endpoints.

#### Scenario: Frontend sign-up
- **WHEN** a new user submits the sign-up form on the frontend
- **THEN** the frontend SHALL call Firebase `createUserWithEmailAndPassword(email, password)` and obtain a Firebase ID token

#### Scenario: Frontend login
- **WHEN** an existing user submits the login form
- **THEN** the frontend SHALL call Firebase `signInWithEmailAndPassword(email, password)` and obtain an ID token

#### Scenario: Frontend password reset
- **WHEN** a user requests a password reset
- **THEN** the frontend SHALL call Firebase `sendPasswordResetEmail(email)` — the reset link, link consumption, and password update happen entirely within Firebase; the backend is not involved

### Requirement: Backend creates a shadow `users` row on first call

After Firebase sign-up, the frontend SHALL call `POST /users` exactly once (per session, idempotent on the backend) with `Authorization: Bearer <firebase-id-token>`. The backend SHALL create or fetch the shadow `users` row keyed by Firebase UID and trigger a verification email send.

#### Scenario: First call creates the shadow row and triggers verification email
- **WHEN** a client calls `POST /users` with a valid Firebase ID token whose UID has no existing `users` row
- **THEN** the system SHALL create a `users` row with `email = token.email`, `uid = token.uid`, `email_verified = false`, publish `users.created`, AND additionally fire-and-forget `sendVerificationEmail(...)` inline when `IGGY_ENABLED=false` so the email is sent in environments without the messaging stack; the response SHALL be the created row

#### Scenario: Subsequent call returns the existing row (idempotent)
- **WHEN** a client calls `POST /users` with a Firebase ID token whose UID already maps to a `users` row
- **THEN** the system SHALL return the existing row and SHALL NOT trigger another verification email send

#### Scenario: Token missing email claim
- **WHEN** a client calls `POST /users` with a token that lacks an `email` claim
- **THEN** the system SHALL return HTTP 400 `TOKEN_MISSING_EMAIL`

### Requirement: Email verification via Firebase oobCode

The system SHALL accept a Firebase oobCode at `POST /users/verify-email` to flip the shadow row's `email_verified` flag to true.

#### Scenario: User clicks verification link
- **WHEN** a client calls `POST /users/verify-email` with a valid Firebase oobCode (sent via the verification email)
- **THEN** the system SHALL apply the oobCode via the Firebase Identity Toolkit REST API, look up the corresponding `users` row by `uid`, set `email_verified = true` if not already verified, and return `{ verified: true }`

#### Scenario: Invalid or expired oobCode
- **WHEN** the oobCode is invalid, expired, or already consumed
- **THEN** the system SHALL return an error with the Firebase error code in the message (e.g. `EXPIRED_OOB_CODE`, `INVALID_OOB_CODE`)

### Requirement: Resend verification email

An authenticated user with an unverified email SHALL be able to request a new verification email.

#### Scenario: Resend while unverified
- **WHEN** an authenticated user calls `POST /users/resend-verification` and their `users` row has `email_verified = false`
- **THEN** the system SHALL publish `users.resendVerification` and additionally fire-and-forget `sendVerificationEmail(...)` inline when `IGGY_ENABLED=false`; the response SHALL be `{ sent: true, alreadyVerified: false }`

#### Scenario: Already verified
- **WHEN** the same call is made by a user whose `email_verified = true`
- **THEN** the system SHALL return `{ sent: false, alreadyVerified: true }` without sending anything

### Requirement: All onboarding/back-office routes require a verified email

The system SHALL enforce a `requireVerifiedEmail` middleware on every onboarding and back-office route. The middleware reads the `email_verified` claim from the Firebase token; the lookup is on the token claim (not the database) since Firebase signs the claim.

#### Scenario: Unverified user blocked
- **WHEN** a client calls any back-office route (e.g. `PUT /me/profile`, `POST /orgs`, `GET /schools/:id/calendar`) with a valid Firebase ID token whose `email_verified` claim is false
- **THEN** the system SHALL return HTTP 403 `EMAIL_NOT_VERIFIED`

#### Scenario: Routes deliberately exempt from the verified-email gate
- **WHEN** a client calls `POST /users`, `POST /users/verify-email`, `POST /users/resend-verification`, or `GET /users/me` with an unverified token
- **THEN** the system SHALL allow the call (these are the routes the user needs to complete or recover from email verification)

#### Scenario: Missing token
- **WHEN** a client calls any back-office route without an `Authorization: Bearer <token>` header, or with an invalid Firebase token
- **THEN** the system SHALL return HTTP 401 `UNAUTHORIZED` (from `requireFirebaseAuth`, before `requireVerifiedEmail` runs)

### Requirement: Profile creation and edit on `/me/profile`

After the user verifies their email, they SHALL be able to read and upsert their own profile via `/me/profile` endpoints.

#### Scenario: Read own profile
- **WHEN** a verified-email user calls `GET /me/profile`
- **THEN** the system SHALL look up the `profiles` row linked to their `users` record; return the row, or HTTP 404 `PROFILE_NOT_FOUND` if no profile exists yet

#### Scenario: Upsert own profile (first time = create)
- **WHEN** a verified-email user calls `PUT /me/profile` with at least `first_name` and `last_name` and no profile exists yet
- **THEN** the system SHALL create the `profiles` row linked to the user (`user = users:${id}`), persist all supplied optional fields (`display_name`, `phone`, `language`, `photo_url`, `dance_role`, `notifications_opt_out`), and return the row

#### Scenario: Upsert own profile (subsequent = patch)
- **WHEN** a verified-email user calls `PUT /me/profile` with any fields and a profile already exists
- **THEN** the system SHALL update the existing row with the supplied fields (omitted fields unchanged) and return the updated row

#### Scenario: Cannot relink another user's profile
- **WHEN** a request body to `PUT /me/profile` includes a `user` field
- **THEN** the system SHALL silently strip the `user` field and use the requesting user's id (the body schema does not declare `user`, so an extra field is ignored by TypeBox; defence-in-depth: the service explicitly excludes `user` from the upsert payload)

### Requirement: Linear onboarding flow gate (frontend-driven)

The frontend SHALL guide the user through a linear onboarding sequence: account → email-verified → profile → organization → school → dashboard. The backend exposes the data each step needs but does not enforce the order beyond the verified-email gate.

#### Scenario: Unverified email
- **WHEN** a user logs in and `firebaseUser.emailVerified === false`
- **THEN** the frontend SHALL navigate to `/onboarding/verify-email` showing a "Resend verification email" button that calls `POST /users/resend-verification`

#### Scenario: Verified but no profile
- **WHEN** a user logs in, `emailVerified=true`, and `GET /me/profile` returns 404
- **THEN** the frontend SHALL navigate to `/onboarding/profile`

#### Scenario: Profile complete but no organization
- **WHEN** a user logs in, has a profile, and is not a member of any organization
- **THEN** the frontend SHALL navigate to `/onboarding/organization`

#### Scenario: Organization exists but no school
- **WHEN** a user is owner of an organization with zero schools
- **THEN** the frontend SHALL navigate to `/onboarding/school`

#### Scenario: Onboarding complete
- **WHEN** a user has profile + organization-membership + at least one school
- **THEN** the frontend SHALL navigate to the dashboard

