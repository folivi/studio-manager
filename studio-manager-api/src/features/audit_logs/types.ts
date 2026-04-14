// ─── Model ───────────────────────────────────────────────────────────────────

export interface AuditLog {
  id: string;
  /** SNAKE_DOT identifier, e.g. 'member.role_changed', 'payment.recorded'. */
  action: string;
  /** Profile id of the actor (full record id, e.g. `profiles:abc`). */
  actor: string;
  /** Kind of the target entity, e.g. 'member', 'session', 'invoice'. */
  target_kind: string;
  /** Bare id of the target entity (no table prefix). */
  target_id: string;
  details?: string;
  occurred_at: string;
  organization?: string;
  school?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

/**
 * Audit rows are append-only and only ever written by `auditService.record(...)`
 * which is itself called from inside other services. There is NO public HTTP
 * Create/Update DTO — the controller exposes reads only.
 */
export interface CreateAuditLogDto {
  action: string;
  actor: string;
  target_kind: string;
  target_id: string;
  details?: string;
  occurred_at: string;
  organization?: string;
  school?: string;
}

// ─── Table constants ─────────────────────────────────────────────────────────

export type AuditLogTable = 'audit_logs';
export const AUDITLOG_TABLE: AuditLogTable = 'audit_logs';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeAuditLogInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
