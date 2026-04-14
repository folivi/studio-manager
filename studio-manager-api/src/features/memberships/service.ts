import { MembershipRepository } from './repository';
import type { Membership, CreateMembershipDto } from './types';
import { sanitizeMembershipInput } from './types';
import { NotFoundError, ConflictError } from '../../shared/errors';
import { publishMembershipEvent } from './events';
import { PricingPlanService } from '../pricing_plans/service';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { InvoiceService } from '../invoices/service';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';
import { logger } from '../../config/logger';

export class MembershipService {
  constructor(
    private readonly repository: MembershipRepository = new MembershipRepository(),
    private readonly plans: PricingPlanService = new PricingPlanService(),
    private readonly memberships: MemberOfSchoolService = new MemberOfSchoolService(),
    private readonly invoices: InvoiceService = new InvoiceService(),
  ) {}

  async findById(id: string): Promise<Membership> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('Membership');
    return item;
  }

  async findBySchool(
    schoolId: string,
    options: { status?: 'active' | 'expired' | 'cancelled' } = {},
  ): Promise<Membership[]> {
    return this.repository.findBySchool(schoolId, options);
  }

  async findByStudentAndSchool(profileId: string, schoolId: string): Promise<Membership[]> {
    return this.repository.findByStudentAndSchool(profileId, schoolId);
  }

  /**
   * Issue a membership to a student. Validates:
   * - the plan exists, is active, and is of kind=`membership`
   * - the student profile is a member of the school (any role)
   *
   * Computes `ends_at = starts_at + plan.validity_days days`. Status starts
   * `active`. Phase 8 will create the corresponding unpaid invoice when the
   * payments feature lands; for MVP-Phase-5 we simply issue the row and
   * `payments` will hook into `memberships.issued` events later.
   */
  async issue(
    studentProfileId: string,
    schoolId: string,
    planId: string,
    actorProfileId: string,
    startsAt?: string,
  ): Promise<Membership> {
    const plan = await this.plans.getActiveOfKind(planId, 'membership');
    if (bareId(plan.school) !== schoolId) {
      throw new ConflictError('Plan belongs to a different school');
    }
    const member = await this.memberships.findPair(studentProfileId, schoolId);
    if (!member) {
      throw new ConflictError('Profile is not a member of this school');
    }
    const start = startsAt ? new Date(startsAt) : new Date();
    const validity = plan.validity_days ?? 30;
    const end = new Date(start.getTime() + validity * 24 * 60 * 60 * 1000);
    const payload: CreateMembershipDto = sanitizeMembershipInput({
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      status: 'active',
      plan: `pricing_plans:${planId}`,
      student: `profiles:${studentProfileId}`,
      school: `schools:${schoolId}`,
    } as CreateMembershipDto);
    const created = await this.repository.create(payload);
    const id = bareId((created as { id: unknown }).id);

    // Phase 8 wiring: auto-create the unpaid invoice. Failure is logged
    // (not thrown) so an invoice issue never blocks the membership itself —
    // an admin can create the invoice manually if needed.
    try {
      await this.invoices.createForPlan({
        planId,
        studentProfileId,
        schoolId,
        description: `Membership: ${plan.name}`,
      });
    } catch (err) {
      logger.error({ err, membership_id: id }, 'Failed to create invoice for membership');
    }

    publishMembershipEvent('memberships.issued', { id });
    await auditService.record({
      action: 'membership.issued',
      actor: actorProfileId,
      target_kind: 'membership',
      target_id: id,
      details: JSON.stringify({ plan_id: planId, student_profile_id: studentProfileId }),
      scope: { schoolId },
    });
    return created;
  }

  async cancel(id: string, actorProfileId: string): Promise<Membership> {
    const current = await this.findById(id);
    if (current.status === 'cancelled') return current;
    if (current.status === 'expired') {
      throw new ConflictError('Cannot cancel an expired membership');
    }
    const updated = await this.repository.update(id, { status: 'cancelled' });
    if (!updated) throw new NotFoundError('Membership');
    publishMembershipEvent('memberships.cancelled', { id });
    await auditService.record({
      action: 'membership.cancelled',
      actor: actorProfileId,
      target_kind: 'membership',
      target_id: id,
      scope: { schoolId: bareId(current.school) },
    });
    return updated;
  }

  /** Cron entry point: mark expired memberships and emit warnings for those expiring soon. */
  async sweepExpiry(now: Date, warnDays: number): Promise<{ expired: number; expiring: number }> {
    const expired = await this.repository.findExpiredButActive(now);
    for (const m of expired) {
      const id = bareId((m as { id: unknown }).id);
      await this.repository.update(id, { status: 'expired' });
      publishMembershipEvent('memberships.expired', { id });
    }
    const expiring = await this.repository.findExpiringSoon(now, warnDays);
    for (const m of expiring) {
      const id = bareId((m as { id: unknown }).id);
      publishMembershipEvent('memberships.expiring', { id, ends_at: m.ends_at });
    }
    return { expired: expired.length, expiring: expiring.length };
  }
}
