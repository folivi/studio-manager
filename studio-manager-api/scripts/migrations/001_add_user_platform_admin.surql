-- 001 — Add `is_platform_admin` flag on the auth-shadow `users` row.
--
-- Set out-of-band by ops (see migration 004 for the founding-admin seed).
-- ReBAC catalog gates the platform-only routes (`/platform/subscription-plans`,
-- `/platform/subscription-addons`) on this flag — see `shared/rebac.ts`.
DEFINE FIELD is_platform_admin ON users TYPE bool DEFAULT false;

-- Index keeps `WHERE is_platform_admin = true` cheap when ops needs to list
-- the admin set or when ReBAC checks resolve through profile -> user.
DEFINE INDEX users_is_platform_admin ON users FIELDS is_platform_admin;
