/**
 * seed-founding-admin — flip `is_platform_admin = true` for the user whose
 * Firebase UID matches `FOUNDING_ADMIN_UID`.
 *
 * Run after `bun migrate` and after the founding admin has signed up
 * through the normal Firebase flow (so a `users` shadow row exists).
 *
 *   FOUNDING_ADMIN_UID=abc123 bun scripts/seed-founding-admin.ts
 *
 * Idempotent: re-running on an already-elevated admin just touches the
 * same row.
 */
import { connectDatabase, db, disconnectDatabase } from '../src/config/database';

async function main() {
  const uid = process.env.FOUNDING_ADMIN_UID?.trim();
  if (!uid) {
    console.error('❌ FOUNDING_ADMIN_UID is not set. Set it to the Firebase UID of the founding admin and re-run.');
    process.exit(1);
  }

  await connectDatabase();
  try {
    const [rows] = await db.query<Array<{ id: string; email: string; is_platform_admin: boolean }>[]>(
      `UPDATE users SET is_platform_admin = true WHERE uid = $uid RETURN AFTER`,
      { uid },
    );
    const updated = rows ?? [];
    if (updated.length === 0) {
      console.error(`❌ No user found with uid="${uid}". Has the founding admin signed up yet?`);
      process.exit(2);
    }
    for (const row of updated) {
      console.log(`✅ ${row.email} (id=${row.id}) is now a platform admin.`);
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error('seed-founding-admin failed:', err);
  process.exit(1);
});
