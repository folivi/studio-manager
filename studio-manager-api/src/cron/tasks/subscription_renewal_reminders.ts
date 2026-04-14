import { logger } from '../../config/logger';
import { db } from '../../config/database';
import { bareId } from '../../shared/identity';
import { publishSubscriptionEvent } from '../../features/subscriptions/events';

/**
 * Daily cron — publishes `subscription.renewal_due` for every active,
 * non-cancelled subscription whose `ends_at` falls inside the T-30 or T-7
 * window. The notifications consumer turns each event into a reminder
 * email. Cancelled / past_due / pending / expired subs are skipped
 * (cancelled orgs get the expiry-warning flow instead).
 *
 * Idempotency: we don't persist which reminders have been sent, so if the
 * cron runs twice in the same day we'd emit twice. Acceptable because the
 * notifications pipeline persists each attempt as its own `notifications`
 * row — operators can de-duplicate from there if needed.
 */
export async function subscriptionRenewalRemindersTask(): Promise<void> {
  const start = Date.now();
  try {
    await emitForWindow(29, 30, 30);
    await emitForWindow(6, 7, 7);
    logger.info({ ms: Date.now() - start }, 'subscription_renewal_reminders done');
  } catch (err) {
    logger.error({ err }, 'subscription_renewal_reminders failed');
  }
}

/**
 * Publish `subscription.renewal_due` with the given `daysRemaining` for
 * every subscription whose `ends_at - now()` falls in `[minDaysAhead,
 * maxDaysAhead)`.
 *
 * The window is expressed using `ends_at BETWEEN now+min AND now+max` so
 * duration arithmetic happens in SurrealDB. Note the upper bound is
 * *exclusive* in intent but `BETWEEN` is inclusive — the 1-day window
 * should mean "between 29 and 30 days from now" catches every row once
 * per cron run (daily schedule), so a little overlap at the boundary is
 * fine.
 */
async function emitForWindow(minDaysAhead: number, maxDaysAhead: number, daysRemaining: number): Promise<void> {
  const result = await db.query<[Array<{ id: unknown; organization: unknown }>]>(
    `SELECT id, organization FROM subscriptions
       WHERE status = 'active'
         AND cancel_at_period_end = false
         AND ends_at >= time::now() + ${minDaysAhead}d
         AND ends_at < time::now() + ${maxDaysAhead + 1}d`,
  );
  const rows = result?.[0] ?? [];
  for (const row of rows) {
    const subId = bareId(row.id);
    const orgId = bareId(row.organization);
    publishSubscriptionEvent('subscription.renewal_due', {
      id: subId,
      organizationId: orgId,
      days_remaining: daysRemaining,
    });
  }
}
