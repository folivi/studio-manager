import { EnrollmentRepository } from './repository';
import type {
  Enrollment,
  EnrollmentStatus,
  PricingSource,
  CreateEnrollmentDto,
} from './types';
import { sanitizeEnrollmentInput, canTransition } from './types';
import { NotFoundError, ValidationError, ConflictError, AppError } from '../../shared/errors';
import { publishEnrollmentEvent } from './events';
import { ClassSessionService } from '../class_sessions/service';
import { SchoolService } from '../schools/service';
import { MembershipService } from '../memberships/service';
import { ClassPackService } from '../class_packs/service';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { InvoiceService } from '../invoices/service';
import { PricingPlanService } from '../pricing_plans/service';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';
import { logger } from '../../config/logger';

export interface BookInput {
  sessionId: string;
  studentProfileId: string;
  pricingSource: PricingSource;
  membershipId?: string;
  classPackId?: string;
  /** Required when pricingSource='drop_in' — pricing plan to invoice for. */
  dropInPlanId?: string;
  bookedByProfileId: string;
}

export interface CancelOptions {
  /** Skip the cancellation-deadline check (admin override). */
  forceRefund?: boolean;
}

export class EnrollmentService {
  constructor(
    private readonly repository: EnrollmentRepository = new EnrollmentRepository(),
    private readonly sessions: ClassSessionService = new ClassSessionService(),
    private readonly schools: SchoolService = new SchoolService(),
    private readonly memberships: MembershipService = new MembershipService(),
    private readonly packs: ClassPackService = new ClassPackService(),
    private readonly schoolMembers: MemberOfSchoolService = new MemberOfSchoolService(),
    private readonly invoices: InvoiceService = new InvoiceService(),
    private readonly plans: PricingPlanService = new PricingPlanService(),
  ) {}

  // ─── Read paths ────────────────────────────────────────────────────────────

  async findById(id: string): Promise<Enrollment> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Enrollment');
    return item;
  }

  async findBySession(sessionId: string, statuses?: EnrollmentStatus[]): Promise<Enrollment[]> {
    return this.repository.findBySession(sessionId, { statuses });
  }

  async findByStudent(
    profileId: string,
    options: { schoolId?: string; statuses?: EnrollmentStatus[] } = {},
  ): Promise<Enrollment[]> {
    return this.repository.findByStudent(profileId, options);
  }

  // ─── Booking ───────────────────────────────────────────────────────────────

  /**
   * Book a student into a session. Runs the eligibility chain and atomically
   * decrements a pack credit when `pricingSource='class_pack'`.
   *
   * Returns the new enrollment, which will be `confirmed` (capacity available)
   * or `waitlisted` (full + waitlist enabled). Throws on any other condition.
   *
   * Eligibility checks (in order):
   *   1. Session exists and is `scheduled` (not cancelled/completed)
   *   2. Booking deadline not passed (`session.starts_at - school.booking_deadline_minutes`)
   *   3. Student is a `member_of_school` for the session's school
   *   4. No active (pending/confirmed/waitlisted) enrollment already exists
   *      for (student, session)
   *   5. Pricing source is valid:
   *      - membership: row exists, status=active, ends_at > now, school matches
   *      - class_pack: row exists, status=active, credits_remaining > 0,
   *        expires_at null OR > now, school matches
   *      - drop_in: allowed; Phase 8 will create an unpaid invoice
   *   6. Capacity check: `confirmed` count < session.capacity →
   *      status=`confirmed`; else if `school.waitlist_enabled` → `waitlisted`;
   *      else 409 SESSION_FULL
   */
  async book(input: BookInput): Promise<Enrollment> {
    const session = await this.sessions.findById(input.sessionId);
    if (session.status !== 'scheduled') {
      throw new ConflictError(`Cannot book a ${session.status} session`);
    }
    const schoolId = bareId(session.school);
    const school = await this.schools.findById(schoolId);

    const now = new Date();
    const startsAt = new Date(session.starts_at);
    const deadlineMin = school.booking_deadline_minutes ?? 0;
    const deadline = new Date(startsAt.getTime() - deadlineMin * 60 * 1000);
    if (now >= deadline) {
      throw new ValidationError('Booking deadline has passed');
    }

    // Student must be a member of the school.
    const member = await this.schoolMembers.findPair(input.studentProfileId, schoolId);
    if (!member) {
      throw new ConflictError('Student is not a member of this school');
    }

    // No duplicate active enrollment.
    const existing = await this.repository.findActiveForSessionAndStudent(
      input.sessionId,
      input.studentProfileId,
    );
    if (existing) {
      throw new ConflictError(
        `An active enrollment already exists for this session (${existing.status})`,
      );
    }

    // Validate pricing source.
    const { membershipRid, classPackRid } = await this.validatePricing(input, schoolId);

    // Capacity / waitlist.
    const confirmedCount = await this.repository.countBySessionAndStatus(
      input.sessionId,
      'confirmed',
    );
    let status: EnrollmentStatus;
    if (confirmedCount < session.capacity) {
      status = 'confirmed';
    } else if (school.waitlist_enabled) {
      status = 'waitlisted';
    } else {
      throw new ConflictError('Session is full and waitlist is disabled');
    }

    const payload: CreateEnrollmentDto = sanitizeEnrollmentInput({
      status,
      booked_at: now.toISOString(),
      booked_by: `profiles:${input.bookedByProfileId}`,
      student: `profiles:${input.studentProfileId}`,
      session: `class_sessions:${input.sessionId}`,
      membership: membershipRid,
      class_pack: classPackRid,
    } as CreateEnrollmentDto);
    const created = await this.repository.create(payload);
    const enrollmentId = bareId((created as { id: unknown }).id);

    // If confirmed via class pack, atomically decrement credit + ledger.
    if (status === 'confirmed' && input.pricingSource === 'class_pack' && input.classPackId) {
      try {
        await this.packs.decrement(input.classPackId, 'enrollment', enrollmentId);
      } catch (err) {
        // Race or pack invariant violated — roll back the enrollment.
        await this.repository.update(enrollmentId, { status: 'cancelled' });
        throw new ConflictError(
          `Pack credit could not be decremented; enrollment cancelled: ${(err as Error).message}`,
        );
      }
    }

    // Phase 8 wiring: drop-in confirmations create an unpaid invoice for the
    // drop-in plan price. Failure is logged (not thrown) so an invoice issue
    // never blocks the enrollment.
    if (
      status === 'confirmed' &&
      input.pricingSource === 'drop_in' &&
      input.dropInPlanId
    ) {
      try {
        const plan = await this.plans.getActiveOfKind(input.dropInPlanId, 'drop_in');
        if (bareId(plan.school) !== schoolId) {
          throw new ConflictError('Drop-in plan belongs to a different school');
        }
        await this.invoices.createForPlan({
          planId: input.dropInPlanId,
          studentProfileId: input.studentProfileId,
          schoolId,
          description: `Drop-in: ${plan.name}`,
        });
      } catch (err) {
        logger.error(
          { err, enrollment_id: enrollmentId },
          'Failed to create drop-in invoice (enrollment kept; admin can re-issue)',
        );
      }
    }

    publishEnrollmentEvent(
      status === 'confirmed' ? 'enrollments.confirmed' : 'enrollments.waitlisted',
      { id: enrollmentId, session: input.sessionId, student: input.studentProfileId },
    );

    if (input.bookedByProfileId !== input.studentProfileId) {
      await auditService.record({
        action: 'enrollment.manual',
        actor: input.bookedByProfileId,
        target_kind: 'enrollment',
        target_id: enrollmentId,
        details: JSON.stringify({
          session_id: input.sessionId,
          student_profile_id: input.studentProfileId,
          pricing_source: input.pricingSource,
        }),
        scope: { schoolId },
      });
    }

    return created;
  }

  // ─── Cancellation ──────────────────────────────────────────────────────────

  /**
   * Cancel an enrollment. The cancellation deadline (`school.cancellation_hours`)
   * governs whether the pack credit is refunded. After cancelling a
   * `confirmed` enrollment, promote the oldest waitlisted enrollee to
   * `confirmed` (with the same atomic pack-credit handling if applicable).
   */
  async cancel(
    enrollmentId: string,
    actorProfileId: string,
    options: CancelOptions = {},
  ): Promise<Enrollment> {
    const current = await this.findById(enrollmentId);
    if (!canTransition(current.status, 'cancelled')) {
      throw new ConflictError(`Cannot cancel an enrollment in status '${current.status}'`);
    }

    const session = await this.sessions.findById(bareId(current.session));
    const schoolId = bareId(session.school);
    const school = await this.schools.findById(schoolId);
    const wasConfirmed = current.status === 'confirmed';

    // Decide refund eligibility.
    const cancellationHours = school.cancellation_hours ?? 0;
    const startsAt = new Date(session.starts_at);
    const deadline = new Date(startsAt.getTime() - cancellationHours * 60 * 60 * 1000);
    const beforeDeadline = new Date() <= deadline;
    const shouldRefund = options.forceRefund || beforeDeadline;

    const updated = await this.repository.update(enrollmentId, { status: 'cancelled' });
    if (!updated) throw new NotFoundError('Enrollment');

    // Refund a pack credit if this enrollment used one and we're refunding.
    if (shouldRefund && current.class_pack) {
      const packId = bareId(current.class_pack);
      try {
        await this.packs.increment(packId, 'cancellation_refund', enrollmentId);
      } catch (err) {
        // Refund failure (pack already at credits_total, etc.) — log + continue.
        await auditService.record({
          action: 'enrollment.refund_failed',
          actor: actorProfileId,
          target_kind: 'enrollment',
          target_id: enrollmentId,
          details: JSON.stringify({ pack_id: packId, error: (err as Error).message }),
          scope: { schoolId },
        });
      }
    }

    publishEnrollmentEvent('enrollments.cancelled', {
      id: enrollmentId,
      cancelled_by: actorProfileId,
      refunded: shouldRefund,
      was_status: current.status,
    });

    if (actorProfileId !== bareId(current.student)) {
      await auditService.record({
        action: 'enrollment.cancelled',
        actor: actorProfileId,
        target_kind: 'enrollment',
        target_id: enrollmentId,
        scope: { schoolId },
      });
    }

    // Promote the oldest waitlisted enrollee to confirmed if there's room
    // (capacity opened up because we cancelled a confirmed).
    if (wasConfirmed) {
      await this.tryPromoteWaitlist(bareId(current.session));
    }

    return updated;
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  /**
   * Look up the oldest waitlisted enrollment for a session and promote it
   * to `confirmed`, atomically decrementing a pack credit if it used one.
   * If the credit cannot be decremented (pack expired/exhausted), the
   * waitlisted enrollment stays put and a warning is logged.
   */
  private async tryPromoteWaitlist(sessionId: string): Promise<void> {
    const next = await this.repository.findOldestWaitlisted(sessionId);
    if (!next) return;
    const id = bareId((next as { id: unknown }).id);

    if (next.class_pack) {
      const packId = bareId(next.class_pack);
      try {
        await this.packs.decrement(packId, 'enrollment', id);
      } catch (err) {
        await auditService.record({
          action: 'enrollment.waitlist_promotion_failed',
          actor: 'system',
          target_kind: 'enrollment',
          target_id: id,
          details: JSON.stringify({ pack_id: packId, error: (err as Error).message }),
        });
        return;
      }
    }
    await this.repository.update(id, { status: 'confirmed' });
    publishEnrollmentEvent('enrollments.waitlist_promoted', { id, session: sessionId });
  }

  /**
   * Validate the supplied pricing source and return the SurrealDB record ids
   * to write on the enrollment row (or undefined for drop-in).
   */
  private async validatePricing(
    input: BookInput,
    schoolId: string,
  ): Promise<{ membershipRid?: string; classPackRid?: string }> {
    if (input.pricingSource === 'membership') {
      if (!input.membershipId) {
        throw new ValidationError('membership_id is required for pricing_source=membership');
      }
      const m = await this.memberships.findById(input.membershipId);
      if (m.status !== 'active') throw new ValidationError(`Membership status is '${m.status}'`);
      if (new Date(m.ends_at) <= new Date()) throw new ValidationError('Membership has expired');
      if (bareId(m.school) !== schoolId) {
        throw new ConflictError('Membership belongs to a different school');
      }
      if (bareId(m.student) !== input.studentProfileId) {
        throw new ConflictError('Membership does not belong to this student');
      }
      return { membershipRid: `memberships:${input.membershipId}` };
    }
    if (input.pricingSource === 'class_pack') {
      if (!input.classPackId) {
        throw new ValidationError('class_pack_id is required for pricing_source=class_pack');
      }
      const p = await this.packs.findById(input.classPackId);
      if (p.status !== 'active') throw new ValidationError(`Class pack status is '${p.status}'`);
      if (p.credits_remaining < 1) throw new ValidationError('Class pack has no credits remaining');
      if (p.expires_at && new Date(p.expires_at) <= new Date()) {
        throw new ValidationError('Class pack has expired');
      }
      if (bareId(p.school) !== schoolId) {
        throw new ConflictError('Class pack belongs to a different school');
      }
      if (bareId(p.student) !== input.studentProfileId) {
        throw new ConflictError('Class pack does not belong to this student');
      }
      return { classPackRid: `class_packs:${input.classPackId}` };
    }
    if (input.pricingSource === 'drop_in') {
      // Drop-in is allowed; Phase 8 will create the unpaid invoice on the
      // booked event. Nothing to attach to the enrollment row beyond the
      // booked_by/student/session links.
      return {};
    }
    throw new AppError('Unknown pricing source', 400, 'INVALID_PRICING_SOURCE');
  }
}
