import type { EventEnvelope } from '../../config/messaging';
import { logger } from '../../config/logger';
import { handleEvent } from '../../notifications/dispatcher';

/**
 * Generic notifications handler — every business stream this consumer
 * subscribes to passes its envelopes here. The dispatcher picks up the
 * events it cares about and ignores the rest.
 */
export async function handleNotificationEvents(envelope: EventEnvelope): Promise<void> {
  const log = logger.child({ handler: 'notifications', eventType: envelope.type });
  try {
    await handleEvent(envelope);
  } catch (err) {
    log.error({ err }, 'Notification dispatcher failed');
  }
}
