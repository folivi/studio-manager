import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { AuditLog, CreateAuditLogDto } from './types';
import { AUDITLOG_TABLE } from './types';

/**
 * Audit logs are append-only at the application layer — the repository
 * deliberately exposes only `create` and read methods. UPDATE/DELETE are
 * not provided. The HTTP controller returns 405 for those verbs.
 */
export class AuditLogRepository {
  private readonly table = AUDITLOG_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findById(id: string): Promise<AuditLog | null> {
    const [result] = await this.db.query<AuditLog[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as AuditLog[])[0] ?? null;
  }

  async create(data: CreateAuditLogDto): Promise<AuditLog> {
    const [result] = await this.db.query<AuditLog[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as AuditLog[])[0]!;
  }

  /**
   * Filtered list query. All filters are AND-ed. Returns newest first.
   * Page size is the caller's responsibility (passed as `limit` + `offset`).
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
    const params: Record<string, unknown> = {};
    const clauses: string[] = [];

    if (filter.schoolId) {
      clauses.push('school = $school');
      params.school = new StringRecordId(`schools:${filter.schoolId}`);
    }
    if (filter.organizationId) {
      clauses.push('organization = $org');
      params.org = new StringRecordId(`organizations:${filter.organizationId}`);
    }
    if (filter.actorProfileId) {
      clauses.push('actor = $actor');
      params.actor = new StringRecordId(`profiles:${filter.actorProfileId}`);
    }
    if (filter.action) {
      clauses.push('action = $action');
      params.action = filter.action;
    }
    if (filter.targetKind) {
      clauses.push('target_kind = $target_kind');
      params.target_kind = filter.targetKind;
    }
    if (filter.targetId) {
      clauses.push('target_id = $target_id');
      params.target_id = filter.targetId;
    }
    if (filter.from) {
      clauses.push('occurred_at >= $from');
      params.from = filter.from.toISOString();
    }
    if (filter.to) {
      clauses.push('occurred_at <= $to');
      params.to = filter.to.toISOString();
    }

    let query = 'SELECT * FROM audit_logs';
    if (clauses.length > 0) {
      query += ' WHERE ' + clauses.join(' AND ');
    }
    query += ' ORDER BY occurred_at DESC';

    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const offset = Math.max(filter.offset ?? 0, 0);
    query += ` LIMIT ${Math.floor(limit)} START ${Math.floor(offset)}`;

    const [result] = await this.db.query<AuditLog[][]>(query, params);
    return (result ?? []) as AuditLog[];
  }
}
