import { publishEvent } from '../../config/messaging';

export const AUDIT_LOGS_STREAM = 'audit_logs';
export const AUDIT_LOGS_TOPIC = 'events';

// Audit logs are append-only; only `recorded` is meaningful.
export type AuditLogEventType = 'audit_logs.recorded';

export function publishAuditLogEvent(
  type: AuditLogEventType,
  payload: { id: string; [key: string]: unknown },
): void {
  publishEvent(AUDIT_LOGS_STREAM, AUDIT_LOGS_TOPIC, type, payload);
}
