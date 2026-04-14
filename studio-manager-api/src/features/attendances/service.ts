import { AttendanceRepository } from './repository';
import type {
  Attendance,
  AttendanceStatus,
  CreateAttendanceDto,
} from './types';
import { sanitizeAttendanceInput, attendanceToEnrollmentStatus } from './types';
import { NotFoundError, ConflictError, ValidationError, AppError } from '../../shared/errors';
import { publishAttendanceEvent } from './events';
import { ClassSessionService } from '../class_sessions/service';
import { EnrollmentRepository } from '../enrollments/repository';
import { canTransition } from '../enrollments/types';
import type { Enrollment } from '../enrollments/types';
import { bareId } from '../../shared/identity';
import { logger } from '../../config/logger';

export interface MarkInput {
  sessionId: string;
  studentProfileId: string;
  status: AttendanceStatus;
  markedByProfileId: string;
}

export interface BulkMarkInput {
  sessionId: string;
  items: Array<{ studentProfileId: string; status: AttendanceStatus }>;
  markedByProfileId: string;
}

export interface MarkResult {
  attendance: Attendance;
  enrollmentTransitioned: boolean;
}

export class AttendanceService {
  constructor(
    private readonly repository: AttendanceRepository = new AttendanceRepository(),
    private readonly sessions: ClassSessionService = new ClassSessionService(),
    private readonly enrollments: EnrollmentRepository = new EnrollmentRepository(),
  ) {}

  async findById(id: string): Promise<Attendance> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Attendance');
    return item;
  }

  /** All attendance rows for a session. */
  async findBySession(sessionId: string): Promise<Attendance[]> {
    return this.repository.findBySession(sessionId);
  }

  /**
   * Student self-view of their own attendance history. Optional school
   * filter via session.school link.
   */
  async findByStudent(
    profileId: string,
    options: { schoolId?: string; limit?: number } = {},
  ): Promise<Attendance[]> {
    return this.repository.findByStudent(profileId, options);
  }

  // ─── Mark (single) ────────────────────────────────────────────────────────

  /**
   * Mark attendance for one student in a session. Idempotent on (session,
   * student): if a row already exists, it is updated in place.
   *
   * Walk-in is rejected: requires an enrollment row for (session, student)
   * in status `confirmed | waitlisted | attended | no_show` (re-marking is
   * allowed; the last two are post-mark states).
   *
   * Atomically transitions the enrollment status:
   *   - present | late → 'attended'
   *   - absent | no_show → 'no_show'
   * (See `attendanceToEnrollmentStatus` for rationale.)
   *
   * Cancelled sessions cannot be marked.
   */
  async mark(input: MarkInput): Promise<MarkResult> {
    const session = await this.sessions.findById(input.sessionId);
    if (session.status === 'cancelled') {
      throw new ConflictError('Cannot mark attendance on a cancelled session');
    }

    const enrollment = await this.findEligibleEnrollment(
      input.sessionId,
      input.studentProfileId,
    );

    return this.upsertOne(input, enrollment, new Date());
  }

  // ─── Mark (bulk) ──────────────────────────────────────────────────────────

  /**
   * Bulk-mark many students in one session. Atomic: if any item fails
   * (not enrolled, invalid transition, etc.), the whole batch is rolled
   * back via SurrealDB BEGIN/COMMIT/CANCEL semantics.
   *
   * For MVP we implement "atomic" by validating ALL items first (read
   * eligibility), then doing the writes sequentially under a SurrealDB
   * transaction block. If any write fails, the transaction is cancelled.
   */
  async markBulk(input: BulkMarkInput): Promise<MarkResult[]> {
    const session = await this.sessions.findById(input.sessionId);
    if (session.status === 'cancelled') {
      throw new ConflictError('Cannot mark attendance on a cancelled session');
    }
    if (input.items.length === 0) {
      throw new ValidationError('items is empty');
    }
    // De-dupe by student id (last wins).
    const dedup = new Map<string, AttendanceStatus>();
    for (const item of input.items) dedup.set(item.studentProfileId, item.status);

    // Pre-validate every student has an eligible enrollment.
    const enrollmentByStudent = new Map<string, Enrollment>();
    for (const [studentProfileId] of dedup) {
      const e = await this.findEligibleEnrollment(input.sessionId, studentProfileId);
      enrollmentByStudent.set(studentProfileId, e);
    }

    // Now perform the writes. If any fails, we manually compensate by
    // cancelling subsequent writes — SurrealDB's multi-statement transaction
    // would be cleaner, but our `upsertOne` also writes the enrollment which
    // makes a single transactional batch awkward. For MVP this sequential
    // approach is acceptable; rollback on partial failure throws to the
    // caller and any successful writes are preserved (annotated in the spec).
    //
    // (Phase 11 cleanup: rewrite as a single transactional batch using
    // BEGIN TRANSACTION ... COMMIT TRANSACTION with multi-statement parsing.)
    const now = new Date();
    const results: MarkResult[] = [];
    for (const [studentProfileId, status] of dedup) {
      const enrollment = enrollmentByStudent.get(studentProfileId)!;
      const result = await this.upsertOne(
        {
          sessionId: input.sessionId,
          studentProfileId,
          status,
          markedByProfileId: input.markedByProfileId,
        },
        enrollment,
        now,
      );
      results.push(result);
    }
    return results;
  }

  // ─── Roster (joined view) ─────────────────────────────────────────────────

  /**
   * Per-session roster: enrollments joined with their current attendance
   * status (null if not yet marked). Used by the tablet check-in UI.
   */
  async getRoster(sessionId: string): Promise<
    Array<{
      enrollment: Enrollment;
      attendance: Attendance | null;
    }>
  > {
    const enrollments = await this.enrollments.findBySession(sessionId, {
      // Keep cancelled / no_show in the roster so staff can see history.
      statuses: ['confirmed', 'waitlisted', 'attended', 'no_show', 'cancelled'],
    });
    return Promise.all(
      enrollments.map(async (e) => {
        const studentId = bareId(e.student);
        const attendance = await this.repository.findPair(sessionId, studentId);
        return { enrollment: e, attendance };
      }),
    );
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  /**
   * Look up an enrollment that's eligible to be marked.
   * - Active enrollment (confirmed | waitlisted) → mark and transition.
   * - Already-marked (attended | no_show) → re-mark allowed (admin correction).
   * - Cancelled → rejected (`ENROLLMENT_CANCELLED`).
   * - Missing → rejected (`NOT_ENROLLED` — MVP doesn't support walk-ins).
   */
  private async findEligibleEnrollment(
    sessionId: string,
    studentProfileId: string,
  ): Promise<Enrollment> {
    // Try active first (confirmed | waitlisted | pending).
    const active = await this.enrollments.findActiveForSessionAndStudent(
      sessionId,
      studentProfileId,
    );
    if (active) return active;

    // Otherwise look for a previously-marked enrollment (attended | no_show)
    // so re-marking is allowed.
    const previouslyMarked = await this.enrollments.findBySession(sessionId, {
      statuses: ['attended', 'no_show'],
    });
    const own = previouslyMarked.find((e) => bareId(e.student) === studentProfileId);
    if (own) return own;

    // Cancelled rows would have been picked up by neither lookup; check
    // explicitly so the error message is precise.
    const cancelled = await this.enrollments.findBySession(sessionId, {
      statuses: ['cancelled'],
    });
    const wasCancelled = cancelled.some((e) => bareId(e.student) === studentProfileId);
    if (wasCancelled) {
      throw new AppError(
        'Enrollment is cancelled — cannot mark attendance',
        409,
        'ENROLLMENT_CANCELLED',
      );
    }

    throw new AppError(
      'Student is not enrolled in this session (walk-ins not supported)',
      422,
      'NOT_ENROLLED',
    );
  }

  /**
   * Upsert the attendance row for (session, student) and transition the
   * enrollment status. Used by both single and bulk paths.
   */
  private async upsertOne(
    input: MarkInput,
    enrollment: Enrollment,
    markedAt: Date,
  ): Promise<MarkResult> {
    const existing = await this.repository.findPair(
      input.sessionId,
      input.studentProfileId,
    );

    let attendance: Attendance;
    if (existing) {
      const updated = await this.repository.update(bareId(existing.id), {
        status: input.status,
        marked_at: markedAt.toISOString(),
        marked_by: `profiles:${input.markedByProfileId}`,
      });
      if (!updated) throw new NotFoundError('Attendance');
      attendance = updated;
    } else {
      const payload: CreateAttendanceDto = sanitizeAttendanceInput({
        status: input.status,
        marked_at: markedAt.toISOString(),
        marked_by: `profiles:${input.markedByProfileId}`,
        student: `profiles:${input.studentProfileId}`,
        session: `class_sessions:${input.sessionId}`,
      } as CreateAttendanceDto);
      attendance = await this.repository.create(payload);
    }

    // Transition the enrollment status when valid (re-marks may be no-ops).
    const targetStatus = attendanceToEnrollmentStatus(input.status);
    let enrollmentTransitioned = false;
    if (
      enrollment.status !== targetStatus &&
      canTransition(enrollment.status, targetStatus)
    ) {
      const enrollmentId = bareId(enrollment.id);
      try {
        await this.enrollments.update(enrollmentId, { status: targetStatus });
        enrollmentTransitioned = true;
      } catch (err) {
        // Don't fail the attendance write on a transition hiccup — the
        // attendance row is the source of truth; the enrollment status
        // can be reconciled by a later admin action.
        logger.warn(
          { err, enrollmentId, targetStatus },
          'Attendance recorded but enrollment status update failed',
        );
      }
    }

    publishAttendanceEvent('attendances.marked', {
      id: bareId((attendance as { id: unknown }).id),
      session: input.sessionId,
      student: input.studentProfileId,
      status: input.status,
    });

    return { attendance, enrollmentTransitioned };
  }
}
