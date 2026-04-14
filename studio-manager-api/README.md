# studio-manager-api

A type-safe ElysiaJS application for the dance-school MVP: SurrealDB for
storage, Apache Iggy for events, Firebase Auth for identity, ReBAC for
authorization, MinIO for file uploads, and React Email + nodemailer for
transactional notifications.

## Stack

| Layer           | Technology                                      |
|-----------------|-------------------------------------------------|
| Runtime         | Bun                                             |
| Framework       | ElysiaJS                                        |
| Database        | SurrealDB                                       |
| Storage         | MinIO                                           |
| Messaging       | Apache Iggy                                     |
| Scheduling      | @elysiajs/cron                                  |
| Auth (identity) | Firebase Auth (email/password + oobCode verify) |
| Auth (access)   | ReBAC via SurrealDB graph traversal             |
| Email           | nodemailer + React Email                        |
| Logging         | Pino (structured JSON)                          |
| API             | REST + Swagger                                  |

## Quick Start

```bash
# 1. Start infrastructure
docker compose up -d

# 2. Install dependencies
bun install

# 3. Run database migrations
bun migrate

# 4. Start development server
bun dev
```

## API

- **Swagger UI**: http://localhost:3000/swagger
- **Health**: http://localhost:3000/health

### Authentication

All back-office routes require a **Firebase ID token**. The frontend
authenticates with Firebase directly (email / password, password reset,
email verification) and sends the resulting ID token in the
`Authorization: Bearer <token>` header.

```bash
# After the frontend obtains an ID token from Firebase:
curl http://localhost:3000/me/profile \
  -H "Authorization: Bearer <firebase-id-token>"
```

Two guards compose on protected routes:

- `requireFirebaseAuth` — token is valid; `user` is attached to the context
- `requireVerifiedEmail` — `email_verified=true`; blocks onboarding past
  the shadow-row creation step until the user clicks the verification link

Authorization is **ReBAC** (relationship-based) — each route evaluates a
permission check against the requesting profile's edges to the target
resource. See `src/shared/rebac.ts` for the permission catalog.

### Pagination

```bash
# Default: page 1, 25 items per page (max 100)
curl http://localhost:3000/your-feature?page=1&pageSize=25
```

## Development

```bash
bun dev          # start with file watching
bun test         # run all tests
bun typecheck    # TypeScript type check
bun migrate      # apply SurrealDB schemas
```

## Migrations

```bash
bun migrate
```

The migration runner has two phases:
1. **Numbered migrations** — `.surql` files from `scripts/migrations/` in order, tracked in a `_migrations` table (never re-runs)
2. **Feature schemas** — all `src/features/*/schema.surql` (idempotent `DEFINE` statements, always re-run)

To add a data migration, create a numbered file: `scripts/migrations/001_seed_roles.surql`

## Code generation (elykit)

This project is generated and maintained by the **[elykit](https://github.com/folivif/elykit)** CLI. **All new features, relations, events, consumers, cron tasks, and auth scaffolds MUST go through the CLI before any manual edits** — see [AGENTS.md](AGENTS.md) for the full policy and "post-scaffold edits" guidance.

| Want to add… | Run |
|---|---|
| A feature (CRUD over an entity) | `elykit generate` (alias `g`) |
| A relation between two features | `elykit add-relation` (alias `ar`) |
| A domain event | `elykit add-event` (alias `ae`) |
| A consumer for events | `elykit add-consumer` (alias `ac`) |
| A cron task | `elykit add-task` (alias `at`) |
| Firebase auth + users feature | `elykit add-auth` (alias `aa`) |

Examples:

```bash
# Generate a feature
elykit generate --name products --fields "name:string:required,price:number:required"

# Add a relation
elykit add-relation --name works_at --in employees --out companies --fields "since:datetime:required"
```

Run `elykit help` for the authoritative command list, or see [AGENTS.md](AGENTS.md) for the full cheatsheet with flags and the "When NOT to hand-write" checklist.

## Logging

Structured JSON logging via Pino:

- **Development** — pretty-printed with colors, `debug` level
- **Production** — JSON output, `info` level
- **Request ID** — every log line includes `requestId` (auto-injected via `x-request-id` header)
- Set `LOG_LEVEL` in `.env` to customize (`trace`, `debug`, `info`, `warn`, `error`, `fatal`)

## Security

- **Request ID**: `x-request-id` header forwarded or generated, returned in every response
- **Security headers**: X-Content-Type-Options, X-Frame-Options, HSTS, Referrer-Policy, Permissions-Policy
- **Input sanitization**: String fields auto-trimmed, required strings enforce `minLength: 1`
- **Production validation**: Startup exits if insecure default credentials are detected

## Environment Variables

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | `development` | Set to `production` to enable secret validation |
| `LOG_LEVEL` | `debug` (dev) / `info` (prod) | Pino log level |
| **SurrealDB** | | |
| `SURREALDB_URL` | `http://localhost:8000` | |
| `SURREALDB_NAMESPACE` | `dev` | |
| `SURREALDB_DATABASE` | `dev` | |
| `SURREALDB_USER` | `root` | Must not be default in production |
| `SURREALDB_PASS` | `root` | Must not be default in production |
| **MinIO (uploads)** | | |
| `MINIO_ENDPOINT` | `localhost` | |
| `MINIO_PORT` | `9000` | |
| `MINIO_ACCESS_KEY` | `minioadmin` | Must not be default in production |
| `MINIO_SECRET_KEY` | `minioadmin` | Must not be default in production |
| `MINIO_BUCKET` | `uploads` | |
| `MINIO_USE_SSL` | `false` | |
| **Apache Iggy (events)** | | |
| `IGGY_ENABLED` | `false` | Set to `true` to publish & consume domain events |
| `IGGY_TCP_URL` | `localhost:8090` | |
| `IGGY_USERNAME` | `iggy` | |
| `IGGY_PASSWORD` | `iggy` | |
| **Firebase Admin SDK** | | Required for the API to accept any request |
| `FIREBASE_PROJECT_ID` | *(empty)* | From the Firebase console |
| `FIREBASE_CLIENT_EMAIL` | *(empty)* | Service-account email |
| `FIREBASE_PRIVATE_KEY` | *(empty)* | Base64-encoded private-key PEM |
| `FIREBASE_API_KEY` | *(empty)* | Web API key — used for `accounts:update` (email verify) |
| **SMTP (transactional email)** | | Required for the notifications consumer |
| `SMTP_HOST` | *(empty)* | |
| `SMTP_PORT` | `587` | |
| `SMTP_SECURE` | `false` | `true` for port 465 |
| `SMTP_USER` | *(empty)* | |
| `SMTP_PASSWORD` | *(empty)* | |
| `EMAIL_FROM` | *(empty)* | e.g. `"Studio Manager <no-reply@your-school.com>"` |
| **Frontend** | | |
| `FRONTEND_URL` | `http://localhost:5173` | Base URL used in email templates |
| **Stripe (subscription billing)** | | Required when `SUBSCRIPTION_GATE_ENABLED=true` |
| `STRIPE_SECRET_KEY` | *(empty)* | `sk_test_…` / `sk_live_…` — when empty, Checkout and the webhook refuse to run rather than hit Stripe with bad creds |
| `STRIPE_WEBHOOK_SECRET` | *(empty)* | `whsec_…` from the Stripe webhook endpoint config — signatures verified against this |
| `SUBSCRIPTION_GATE_ENABLED` | `false` | Kill switch. While `false`, mutating routes don't 402 even for orgs with no subscription — lets the rollout flow seed the catalog and founding-customer comp subs before flipping on |
| `STRIPE_CHECKOUT_SUCCESS_URL` | `http://localhost:5173/billing/success` | Where Stripe Checkout sends users after payment |
| `STRIPE_CHECKOUT_CANCEL_URL` | `http://localhost:5173/billing/cancel` | Where Stripe Checkout sends users if they bail |
| `STRIPE_CUSTOMER_PORTAL_RETURN_URL` | `http://localhost:5173/billing` | Where Stripe Customer Portal sends users after they close the portal |

## Subscription billing

Organisations must carry an active subscription before they can mutate any
of their data (schools, sessions, payments, etc.). The gate is
*relationship-based*: the profile referenced by `organizations.created_by`
is the single profile entitled to manage billing — Checkout, cancel,
resume, add-ons, Stripe Customer Portal. Co-owners (other `member_of_org`
rows with `role='owner'`) can be promoted via `POST /orgs/:id/transfer-ownership`.

Platform admins (`users.is_platform_admin = true`, set out-of-band by
[`scripts/seed-founding-admin.ts`](scripts/seed-founding-admin.ts)) manage
the plan + add-on catalog under `/platform/subscription-plans` and
`/platform/subscription-addons`. The public-facing pricing list is at
`GET /subscription-plans` (active plans only).

Rollout order (also in [`BILLING_ROLLOUT.md`](BILLING_ROLLOUT.md)):

1. Deploy with `SUBSCRIPTION_GATE_ENABLED=false`.
2. `bun migrate` — runs migrations 001–005. Migration 005 seeds the
   `founding` comp plan and gives every existing org a 10-year free
   subscription so flipping the gate doesn't lock anyone out.
3. `FOUNDING_ADMIN_UID=<firebase-uid> bun scripts/seed-founding-admin.ts` —
   elevates your Firebase account to platform admin.
4. Create the real plans + add-ons via the platform-admin CRUD routes.
5. Flip `SUBSCRIPTION_GATE_ENABLED=true` and redeploy.
6. Point the Stripe webhook at `POST /webhooks/stripe` with the webhook
   secret stored in `STRIPE_WEBHOOK_SECRET`.

## Frontend client generation

```bash
# With `bun run dev` running in another terminal:
bun run gen:client            # snapshots /swagger/json → scripts/openapi.json
API_URL=https://… bun run gen:client   # point at a different environment
```

The frontend consumes that snapshot (typed-client generation arrives with
the frontend scaffold).
