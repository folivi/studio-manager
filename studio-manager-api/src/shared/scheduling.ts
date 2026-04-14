/**
 * Scheduling primitives — RRULE expansion + conflict detection.
 *
 * `expandRRule` turns an RFC 5545 RRULE string into a list of session
 * occurrences within `[from, to)`. The materialized session writer (Phase 4)
 * uses this to populate `class_sessions` rows.
 *
 * `detectRoomConflict` and `detectInstructorConflict` query `class_sessions`
 * for overlapping windows. Until Phase 4 generates the `class_sessions`
 * table, these queries return empty (no conflict) at runtime — that's fine
 * because nothing calls them yet.
 */

import { rrulestr } from 'rrule';
import { db } from '../config/database';
import { logger } from '../config/logger';

export interface SessionWindow {
  starts_at: Date;
  ends_at: Date;
}

/**
 * Expand an RRULE between `[from, to)`. The RRULE typically embeds DTSTART;
 * if it doesn't, callers should provide a fully-formed RRULE block.
 *
 * @returns array of occurrence start dates within the window (inclusive of
 * `from`, exclusive of `to`).
 */
export function expandRRule(rrule: string, from: Date, to: Date): Date[] {
  const rule = rrulestr(rrule);
  return rule.between(from, to, true);
}

/**
 * Build session windows from an RRULE + a fixed duration (in minutes).
 * Useful for the Phase 4 service that materializes `class_sessions`.
 */
export function buildSessionWindows(
  rrule: string,
  durationMinutes: number,
  from: Date,
  to: Date,
): SessionWindow[] {
  const starts = expandRRule(rrule, from, to);
  const durMs = durationMinutes * 60_000;
  return starts.map((d) => ({ starts_at: d, ends_at: new Date(d.getTime() + durMs) }));
}

interface ConflictRow {
  id: string;
}

/**
 * Returns the id of a conflicting `class_sessions` row in the same room
 * with overlapping `[starts_at, ends_at)`, or null. `excludeSessionId`
 * lets the caller exclude the row being updated from its own conflict
 * check (important on `PATCH /sessions/:id`).
 */
export async function detectRoomConflict(
  roomId: string,
  starts: Date,
  ends: Date,
  excludeSessionId?: string,
): Promise<string | null> {
  try {
    const result = await db.query<[ConflictRow[]]>(
      `SELECT id FROM class_sessions
         WHERE status = 'scheduled'
           AND room = $room
           AND starts_at < $ends
           AND ends_at > $starts
           ${excludeSessionId ? 'AND id != $exclude' : ''}
         LIMIT 1`,
      {
        room: `rooms:${roomId}`,
        starts: starts.toISOString(),
        ends: ends.toISOString(),
        ...(excludeSessionId ? { exclude: `class_sessions:${excludeSessionId}` } : {}),
      },
    );
    const row = result?.[0]?.[0];
    return row ? String(row.id) : null;
  } catch (err) {
    logger.warn({ err, roomId }, 'detectRoomConflict query failed');
    return null;
  }
}

/**
 * Returns the id of a conflicting session for which the given profile is
 * already an instructor (`leads` relation: profiles → class_sessions), or
 * null. `profileId` is a bare id (no `profiles:` prefix).
 */
export async function detectInstructorConflict(
  profileId: string,
  starts: Date,
  ends: Date,
  excludeSessionId?: string,
): Promise<string | null> {
  try {
    // `leads` is a RELATION: profiles -> class_sessions. Filter the session
    // set by membership in that relation, then by time overlap.
    const result = await db.query<[ConflictRow[]]>(
      `SELECT id FROM class_sessions
         WHERE status = 'scheduled'
           AND id IN (SELECT VALUE out FROM leads WHERE in = $profile)
           AND starts_at < $ends
           AND ends_at > $starts
           ${excludeSessionId ? 'AND id != $exclude' : ''}
         LIMIT 1`,
      {
        profile: `profiles:${profileId}`,
        starts: starts.toISOString(),
        ends: ends.toISOString(),
        ...(excludeSessionId ? { exclude: `class_sessions:${excludeSessionId}` } : {}),
      },
    );
    const row = result?.[0]?.[0];
    return row ? String(row.id) : null;
  } catch (err) {
    logger.warn({ err, profileId }, 'detectInstructorConflict query failed');
    return null;
  }
}
