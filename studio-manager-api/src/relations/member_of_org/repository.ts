import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { MemberOfOrg, CreateMemberOfOrgDto, UpdateMemberOfOrgDto } from './types';
import { MEMBER_OF_ORG_TABLE, MEMBER_OF_ORG_IN_TABLE, MEMBER_OF_ORG_OUT_TABLE } from './types';

export class MemberOfOrgRepository {
  private readonly table = MEMBER_OF_ORG_TABLE;
  private readonly inTable = MEMBER_OF_ORG_IN_TABLE;
  private readonly outTable = MEMBER_OF_ORG_OUT_TABLE;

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

  async relate(inId: string, outId: string, data: Omit<CreateMemberOfOrgDto, 'in' | 'out'> = {} as any): Promise<MemberOfOrg> {
    const [result] = await this.db.query<MemberOfOrg[][]>(
      'RELATE $in -> type::table($table) -> $out CONTENT $data RETURN AFTER',
      {
        in: this.inRid(inId),
        table: this.table,
        out: this.outRid(outId),
        data,
      },
    );
    return ((result ?? []) as MemberOfOrg[])[0]!;
  }

  async findAll(): Promise<MemberOfOrg[]> {
    const [result] = await this.db.query<MemberOfOrg[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as MemberOfOrg[];
  }

  async findById(id: string): Promise<MemberOfOrg | null> {
    const [result] = await this.db.query<MemberOfOrg[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as MemberOfOrg[])[0] ?? null;
  }

  async findByProfile(profileId: string): Promise<MemberOfOrg[]> {
    const [result] = await this.db.query<MemberOfOrg[][]>(
      'SELECT * FROM type::table($table) WHERE in = $inRid',
      { table: this.table, inRid: this.inRid(profileId) },
    );
    return (result ?? []) as MemberOfOrg[];
  }

  async findByOrganization(organizationId: string): Promise<MemberOfOrg[]> {
    const [result] = await this.db.query<MemberOfOrg[][]>(
      'SELECT * FROM type::table($table) WHERE out = $outRid',
      { table: this.table, outRid: this.outRid(organizationId) },
    );
    return (result ?? []) as MemberOfOrg[];
  }

  async update(id: string, data: UpdateMemberOfOrgDto): Promise<MemberOfOrg | null> {
    const [result] = await this.db.query<MemberOfOrg[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as MemberOfOrg[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
