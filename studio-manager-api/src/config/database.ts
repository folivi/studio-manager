import { Surreal } from 'surrealdb';
import { env } from './env';
import { logger } from './logger';

export const db = new Surreal();

// ─── Retry helper ─────────────────────────────────────────────────────────────

async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 5,
  delayMs = 2000,
  label = 'operation',
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const wait = delayMs * attempt;
        logger.warn({ attempt, maxAttempts, wait, label }, `${label} failed, retrying…`);
        await new Promise<void>((r) => setTimeout(r, wait));
      }
    }
  }
  throw lastError;
}

// ─── Database ─────────────────────────────────────────────────────────────────

export async function connectDatabase(): Promise<void> {
  await withRetry(
    async () => {
      await db.connect(env.SURREALDB_URL);
      await db.signin({ username: env.SURREALDB_USER, password: env.SURREALDB_PASS });
      await db.use({ namespace: env.SURREALDB_NAMESPACE, database: env.SURREALDB_DATABASE });
    },
    5, 2000, 'SurrealDB',
  );
  logger.info('SurrealDB connected');
}

export async function disconnectDatabase(): Promise<void> {
  await db.close();
}
