import { AuditLogRepository } from './repository';
import type { AuditLog, CreateAuditLogDto } from './types';
import { sanitizeAuditLogInput } from './types';
import { NotFoundError } from '../../shared/errors';
import { publishAuditLogEvent } from './events';
import { bareId } from '../../shared/identity';

/**
 * Append-only audit log service.
 *
 * `record(...)` is the only write entry point and is invoked from inside
 * other services (via `src/shared/audit.ts`). Reads are paginated and
 * filterable via `findFiltered(...)`. There is intentionally no
 * `update`/`delete`.
 */
export interface RecordInput {
  action: string;
  /** Profile id of the actor (bare). */
  actorProfileId: string;
  targetKind: string;
  targetId: string;
  details?: string;
  occurredAt?: string;
  schoolId?: string;
  organizationId?: string;
}

export class AuditLogService {
  constructor(
    private readonly repository: AuditLogRepository = new AuditLogRepository(),
  ) {}

  async findById(id: string): Promise<AuditLog> {
    const item = await this.repository.findById(id);
    if (!item) throw new NotFoundError('AuditLog');
    return item;
  }

  /**
   * Persist one audit row. Never throws — failures are caught upstream by
   * `auditService.record(...)` so a bad audit write never breaks the action
   * it accompanies.
   */
  async record(input: RecordInput): Promise<AuditLog> {
    const payload: CreateAuditLogDto = sanitizeAuditLogInput({
      action: input.action,
      actor: `profiles:${input.actorProfileId}`,
      target_kind: input.targetKind,
      target_id: input.targetId,
      details: input.details,
      occurred_at: input.occurredAt ?? new Date().toISOString(),
      organization: input.organizationId
        ? `organizations:${input.organizationId}`
        : undefined,
      school: input.schoolId ? `schools:${input.schoolId}` : undefined,
    });
    const created = await this.repository.create(payload);
    publishAuditLogEvent('audit_logs.recorded', {
      id: bareId((created as { id: unknown }).id),
      action: input.action,
    });
    return created;
  }

  /**
   * Paginated, filtered list. `limit` defaults to 50, max 200.
   */
  async findFiltered(filter: {
    schoolId?: string;
    organizationId?: string;
    actorProfileId?: string;
    action?: string;
    targetKind?: string;
    targetId?: string;
    from?: Date;
    to?: Date;
    limit?: number;
    offset?: number;
  }): Promise<AuditLog[]> {
    return this.repository.findFiltered(filter);
  }
}
