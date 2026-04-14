import { logger } from '../../config/logger';
import { MembershipService } from '../../features/memberships/service';
import { ClassPackService } from '../../features/class_packs/service';

/** Days ahead to warn for memberships about to expire. */
const EXPIRY_WARN_DAYS = 7;

/**
 * Nightly cron — flips `status='expired'` on memberships and class packs whose
 * end date is in the past. Also emits `memberships.expiring` for memberships
 * whose `ends_at` falls within the next 7 days so the Phase 9 notifications
 * consumer can email the student.
 *
 * Hand-written post-scaffold (elykit `add-task` is strictly interactive).
 */
export async function markExpiredMembershipsAndPacksTask(): Promise<void> {
  const start = Date.now();
  const now = new Date();
  try {
    const memberships = new MembershipService();
    const packs = new ClassPackService();
    const m = await memberships.sweepExpiry(now, EXPIRY_WARN_DAYS);
    const p = await packs.sweepExpiry(now);
    logger.info(
      {
        memberships_expired: m.expired,
        memberships_expiring_soon: m.expiring,
        packs_expired: p.expired,
        ms: Date.now() - start,
      },
      'mark_expired_memberships_and_packs done',
    );
  } catch (err) {
    logger.error({ err }, 'mark_expired_memberships_and_packs failed');
  }
}
