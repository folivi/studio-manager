import { buildApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { connectStorage } from './config/storage';
import { connectMessaging } from './config/messaging';
import { initFirebase } from './config/auth';
import { env } from './config/env';
import { logger } from './config/logger';

async function main(): Promise<void> {
  await connectDatabase();
  await connectStorage();
  if (env.IGGY_ENABLED) {
    try {
      await connectMessaging();
    } catch (err) {
      logger.warn({ err }, 'Iggy unavailable — messaging disabled');
    }
  }
  await initFirebase();

  const app = buildApp();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down gracefully…');
    try {
      await app.stop();
      await disconnectDatabase();
      logger.info('Clean exit');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));

  app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'Elysia running');
  });
}

main().catch((err) => {
  logger.fatal({ err }, 'Fatal error');
  process.exit(1);
});
