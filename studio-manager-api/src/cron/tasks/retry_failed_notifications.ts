import { logger } from '../../config/logger';
import { NotificationService } from '../../features/notifications/service';
import { retrySend } from '../../notifications/dispatcher';

/** Max retry attempts before giving up. */
const MAX_ATTEMPTS = 3;

/** Only retry failures from the last N ms (avoid resurrecting old failures). */
const RETRY_WINDOW_MS = 60 * 60 * 1000; // 1 hour

/**
 * Cron task — every 15 minutes, find failed notifications eligible for
 * retry and re-send them. Updates the row in place (status flips to 'sent'
 * or stays 'failed' with attempts++).
 *
 * Hand-written post-scaffold (elykit `add-task` is interactive).
 */
export async function retryFailedNotificationsTask(): Promise<void> {
  const start = Date.now();
  const service = new NotificationService();
  try {
    const candidates = await service.findFailedForRetry(MAX_ATTEMPTS, RETRY_WINDOW_MS);
    let retried = 0;
    let succeeded = 0;
    let stillFailed = 0;
    for (const n of candidates) {
      const id = service.bareId((n as { id: unknown }).id);
      retried++;
      try {
        await retrySend(id);
        const after = await service.findById(id);
        if (after.status === 'sent') succeeded++;
        else stillFailed++;
      } catch (err) {
        stillFailed++;
        logger.warn({ err, id }, 'retry_failed_notifications: retry threw');
      }
    }
    logger.info(
      { retried, succeeded, stillFailed, ms: Date.now() - start },
      'retry_failed_notifications done',
    );
  } catch (err) {
    logger.error({ err }, 'retry_failed_notifications failed');
  }
}
