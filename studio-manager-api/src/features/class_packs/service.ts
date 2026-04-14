import { ClassPackRepository } from './repository';
import type { ClassPack, CreateClassPackDto, ClassPackStatus } from './types';
import { sanitizeClassPackInput } from './types';
import { NotFoundError, ConflictError, ValidationError } from '../../shared/errors';
import { publishClassPackEvent } from './events';
import { PricingPlanService } from '../pricing_plans/service';
import { MemberOfSchoolService } from '../../relations/member_of_school/service';
import { InvoiceService } from '../invoices/service';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';
import { logger } from '../../config/logger';

export class ClassPackService {
  constructor(
    private readonly repository: ClassPackRepository = new ClassPackRepository(),
    private readonly plans: PricingPlanService = new PricingPlanService(),
    private readonly memberships: MemberOfSchoolService = new MemberOfSchoolService(),
    private readonly invoices: InvoiceService = new InvoiceService(),
  ) {}

  async findById(id: string): Promise<ClassPack> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('ClassPack');
    return item;
  }

  async findBySchool(
    schoolId: string,
    options: { status?: ClassPackStatus } = {},
  ): Promise<ClassPack[]> {
    return this.repository.findBySchool(schoolId, options);
  }

  async findByStudentAndSchool(profileId: string, schoolId: string): Promise<ClassPack[]> {
    return this.repository.findByStudentAndSchool(profileId, schoolId);
  }

  /**
   * Issue a class pack to a student. Validates plan kind=`class_pack`, school
   * match, and student membership. `expires_at` derived from
   * `plan.validity_days` when set, else null (never expires).
   */
  async issue(
    studentProfileId: string,
    schoolId: string,
    planId: string,
    actorProfileId: string,
    startsAt?: string,
  ): Promise<ClassPack> {
    const plan = await this.plans.getActiveOfKind(planId, 'class_pack');
    if (bareId(plan.school) !== schoolId) {
      throw new ConflictError('Plan belongs to a different school');
    }
    const member = await this.memberships.findPair(studentProfileId, schoolId);
    if (!member) {
      throw new ConflictError('Profile is not a member of this school');
    }
    if (!plan.credits || plan.credits < 1) {
      throw new ValidationError('Plan has no credits configured');
    }
    const start = startsAt ? new Date(startsAt) : new Date();
    const expiresAt = plan.validity_days
      ? new Date(start.getTime() + plan.validity_days * 24 * 60 * 60 * 1000).toISOString()
      : undefined;
    const payload: CreateClassPackDto = sanitizeClassPackInput({
      credits_total: plan.credits,
      credits_remaining: plan.credits,
      expires_at: expiresAt,
      status: 'active',
      plan: `pricing_plans:${planId}`,
      student: `profiles:${studentProfileId}`,
      school: `schools:${schoolId}`,
    } as CreateClassPackDto);
    const created = await this.repository.create(payload);
    const id = bareId((created as { id: unknown }).id);

    // Phase 8 wiring: auto-create the unpaid invoice for this pack issue.
    try {
      await this.invoices.createForPlan({
        planId,
        studentProfileId,
        schoolId,
        description: `Class pack: ${plan.name} (${plan.credits} credits)`,
      });
    } catch (err) {
      logger.error({ err, class_pack_id: id }, 'Failed to create invoice for class pack');
    }

    publishClassPackEvent('class_packs.issued', { id });
    await auditService.record({
      action: 'class_pack.issued',
      actor: actorProfileId,
      target_kind: 'class_pack',
      target_id: id,
      details: JSON.stringify({ plan_id: planId, student_profile_id: studentProfileId }),
      scope: { schoolId },
    });
    return created;
  }

  async cancel(id: string, actorProfileId: string): Promise<ClassPack> {
    const current = await this.findById(id);
    if (current.status === 'cancelled') return current;
    if (current.status === 'expired') {
      throw new ConflictError('Cannot cancel an expired pack');
    }
    const updated = await this.repository.update(id, { status: 'cancelled' });
    if (!updated) throw new NotFoundError('ClassPack');
    publishClassPackEvent('class_packs.cancelled', { id });
    await auditService.record({
      action: 'class_pack.cancelled',
      actor: actorProfileId,
      target_kind: 'class_pack',
      target_id: id,
      scope: { schoolId: bareId(current.school) },
    });
    return updated;
  }

  /**
   * Decrement a credit (used by the enrollment flow). Atomic via SurrealDB
   * transaction inside `repository.decrementCredit`. If the credit was the
   * last one, transition to `exhausted`. Optional `enrollmentId` is persisted
   * on the ledger row so the credit movement can be joined back to its cause.
   */
  async decrement(
    packId: string,
    reason: 'enrollment' | 'admin_adjustment',
    enrollmentId?: string,
  ): Promise<ClassPack> {
    const updated = await this.repository.decrementCredit(packId, reason, new Date(), enrollmentId);
    if (updated.credits_remaining === 0) {
      const refreshed = await this.repository.update(packId, { status: 'exhausted' });
      if (refreshed) {
        publishClassPackEvent('class_packs.exhausted', { id: packId });
        return refreshed;
      }
    }
    return updated;
  }

  /** Refund a credit (cancellation refund, admin adjustment). Atomic. */
  async increment(
    packId: string,
    reason: 'cancellation_refund' | 'admin_adjustment',
    enrollmentId?: string,
  ): Promise<ClassPack> {
    const updated = await this.repository.incrementCredit(packId, reason, new Date(), enrollmentId);
    // If a previously-exhausted pack got a refund, flip back to active.
    if (updated.status === 'exhausted' && updated.credits_remaining > 0) {
      const refreshed = await this.repository.update(packId, { status: 'active' });
      if (refreshed) return refreshed;
    }
    return updated;
  }

  /** Cron entry point: flip expired packs and forfeit remaining credits. */
  async sweepExpiry(now: Date): Promise<{ expired: number }> {
    const expired = await this.repository.findExpiredButActive(now);
    for (const p of expired) {
      const id = bareId((p as { id: unknown }).id);
      await this.repository.update(id, { status: 'expired' });
      publishClassPackEvent('class_packs.expired', { id, forfeited_credits: p.credits_remaining });
    }
    return { expired: expired.length };
  }
}
