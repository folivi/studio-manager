import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { MemberOfSchool, CreateMemberOfSchoolDto, UpdateMemberOfSchoolDto } from './types';
import { MEMBER_OF_SCHOOL_TABLE, MEMBER_OF_SCHOOL_IN_TABLE, MEMBER_OF_SCHOOL_OUT_TABLE } from './types';

export class MemberOfSchoolRepository {
  private readonly table = MEMBER_OF_SCHOOL_TABLE;
  private readonly inTable = MEMBER_OF_SCHOOL_IN_TABLE;
  private readonly outTable = MEMBER_OF_SCHOOL_OUT_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  private inRid(id: string): StringRecordId {
    return new StringRecordId(this.inTable + ':' + id);
  }

  private outRid(id: string): StringRecordId {
    return new StringRecordId(this.outTable + ':' + id);
  }

  async relate(inId: string, outId: string, data: Omit<CreateMemberOfSchoolDto, 'in' | 'out'> = {} as any): Promise<MemberOfSchool> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'RELATE $in -> type::table($table) -> $out CONTENT $data RETURN AFTER',
      {
        in: this.inRid(inId),
        table: this.table,
        out: this.outRid(outId),
        data,
      },
    );
    return ((result ?? []) as MemberOfSchool[])[0]!;
  }

  async findAll(): Promise<MemberOfSchool[]> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as MemberOfSchool[];
  }

  async findById(id: string): Promise<MemberOfSchool | null> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as MemberOfSchool[])[0] ?? null;
  }

  async findByProfile(profileId: string): Promise<MemberOfSchool[]> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'SELECT * FROM type::table($table) WHERE in = $inRid',
      { table: this.table, inRid: this.inRid(profileId) },
    );
    return (result ?? []) as MemberOfSchool[];
  }

  async findBySchool(schoolId: string): Promise<MemberOfSchool[]> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'SELECT * FROM type::table($table) WHERE out = $outRid',
      { table: this.table, outRid: this.outRid(schoolId) },
    );
    return (result ?? []) as MemberOfSchool[];
  }

  /** Find the single membership row for (profile, school), or null. */
  async findPair(profileId: string, schoolId: string): Promise<MemberOfSchool | null> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'SELECT * FROM type::table($table) WHERE in = $inRid AND out = $outRid LIMIT 1',
      { table: this.table, inRid: this.inRid(profileId), outRid: this.outRid(schoolId) },
    );
    return ((result ?? []) as MemberOfSchool[])[0] ?? null;
  }

  /** School members filtered by role. */
  async findBySchoolAndRole(
    schoolId: string,
    roles: string[],
  ): Promise<MemberOfSchool[]> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'SELECT * FROM type::table($table) WHERE out = $outRid AND role IN $roles',
      { table: this.table, outRid: this.outRid(schoolId), roles },
    );
    return (result ?? []) as MemberOfSchool[];
  }

  /** School members where `is_instructor=true`. */
  async findInstructorsOfSchool(schoolId: string): Promise<MemberOfSchool[]> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      `SELECT * FROM type::table($table)
         WHERE out = $outRid AND is_instructor = true`,
      { table: this.table, outRid: this.outRid(schoolId) },
    );
    return (result ?? []) as MemberOfSchool[];
  }

  /**
   * Count org-level memberships with the given role. Used to guard the
   * "last owner" rule when demoting.
   */
  async countOrgRole(_orgId: string, _role: string): Promise<number> {
    // Kept here for symmetry of the last-owner check site; the actual
    // counting happens in the `member_of_org` repository. This stub is a
    // no-op placeholder that callers should not use — documented not to.
    throw new Error('Use MemberOfOrgRepository.countByRole instead');
  }

  /** Count school-level members with the given role. */
  async countSchoolRole(schoolId: string, role: string): Promise<number> {
    const result = await this.db.query<Array<Array<{ count: number }>>>(
      `SELECT count() AS count FROM type::table($table)
         WHERE out = $outRid AND role = $role
         GROUP ALL`,
      { table: this.table, outRid: this.outRid(schoolId), role },
    );
    const first = result?.[0]?.[0];
    return first?.count ?? 0;
  }

  async update(id: string, data: UpdateMemberOfSchoolDto): Promise<MemberOfSchool | null> {
    const [result] = await this.db.query<MemberOfSchool[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as MemberOfSchool[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
