import { Elysia } from 'elysia';
import { cron } from '@elysiajs/cron';
import { extendSessionHorizonTask } from './tasks/extend_session_horizon';
import { markExpiredMembershipsAndPacksTask } from './tasks/mark_expired_memberships_and_packs';
import { markExpiredSubscriptionsTask } from './tasks/mark_expired_subscriptions';
import { retryFailedNotificationsTask } from './tasks/retry_failed_notifications';
import { subscriptionRenewalRemindersTask } from './tasks/subscription_renewal_reminders';

/**
 * Registered cron tasks. To add a new task use `elykit add-task` (interactive);
 * it will append a new `.use(cron(...))` call below.
 */
export const cronPlugin = new Elysia({ name: 'cron' })
  .use(
    cron({
      name: 'extend_session_horizon',
      // Nightly at 02:00 UTC.
      pattern: '0 2 * * *',
      run: extendSessionHorizonTask,
    }),
  )
  .use(
    cron({
      name: 'mark_expired_memberships_and_packs',
      // Nightly at 03:00 UTC.
      pattern: '0 3 * * *',
      run: markExpiredMembershipsAndPacksTask,
    }),
  )
  .use(
    cron({
      name: 'retry_failed_notifications',
      // Every 15 minutes.
      pattern: '*/15 * * * *',
      run: retryFailedNotificationsTask,
    }),
  )
  .use(
    cron({
      name: 'mark_expired_subscriptions',
      // Daily at 04:00 UTC — sweep past-`ends_at` subscriptions to `expired`.
      pattern: '0 4 * * *',
      run: markExpiredSubscriptionsTask,
    }),
  )
  .use(
    cron({
      name: 'subscription_renewal_reminders',
      // Daily at 09:00 UTC — publishes `subscription.renewal_due` for T-30 / T-7.
      pattern: '0 9 * * *',
      run: subscriptionRenewalRemindersTask,
    }),
  );
