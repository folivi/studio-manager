import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Membership, CreateMembershipDto, UpdateMembershipDto } from './types';
import { MEMBERSHIP_TABLE } from './types';

export class MembershipRepository {
  private readonly table = MEMBERSHIP_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Membership[]> {
    const [result] = await this.db.query<Membership[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Membership[];
  }

  async findById(id: string): Promise<Membership | null> {
    const [result] = await this.db.query<Membership[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Membership[])[0] ?? null;
  }

  /** All memberships of a school. Optional status filter. */
  async findBySchool(
    schoolId: string,
    options: { status?: 'active' | 'expired' | 'cancelled' } = {},
  ): Promise<Membership[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM memberships WHERE school = $school';
    if (options.status) {
      query += ' AND status = $status';
      params.status = options.status;
    }
    query += ' ORDER BY ends_at DESC';
    const [result] = await this.db.query<Membership[][]>(query, params);
    return (result ?? []) as Membership[];
  }

  /** Memberships of a student at a specific school. */
  async findByStudentAndSchool(profileId: string, schoolId: string): Promise<Membership[]> {
    const [result] = await this.db.query<Membership[][]>(
      `SELECT * FROM memberships
         WHERE student = $profile AND school = $school
         ORDER BY ends_at DESC`,
      {
        profile: new StringRecordId(`profiles:${profileId}`),
        school: new StringRecordId(`schools:${schoolId}`),
      },
    );
    return (result ?? []) as Membership[];
  }

  /**
   * Memberships whose ends_at is in the past and whose status is still
   * `active` — used by the nightly expiry cron.
   */
  async findExpiredButActive(now: Date): Promise<Membership[]> {
    const [result] = await this.db.query<Membership[][]>(
      `SELECT * FROM memberships WHERE status = 'active' AND ends_at <= $now`,
      { now: now.toISOString() },
    );
    return (result ?? []) as Membership[];
  }

  /** Memberships expiring within the warning window (active, ends_at within next N days). */
  async findExpiringSoon(now: Date, days: number): Promise<Membership[]> {
    const horizon = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const [result] = await this.db.query<Membership[][]>(
      `SELECT * FROM memberships
         WHERE status = 'active' AND ends_at > $now AND ends_at <= $horizon`,
      { now: now.toISOString(), horizon: horizon.toISOString() },
    );
    return (result ?? []) as Membership[];
  }

  async create(data: CreateMembershipDto): Promise<Membership> {
    const [result] = await this.db.query<Membership[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Membership[])[0]!;
  }

  async update(id: string, data: UpdateMembershipDto): Promise<Membership | null> {
    const [result] = await this.db.query<Membership[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Membership[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
