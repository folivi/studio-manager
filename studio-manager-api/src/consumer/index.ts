import { connectDatabase } from '../config/database';
import { connectMessaging, ensureStreamAndTopic, getMessaging, startConsumer } from '../config/messaging';
import { initFirebase } from '../config/auth';
import { initEmail } from '../config/email';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { USERS_STREAM, USERS_TOPIC } from '../features/users/events';
import { handleUserEvents } from './handlers/user-events.handler';
import { handleNotificationEvents } from './handlers/notifications.handler';
import { ENROLLMENTS_STREAM, ENROLLMENTS_TOPIC } from '../features/enrollments/events';
import { CLASS_SESSIONS_STREAM, CLASS_SESSIONS_TOPIC } from '../features/class_sessions/events';
import { MEMBERSHIPS_STREAM, MEMBERSHIPS_TOPIC } from '../features/memberships/events';
import { CLASS_PACKS_STREAM, CLASS_PACKS_TOPIC } from '../features/class_packs/events';
import { PAYMENTS_STREAM, PAYMENTS_TOPIC } from '../features/payments/events';
import { INVOICES_STREAM, INVOICES_TOPIC } from '../features/invoices/events';
import { SUBSCRIPTIONS_STREAM, SUBSCRIPTIONS_TOPIC } from '../features/subscriptions/events';

// ─── Consumer Bootstrap ───────────────────────────────────────────────────────
// Polls all business event streams and dispatches them to the relevant
// handlers. The user-events handler keeps the existing Firebase verification
// email behaviour; the notifications handler runs the Phase 9 dispatcher
// for booking/cancellation/payment/membership notifications.
//
// Run with: bun src/consumer/index.ts
//           bun run consumer

const STREAMS: Array<{ stream: string; topic: string; handler: typeof handleUserEvents }> = [
  { stream: USERS_STREAM, topic: USERS_TOPIC, handler: handleUserEvents },
  { stream: ENROLLMENTS_STREAM, topic: ENROLLMENTS_TOPIC, handler: handleNotificationEvents },
  { stream: CLASS_SESSIONS_STREAM, topic: CLASS_SESSIONS_TOPIC, handler: handleNotificationEvents },
  { stream: MEMBERSHIPS_STREAM, topic: MEMBERSHIPS_TOPIC, handler: handleNotificationEvents },
  { stream: CLASS_PACKS_STREAM, topic: CLASS_PACKS_TOPIC, handler: handleNotificationEvents },
  { stream: PAYMENTS_STREAM, topic: PAYMENTS_TOPIC, handler: handleNotificationEvents },
  { stream: INVOICES_STREAM, topic: INVOICES_TOPIC, handler: handleNotificationEvents },
  { stream: SUBSCRIPTIONS_STREAM, topic: SUBSCRIPTIONS_TOPIC, handler: handleNotificationEvents },
];

async function main(): Promise<void> {
  logger.info({ iggyEnabled: env.IGGY_ENABLED }, 'Starting consumer');

  await connectDatabase();
  await initFirebase();
  await initEmail();

  if (env.IGGY_ENABLED) {
    try {
      await connectMessaging();
      const client = getMessaging();
      if (client) {
        await client.system.ping();
        for (const { stream, topic } of STREAMS) {
          await ensureStreamAndTopic(stream, topic);
        }
        logger.info('Iggy streams and topics ensured');

        for (const { stream, topic, handler } of STREAMS) {
          startConsumer({ streamName: stream, topicName: topic, handler });
          logger.info({ stream, topic }, 'Consumer subscribed');
        }
        logger.info('Consumer started — listening for events on all streams');
      }
    } catch (err) {
      logger.error({ err }, 'Failed to start message consumer');
      process.exit(1);
    }
  } else {
    logger.info('Iggy disabled — consumer running in idle mode');
  }
}

main().catch((err) => {
  logger.fatal({ err }, 'Consumer fatal error');
  process.exit(1);
});
