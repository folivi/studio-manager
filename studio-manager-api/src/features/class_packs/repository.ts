import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { ClassPack, CreateClassPackDto, UpdateClassPackDto } from './types';
import { CLASSPACK_TABLE } from './types';

export class ClassPackRepository {
  private readonly table = CLASSPACK_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<ClassPack[]> {
    const [result] = await this.db.query<ClassPack[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as ClassPack[];
  }

  async findById(id: string): Promise<ClassPack | null> {
    const [result] = await this.db.query<ClassPack[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as ClassPack[])[0] ?? null;
  }

  /** Class packs of a school. Optional status filter. */
  async findBySchool(
    schoolId: string,
    options: { status?: 'active' | 'expired' | 'cancelled' | 'exhausted' } = {},
  ): Promise<ClassPack[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM class_packs WHERE school = $school';
    if (options.status) {
      query += ' AND status = $status';
      params.status = options.status;
    }
    query += ' ORDER BY created_at DESC';
    const [result] = await this.db.query<ClassPack[][]>(query, params);
    return (result ?? []) as ClassPack[];
  }

  /** Packs of a student at a specific school. */
  async findByStudentAndSchool(profileId: string, schoolId: string): Promise<ClassPack[]> {
    const [result] = await this.db.query<ClassPack[][]>(
      `SELECT * FROM class_packs
         WHERE student = $profile AND school = $school
         ORDER BY created_at DESC`,
      {
        profile: new StringRecordId(`profiles:${profileId}`),
        school: new StringRecordId(`schools:${schoolId}`),
      },
    );
    return (result ?? []) as ClassPack[];
  }

  /** Active packs whose expires_at is in the past. Used by the expiry cron. */
  async findExpiredButActive(now: Date): Promise<ClassPack[]> {
    const [result] = await this.db.query<ClassPack[][]>(
      `SELECT * FROM class_packs
         WHERE status = 'active' AND expires_at != NONE AND expires_at <= $now`,
      { now: now.toISOString() },
    );
    return (result ?? []) as ClassPack[];
  }

  /**
   * Atomically decrement a pack's `credits_remaining` by 1 and create a
   * `credit_transactions` ledger entry. Used by the enrollment flow (Phase 6)
   * but exposed here so the pack's invariants live in one place.
   *
   * Surreal does not have CHECK constraints with subqueries, so we enforce
   * `credits_remaining > 0` in the WHERE clause of the UPDATE — if the row
   * is no longer eligible, the UPDATE returns no rows and we throw.
   */
  async decrementCredit(
    packId: string,
    reason: string,
    occurredAt: Date,
    enrollmentId?: string,
  ): Promise<ClassPack> {
    const [updated] = await this.db.query<ClassPack[][]>(
      `BEGIN TRANSACTION;
       LET $pack = (UPDATE $rid SET credits_remaining = credits_remaining - 1
                      WHERE credits_remaining > 0 AND status = 'active'
                      RETURN AFTER);
       IF array::len($pack) == 0 {
         THROW 'PACK_NOT_DECREMENTABLE';
       };
       CREATE credit_transactions CONTENT {
         delta: -1,
         reason: $reason,
         occurred_at: $occurred,
         class_pack: $rid,
         enrollment: $enrollment,
       };
       RETURN $pack;
       COMMIT TRANSACTION;`,
      {
        rid: this.rid(packId),
        reason,
        occurred: occurredAt.toISOString(),
        enrollment: enrollmentId
          ? new StringRecordId(`enrollments:${enrollmentId}`)
          : undefined,
      },
    );
    const row = ((updated ?? []) as ClassPack[])[0];
    if (!row) {
      throw new Error('PACK_NOT_DECREMENTABLE');
    }
    return row;
  }

  /** Inverse of decrementCredit — used on cancellation refunds. */
  async incrementCredit(
    packId: string,
    reason: string,
    occurredAt: Date,
    enrollmentId?: string,
  ): Promise<ClassPack> {
    const [updated] = await this.db.query<ClassPack[][]>(
      `BEGIN TRANSACTION;
       LET $pack = (UPDATE $rid SET credits_remaining = credits_remaining + 1
                      WHERE credits_remaining < credits_total
                      RETURN AFTER);
       IF array::len($pack) == 0 {
         THROW 'PACK_NOT_INCREMENTABLE';
       };
       CREATE credit_transactions CONTENT {
         delta: 1,
         reason: $reason,
         occurred_at: $occurred,
         class_pack: $rid,
         enrollment: $enrollment,
       };
       RETURN $pack;
       COMMIT TRANSACTION;`,
      {
        rid: this.rid(packId),
        reason,
        occurred: occurredAt.toISOString(),
        enrollment: enrollmentId
          ? new StringRecordId(`enrollments:${enrollmentId}`)
          : undefined,
      },
    );
    const row = ((updated ?? []) as ClassPack[])[0];
    if (!row) {
      throw new Error('PACK_NOT_INCREMENTABLE');
    }
    return row;
  }

  async create(data: CreateClassPackDto): Promise<ClassPack> {
    const [result] = await this.db.query<ClassPack[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as ClassPack[])[0]!;
  }

  async update(id: string, data: UpdateClassPackDto): Promise<ClassPack | null> {
    const [result] = await this.db.query<ClassPack[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as ClassPack[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
