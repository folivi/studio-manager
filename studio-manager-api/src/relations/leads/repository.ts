import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Leads, CreateLeadsDto, UpdateLeadsDto } from './types';
import { LEADS_TABLE, LEADS_IN_TABLE, LEADS_OUT_TABLE } from './types';

export class LeadsRepository {
  private readonly table = LEADS_TABLE;
  private readonly inTable = LEADS_IN_TABLE;
  private readonly outTable = LEADS_OUT_TABLE;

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

  async relate(
    inId: string,
    outId: string,
    data: Omit<CreateLeadsDto, 'in' | 'out'> = {} as Omit<CreateLeadsDto, 'in' | 'out'>,
  ): Promise<Leads> {
    const [result] = await this.db.query<Leads[][]>(
      'RELATE $in -> type::table($table) -> $out CONTENT $data RETURN AFTER',
      { in: this.inRid(inId), table: this.table, out: this.outRid(outId), data },
    );
    return ((result ?? []) as Leads[])[0]!;
  }

  async findAll(): Promise<Leads[]> {
    const [result] = await this.db.query<Leads[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Leads[];
  }

  async findById(id: string): Promise<Leads | null> {
    const [result] = await this.db.query<Leads[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Leads[])[0] ?? null;
  }

  async findByProfile(profileId: string): Promise<Leads[]> {
    const [result] = await this.db.query<Leads[][]>(
      'SELECT * FROM type::table($table) WHERE in = $inRid',
      { table: this.table, inRid: this.inRid(profileId) },
    );
    return (result ?? []) as Leads[];
  }

  async findBySession(sessionId: string): Promise<Leads[]> {
    const [result] = await this.db.query<Leads[][]>(
      'SELECT * FROM type::table($table) WHERE out = $outRid',
      { table: this.table, outRid: this.outRid(sessionId) },
    );
    return (result ?? []) as Leads[];
  }

  /** Delete all leads rows for a given session (used on session cancel/delete). */
  async deleteBySession(sessionId: string): Promise<void> {
    await this.db.query(
      'DELETE FROM type::table($table) WHERE out = $outRid',
      { table: this.table, outRid: this.outRid(sessionId) },
    );
  }

  async update(id: string, data: UpdateLeadsDto): Promise<Leads | null> {
    const [result] = await this.db.query<Leads[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Leads[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
