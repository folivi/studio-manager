/**
 * Identity helpers — resolve the requesting user's *profile id* from the
 * Elysia handler context.
 *
 * Per our identity model, `users` is an internal auth shadow and must never
 * leak into responses or domain entities. Every business entity references
 * the profile. These helpers make that chain ergonomic at call sites:
 *
 *   const profileId = await requireProfileId(ctx);
 *
 * If no profile exists yet (the user hasn't completed `PUT /me/profile`),
 * `requireProfileId` throws a 403 `PROFILE_REQUIRED` error so controllers
 * that need a profile fail cleanly.
 */

import { StringRecordId } from 'surrealdb';
import { db } from '../config/database';
import { logger } from '../config/logger';
import { AppError } from './errors';
import type { AuthUser } from './types';

export class ProfileRequiredError extends AppError {
  constructor() {
    super('A profile is required for this action', 403, 'PROFILE_REQUIRED');
  }
}

/**
 * Resolve the requesting user's profile id (bare, no table prefix) by
 * walking `Firebase token.sub → users (by uid) → profiles (by user link)`.
 * Returns null when no profile exists yet — the caller should treat that
 * as "no permission can be granted via membership" (default deny).
 */
export async function resolveProfileId(authUser: AuthUser): Promise<string | null> {
  if (!authUser?.sub) return null;
  try {
    const result = await db.query<[Array<{ profile_id: unknown }>]>(
      `SELECT
          (SELECT VALUE id FROM profiles WHERE user = $parent.id LIMIT 1)[0] AS profile_id
         FROM ONLY users
         WHERE uid = $uid
         LIMIT 1`,
      { uid: authUser.sub },
    );
    const pid = result?.[0]?.[0]?.profile_id;
    if (!pid) return null;
    return bareId(pid);
  } catch (err) {
    logger.warn({ err, sub: authUser.sub }, 'resolveProfileId failed');
    return null;
  }
}

/**
 * Return the requesting user's profile id, throwing `ProfileRequiredError`
 * if none exists yet. Use in controllers that mutate or read profile-owned
 * data.
 */
export async function requireProfileId(ctx: { user?: AuthUser | null }): Promise<string> {
  const user = ctx.user ?? null;
  if (!user) throw new AppError('Unauthenticated', 401, 'UNAUTHORIZED');
  const pid = await resolveProfileId(user);
  if (!pid) throw new ProfileRequiredError();
  return pid;
}

/** Build a SurrealDB record id from a bare id and a table name. */
export function rid(table: string, id: string): StringRecordId {
  return new StringRecordId(`${table}:${id}`);
}

/** Strip the `<table>:` prefix from a SurrealDB record id string. */
export function bareId(rawId: unknown): string {
  const s = String(rawId);
  return s.includes(':') ? s.split(':').slice(1).join(':') : s;
}
