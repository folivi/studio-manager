/**
 * Audit logging facade.
 *
 * Phase 10 replaced the Phase-0 log-only stub with real persistence into the
 * `audit_logs` feature. The shape of the public `auditService.record(event)`
 * function is unchanged, so every Phase 2-9 call site continues to work
 * without modification.
 *
 * Contract:
 *   - Never throws — audit failures MUST NOT break the user-visible action
 *     they accompany. Errors are logged at WARN level and swallowed.
 *   - Stamps `occurred_at` to the wall clock at call time.
 *   - Mirrors the action to the structured logger (`[audit] <action>`) so
 *     audit attempts remain visible in dev logs even if the DB is unavailable.
 */

import { logger } from '../config/logger';
import { AuditLogService } from '../features/audit_logs/service';

/**
 * Scope stamped on an audit entry. Lets later audit queries filter by org
 * or school. Inlined here so audit.ts has no dependency on the (removed)
 * shared/scope.ts — audit scope is a data field, not an RBAC construct.
 */
export interface AuditScope {
  organizationId?: string;
  schoolId?: string;
}

export interface AuditEvent {
  /** SNAKE_DOT action identifier, e.g. 'member.role_changed' */
  action: string;
  /**
   * Profile id of the actor (bare, no table prefix). NEVER a user id —
   * the `users` table is an internal auth shadow and never appears in
   * audit trails or any response. If the caller only has a user id at
   * the call site, they should resolve to the profile first via
   * `resolveProfileId(authUser)` from `identity.ts`.
   */
  actor: string;
  /** kind of the target entity, e.g. 'member', 'session', 'invoice' */
  target_kind: string;
  /** id of the target entity (bare, no table prefix) */
  target_id: string;
  /** Free-form details — usually a JSON string */
  details?: string;
  /** Org/school the action belongs to */
  scope?: AuditScope;
}

const _service = new AuditLogService();

export const auditService = {
  /** Record an audit entry. Never throws. */
  async record(event: AuditEvent): Promise<void> {
    // Mirror to the structured logger first so the attempt is visible even
    // if the DB write fails.
    logger.info(
      {
        audit: true,
        action: event.action,
        actor: event.actor,
        target_kind: event.target_kind,
        target_id: event.target_id,
        details: event.details,
        scope: event.scope,
      },
      `[audit] ${event.action}`,
    );

    // The Phase 0 stub allowed `actor: 'system'` for cron-driven flows.
    // The real audit_logs schema requires `actor` to be a profile id (FK
    // to `profiles`). Skip persistence for synthetic actors so cron jobs
    // and tests can still call this without a profile id.
    if (event.actor === 'system' || !event.actor) {
      return;
    }

    try {
      await _service.record({
        action: event.action,
        actorProfileId: event.actor,
        targetKind: event.target_kind,
        targetId: event.target_id,
        details: event.details,
        schoolId: event.scope?.schoolId,
        organizationId: event.scope?.organizationId,
      });
    } catch (err) {
      // Defensive: a DB failure here must not break the upstream action.
      logger.warn({ err, action: event.action }, 'auditService.record persist failed');
    }
  },
};
