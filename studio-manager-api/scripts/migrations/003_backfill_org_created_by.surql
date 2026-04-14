-- 003 — Backfill `organizations.created_by` from the earliest owner edge.
--
-- For every org that doesn't yet have `created_by`, find the `member_of_org`
-- row with `role='owner'` and the smallest `joined_at`, then set
-- `created_by` to that profile (the edge's `in` field, since the relation
-- goes profile → org).
--
-- Orgs with zero owner-role edges are silently skipped — `created_by`
-- stays null. Operators can find them with:
--   SELECT id FROM organizations WHERE created_by IS NONE;
--
-- Idempotent: re-runs only touch orgs still null, so it's safe to run
-- after manual cleanup of the skipped ones.
FOR $org IN (SELECT id FROM organizations WHERE created_by IS NONE) {
  LET $first_owner = (
    SELECT in
    FROM member_of_org
    WHERE out = $org.id AND role = 'owner'
    ORDER BY joined_at ASC
    LIMIT 1
  );
  IF array::len($first_owner) > 0 THEN
    UPDATE $org.id SET created_by = $first_owner[0].in
  END
};
