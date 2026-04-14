import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'no_show';

export interface Attendance {
  id: string;
  status: AttendanceStatus;
  marked_at: string;
  marked_by: string;
  student: string;
  session: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateAttendanceDto {
  status: AttendanceStatus;
  marked_at: string;
  marked_by: string;
  student: string;
  session: string;
}

export interface UpdateAttendanceDto {
  status?: AttendanceStatus;
  marked_at?: string;
  marked_by?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const StatusSchema = t.Union([
  t.Literal('present'),
  t.Literal('absent'),
  t.Literal('late'),
  t.Literal('no_show'),
]);

/** Body for POST /sessions/:id/attendance — single mark. */
export const MarkAttendanceBodySchema = t.Object({
  student_profile_id: t.String({ minLength: 1 }),
  status: StatusSchema,
});

/** Body for POST /sessions/:id/attendance/bulk — bulk mark. */
export const MarkAttendanceBulkBodySchema = t.Object({
  items: t.Array(
    t.Object({
      student_profile_id: t.String({ minLength: 1 }),
      status: StatusSchema,
    }),
    { minItems: 1, maxItems: 200 },
  ),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type AttendanceTable = 'attendances';
export const ATTENDANCE_TABLE: AttendanceTable = 'attendances';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeAttendanceInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}

// ─── Status → enrollment status mapping ──────────────────────────────────────

/**
 * Map an attendance mark to the enrollment status it implies.
 * - present / late → 'attended' (the student showed up)
 * - absent / no_show → 'no_show' (the student didn't show up)
 *
 * If the business needs a finer distinction between 'absent' (notified) and
 * 'no_show' (didn't notify), add an `absent` value to the EnrollmentStatus
 * union later — for MVP both map to no_show on the enrollment.
 */
export function attendanceToEnrollmentStatus(
  status: AttendanceStatus,
): 'attended' | 'no_show' {
  return status === 'present' || status === 'late' ? 'attended' : 'no_show';
}
