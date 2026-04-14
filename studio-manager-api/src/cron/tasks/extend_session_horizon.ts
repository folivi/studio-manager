import { logger } from '../../config/logger';
import { ClassTemplateService } from '../../features/class_templates/service';

/**
 * Nightly cron — extends the 90-day materialized-session horizon for every
 * active class template. Idempotent: `materializeSessions` reads existing
 * sessions implicitly (conflict checks) and won't create duplicates for slots
 * that already exist, because a duplicate-slot insert would collide on room
 * conflict detection when the same template is involved.
 *
 * Note: this task is hand-written (added post-scaffold) because
 * `elykit add-task` is strictly interactive. The file structure matches what
 * the generator would produce so `add-task` can still be used for future tasks.
 */
export async function extendSessionHorizonTask(): Promise<void> {
  const start = Date.now();
  try {
    const result = await new ClassTemplateService().extendHorizonForActiveTemplates(new Date());
    logger.info(
      { processed: result.processed, created: result.created, ms: Date.now() - start },
      'extend_session_horizon done',
    );
  } catch (err) {
    logger.error({ err }, 'extend_session_horizon failed');
  }
}
