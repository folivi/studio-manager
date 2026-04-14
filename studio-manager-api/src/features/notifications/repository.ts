import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Notification, CreateNotificationDto, UpdateNotificationDto } from './types';
import { NOTIFICATION_TABLE } from './types';

export class NotificationRepository {
  private readonly table = NOTIFICATION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Notification[]> {
    const [result] = await this.db.query<Notification[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Notification[];
  }

  async findById(id: string): Promise<Notification | null> {
    const [result] = await this.db.query<Notification[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Notification[])[0] ?? null;
  }

  /** Per-profile inbox (own notifications). Newest first, paginated. */
  async findByProfile(
    profileId: string,
    options: { limit?: number; status?: string } = {},
  ): Promise<Notification[]> {
    const params: Record<string, unknown> = {
      profile: new StringRecordId(`profiles:${profileId}`),
    };
    let query = 'SELECT * FROM notifications WHERE profile = $profile';
    if (options.status) {
      query += ' AND status = $status';
      params.status = options.status;
    }
    query += ' ORDER BY created_at DESC';
    if (options.limit && options.limit > 0) {
      query += ` LIMIT ${Math.floor(options.limit)}`;
    }
    const [result] = await this.db.query<Notification[][]>(query, params);
    return (result ?? []) as Notification[];
  }

  /** Per-school audit list. */
  async findBySchool(
    schoolId: string,
    options: { limit?: number; status?: string } = {},
  ): Promise<Notification[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM notifications WHERE school = $school';
    if (options.status) {
      query += ' AND status = $status';
      params.status = options.status;
    }
    query += ' ORDER BY created_at DESC';
    if (options.limit && options.limit > 0) {
      query += ` LIMIT ${Math.floor(options.limit)}`;
    }
    const [result] = await this.db.query<Notification[][]>(query, params);
    return (result ?? []) as Notification[];
  }

  /**
   * Failed notifications eligible for retry: status='failed' AND attempts < max
   * AND created_at within the retry window (the cron will only re-process
   * recent failures so a permanently-failing send doesn't loop forever).
   */
  async findFailedForRetry(maxAttempts: number, sinceMs: number): Promise<Notification[]> {
    const since = new Date(Date.now() - sinceMs).toISOString();
    const [result] = await this.db.query<Notification[][]>(
      `SELECT * FROM notifications
         WHERE status = 'failed'
           AND attempts < $max
           AND created_at >= $since
         ORDER BY created_at ASC
         LIMIT 200`,
      { max: maxAttempts, since },
    );
    return (result ?? []) as Notification[];
  }

  /** Count of failed notifications in the last N ms — for the dashboard. */
  async countFailedSince(sinceMs: number): Promise<number> {
    const since = new Date(Date.now() - sinceMs).toISOString();
    const result = await this.db.query<Array<Array<{ count: number }>>>(
      `SELECT count() AS count FROM notifications
         WHERE status = 'failed' AND created_at >= $since
         GROUP ALL`,
      { since },
    );
    return result?.[0]?.[0]?.count ?? 0;
  }

  async create(data: CreateNotificationDto): Promise<Notification> {
    const [result] = await this.db.query<Notification[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Notification[])[0]!;
  }

  async update(id: string, data: UpdateNotificationDto): Promise<Notification | null> {
    const [result] = await this.db.query<Notification[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Notification[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
