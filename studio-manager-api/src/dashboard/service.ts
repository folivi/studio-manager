import { StringRecordId } from 'surrealdb';
import { db } from '../config/database';
import { logger } from '../config/logger';
import { ClassSessionRepository } from '../features/class_sessions/repository';
import type { ClassSession } from '../features/class_sessions/types';
import type { Invoice } from '../features/invoices/types';

/**
 * Dashboard aggregator.
 *
 * Read-only thin layer over the existing tables. Not an elykit feature
 * because there's no entity behind it — just a handful of aggregation
 * queries powering the operations dashboard widgets.
 *
 * Time arithmetic is in UTC for MVP. School-timezone "today" is a
 * Phase 11 cleanup — the school's `timezone` field is stored but not yet
 * used in these aggregations.
 */

export interface TodayClassesItem {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  capacity: number;
  confirmed_count: number;
  template_title?: string;
  room_name?: string;
}

export interface TodayAttendanceSummary {
  session_id: string;
  starts_at: string;
  template_title?: string;
  present: number;
  absent: number;
  late: number;
  no_show: number;
  not_yet_marked: number;
}

export interface RevenuePoint {
  date: string;
  amount_cents: number;
}

export interface OccupancyTopRow {
  template_id: string;
  template_title: string;
  occupancy: number;
  sessions: number;
}

export class DashboardService {
  constructor(
    private readonly sessions: ClassSessionRepository = new ClassSessionRepository(),
  ) {}

  // ─── Today widgets ─────────────────────────────────────────────────────────

  /** Sessions starting today (UTC) for a school. */
  async todayClasses(schoolId: string): Promise<TodayClassesItem[]> {
    const { from, to } = startEndOfTodayUTC();
    const rows = await this.sessions.calendar({
      schoolId,
      from,
      to,
    });
    return Promise.all(rows.map(async (s) => this.hydrateTodayClass(s)));
  }

  /** Attendance summary per session for today. */
  async todayAttendance(schoolId: string): Promise<TodayAttendanceSummary[]> {
    const { from, to } = startEndOfTodayUTC();
    const sessions = await this.sessions.calendar({ schoolId, from, to });
    return Promise.all(
      sessions.map(async (s) => {
        const sid = bare(s.id);
        const counts = await this.statusCountsForSession(sid);
        const confirmed = await this.countEnrollmentsByStatus(sid, 'confirmed');
        const totalMarked =
          counts.present + counts.absent + counts.late + counts.no_show;
        const notYet = Math.max(confirmed - totalMarked, 0);
        const template = await this.titleForTemplate(s.template);
        return {
          session_id: sid,
          starts_at: s.starts_at,
          template_title: template,
          present: counts.present,
          absent: counts.absent,
          late: counts.late,
          no_show: counts.no_show,
          not_yet_marked: notYet,
        };
      }),
    );
  }

  // ─── Counters ──────────────────────────────────────────────────────────────

  /**
   * Active students = distinct profiles with either:
   *   (a) at least one confirmed/attended enrollment in the last 30 days, OR
   *   (b) an active membership at the school, OR
   *   (c) an active class pack with credits_remaining > 0 at the school.
   */
  async activeStudentsCount(schoolId: string): Promise<{ count: number }> {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const result = await db.query<Array<Array<{ count: number }>>>(
      `LET $school = $schoolRid;
       LET $a = (SELECT VALUE student FROM enrollments
                   WHERE session.school = $school
                     AND status IN ['confirmed', 'attended']
                     AND booked_at >= $since);
       LET $b = (SELECT VALUE student FROM memberships
                   WHERE school = $school AND status = 'active');
       LET $c = (SELECT VALUE student FROM class_packs
                   WHERE school = $school
                     AND status = 'active'
                     AND credits_remaining > 0);
       LET $all = array::distinct(array::concat(array::concat($a, $b), $c));
       RETURN [{ count: array::len($all) }];`,
      {
        schoolRid: new StringRecordId(`schools:${schoolId}`),
        since,
      },
    );
    const last = result?.[result.length - 1];
    return { count: last?.[0]?.count ?? 0 };
  }

  /** Unpaid invoices: count + total_cents of all unpaid + partially_paid. */
  async unpaidSummary(schoolId: string): Promise<{ count: number; total_cents: number }> {
    const result = await db.query<Array<Array<{ count: number; total: number }>>>(
      `SELECT count() AS count, math::sum(total_cents) AS total FROM invoices
         WHERE school = $school
           AND status IN ['unpaid', 'partially_paid']
         GROUP ALL`,
      { school: new StringRecordId(`schools:${schoolId}`) },
    );
    const row = result?.[0]?.[0];
    return { count: row?.count ?? 0, total_cents: row?.total ?? 0 };
  }

  /**
   * Revenue over the last `days` days. Returns the total + a per-day
   * breakdown. `days` capped at 90.
   */
  async revenue(schoolId: string, days: number): Promise<{
    total_cents: number;
    breakdown: RevenuePoint[];
  }> {
    const cappedDays = Math.min(Math.max(days, 1), 90);
    const since = new Date(Date.now() - cappedDays * 24 * 60 * 60 * 1000);
    const sinceIso = since.toISOString();

    // Total
    const totalResult = await db.query<Array<Array<{ total: number }>>>(
      `SELECT math::sum(amount_cents) AS total FROM payments
         WHERE school = $school
           AND status = 'recorded'
           AND received_at >= $since
         GROUP ALL`,
      { school: new StringRecordId(`schools:${schoolId}`), since: sinceIso },
    );
    const total = totalResult?.[0]?.[0]?.total ?? 0;

    // Per-day breakdown (we group in JS — SurrealDB grouping by date-truncation
    // varies across versions; this avoids a dependency on a specific function).
    const rowsResult = await db.query<Array<Array<{ amount_cents: number; received_at: string }>>>(
      `SELECT amount_cents, received_at FROM payments
         WHERE school = $school
           AND status = 'recorded'
           AND received_at >= $since
         ORDER BY received_at ASC`,
      { school: new StringRecordId(`schools:${schoolId}`), since: sinceIso },
    );
    const rows = rowsResult?.[0] ?? [];
    const buckets = new Map<string, number>();
    for (let i = 0; i < cappedDays; i++) {
      const d = new Date(since.getTime() + i * 24 * 60 * 60 * 1000);
      buckets.set(dateKey(d), 0);
    }
    for (const r of rows) {
      const k = dateKey(new Date(r.received_at));
      buckets.set(k, (buckets.get(k) ?? 0) + r.amount_cents);
    }
    const breakdown: RevenuePoint[] = Array.from(buckets.entries()).map(
      ([date, amount_cents]) => ({ date, amount_cents }),
    );
    return { total_cents: total, breakdown };
  }

  /**
   * Occupancy over the last `days` days. Returns:
   * - average ratio across all sessions,
   * - top 5 most-booked templates,
   * - bottom 5 by occupancy.
   */
  async occupancy(schoolId: string, days: number): Promise<{
    average: number;
    top_templates: OccupancyTopRow[];
    bottom_templates: OccupancyTopRow[];
  }> {
    const cappedDays = Math.min(Math.max(days, 1), 90);
    const since = new Date(Date.now() - cappedDays * 24 * 60 * 60 * 1000);
    const result = await db.query<Array<Array<ClassSession>>>(
      `SELECT id, capacity, template, starts_at FROM class_sessions
         WHERE school = $school AND starts_at >= $since`,
      { school: new StringRecordId(`schools:${schoolId}`), since: since.toISOString() },
    );
    const sessions = (result?.[0] ?? []) as Array<Pick<ClassSession, 'id' | 'capacity' | 'template' | 'starts_at'>>;

    if (sessions.length === 0) {
      return { average: 0, top_templates: [], bottom_templates: [] };
    }

    const perSession: Array<{ ratio: number; template: string | undefined }> = [];
    for (const s of sessions) {
      const sid = bare((s as { id: unknown }).id);
      const confirmed = await this.countEnrollmentsByStatus(sid, 'confirmed');
      const cap = s.capacity || 1;
      perSession.push({
        ratio: Math.min(confirmed / cap, 1),
        template: s.template ? bare(s.template) : undefined,
      });
    }
    const avg =
      perSession.reduce((acc, r) => acc + r.ratio, 0) / perSession.length;

    // Group by template
    const byTemplate = new Map<string, { sum: number; count: number }>();
    for (const r of perSession) {
      if (!r.template) continue;
      const cur = byTemplate.get(r.template) ?? { sum: 0, count: 0 };
      cur.sum += r.ratio;
      cur.count += 1;
      byTemplate.set(r.template, cur);
    }

    const ranked: OccupancyTopRow[] = [];
    for (const [tid, { sum, count }] of byTemplate) {
      const title = await this.titleForTemplate(`class_templates:${tid}`);
      ranked.push({
        template_id: tid,
        template_title: title ?? '(untitled)',
        occupancy: count > 0 ? sum / count : 0,
        sessions: count,
      });
    }
    ranked.sort((a, b) => b.occupancy - a.occupancy);
    const top = ranked.slice(0, 5);
    const bottom = ranked.slice(-5).reverse();

    return { average: avg, top_templates: top, bottom_templates: bottom };
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  private async hydrateTodayClass(s: ClassSession): Promise<TodayClassesItem> {
    const id = bare((s as { id: unknown }).id);
    const confirmed = await this.countEnrollmentsByStatus(id, 'confirmed');
    const template = await this.titleForTemplate(s.template);
    const room = await this.nameForRoom(s.room);
    return {
      id,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      status: s.status,
      capacity: s.capacity,
      confirmed_count: confirmed,
      template_title: template,
      room_name: room,
    };
  }

  private async countEnrollmentsByStatus(sessionId: string, status: string): Promise<number> {
    try {
      const result = await db.query<Array<Array<{ count: number }>>>(
        `SELECT count() AS count FROM enrollments
           WHERE session = $session AND status = $status
           GROUP ALL`,
        {
          session: new StringRecordId(`class_sessions:${sessionId}`),
          status,
        },
      );
      return result?.[0]?.[0]?.count ?? 0;
    } catch (err) {
      logger.warn({ err, sessionId, status }, 'countEnrollmentsByStatus failed');
      return 0;
    }
  }

  private async statusCountsForSession(sessionId: string): Promise<{
    present: number;
    absent: number;
    late: number;
    no_show: number;
  }> {
    try {
      const result = await db.query<Array<Array<{ status: string; count: number }>>>(
        `SELECT status, count() AS count FROM attendances
           WHERE session = $session
           GROUP BY status`,
        { session: new StringRecordId(`class_sessions:${sessionId}`) },
      );
      const rows = (result?.[0] ?? []) as Array<{ status: string; count: number }>;
      const out = { present: 0, absent: 0, late: 0, no_show: 0 };
      for (const r of rows) {
        if (r.status === 'present') out.present = r.count;
        else if (r.status === 'absent') out.absent = r.count;
        else if (r.status === 'late') out.late = r.count;
        else if (r.status === 'no_show') out.no_show = r.count;
      }
      return out;
    } catch (err) {
      logger.warn({ err, sessionId }, 'statusCountsForSession failed');
      return { present: 0, absent: 0, late: 0, no_show: 0 };
    }
  }

  private async titleForTemplate(rid: string | undefined): Promise<string | undefined> {
    if (!rid) return undefined;
    try {
      const result = await db.query<Array<Array<{ title: string }>>>(
        `SELECT title FROM ONLY $rid`,
        { rid: new StringRecordId(rid) },
      );
      return result?.[0]?.[0]?.title;
    } catch {
      return undefined;
    }
  }

  private async nameForRoom(rid: string | undefined): Promise<string | undefined> {
    if (!rid) return undefined;
    try {
      const result = await db.query<Array<Array<{ name: string }>>>(
        `SELECT name FROM ONLY $rid`,
        { rid: new StringRecordId(rid) },
      );
      return result?.[0]?.[0]?.name;
    } catch {
      return undefined;
    }
  }

  // Unused but kept for future widgets.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private _typeguardInvoice(_inv: Invoice): void {
    /* intentional */
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function startEndOfTodayUTC(): { from: Date; to: Date } {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
  return { from, to };
}

function dateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function bare(rawId: unknown): string {
  const s = String(rawId);
  return s.includes(':') ? s.split(':').slice(1).join(':') : s;
}
