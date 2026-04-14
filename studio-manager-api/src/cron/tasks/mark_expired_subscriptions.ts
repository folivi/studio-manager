import { logger } from '../../config/logger';
import { db } from '../../config/database';
import { bareId } from '../../shared/identity';
import { auditService } from '../../shared/audit';
import { publishSubscriptionEvent } from '../../features/subscriptions/events';

/**
 * Nightly cron — flips `status='expired'` on every `subscriptions` row
 * whose `ends_at < now()` AND `status ∈ {active, cancelled, past_due}`.
 * `pending` rows are left alone (abandoned Checkout sessions, handled
 * separately), `expired` rows are idempotent.
 *
 * Emits `subscription.expired` per affected row so the notifications
 * consumer can send the expiry-warning email.
 *
 * Hand-written post-scaffold (elykit `add-task` is strictly interactive).
 */
export async function markExpiredSubscriptionsTask(): Promise<void> {
  const start = Date.now();
  try {
    // Select first so we know which rows we're about to flip (need the
    // ids for audit + event emission). Then UPDATE in one query.
    const result = await db.query<[Array<{ id: unknown; organization: unknown }>]>(
      `SELECT id, organization FROM subscriptions
         WHERE ends_at < time::now()
           AND status IN ['active', 'cancelled', 'past_due']`,
    );
    const rows = result?.[0] ?? [];
    if (rows.length === 0) {
      logger.info({ expired: 0, ms: Date.now() - start }, 'mark_expired_subscriptions done');
      return;
    }

    const ids = rows.map((r) => bareId(r.id));
    await db.query(
      `UPDATE subscriptions SET
          status = 'expired',
          last_event_at = time::now(),
          last_event_id = 'cron:mark_expired_subscriptions:' + <string>time::now()
        WHERE id IN $ids`,
      { ids: ids.map((i) => `subscriptions:${i}`) },
    );

    for (const row of rows) {
      const subId = bareId(row.id);
      const orgId = bareId(row.organization);
      await auditService.record({
        action: 'subscription.expired',
        actor: 'system',
        target_kind: 'subscription',
        target_id: subId,
        scope: { organizationId: orgId },
      });
      publishSubscriptionEvent('subscription.expired', { id: subId, organizationId: orgId });
    }

    logger.info({ expired: rows.length, ms: Date.now() - start }, 'mark_expired_subscriptions done');
  } catch (err) {
    logger.error({ err }, 'mark_expired_subscriptions failed');
  }
}
