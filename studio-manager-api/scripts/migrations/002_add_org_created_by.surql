-- 002 — Add `created_by` record link on organizations.
--
-- Holds the profile that originally created the org. This is the ONLY
-- profile allowed to manage that org's subscription (see ReBAC catalog
-- `organization.canManageBilling`). Co-owners can be promoted via the
-- transfer-ownership route — that's the only path that mutates this
-- field.
--
-- Typed `option<record<profiles>>` for one release cycle so the backfill
-- in 003 has a place to land. A follow-up migration tightens to NOT NULL
-- after operators have cleaned up any orgs left null by the backfill.
DEFINE FIELD created_by ON organizations TYPE option<record<profiles>>;

DEFINE INDEX organizations_created_by ON organizations FIELDS created_by;
