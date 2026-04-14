import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Teaches, CreateTeachesDto, UpdateTeachesDto } from './types';
import { TEACHES_TABLE, TEACHES_IN_TABLE, TEACHES_OUT_TABLE } from './types';

export class TeachesRepository {
  private readonly table = TEACHES_TABLE;
  private readonly inTable = TEACHES_IN_TABLE;
  private readonly outTable = TEACHES_OUT_TABLE;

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
    data: Omit<CreateTeachesDto, 'in' | 'out'> = {} as Omit<CreateTeachesDto, 'in' | 'out'>,
  ): Promise<Teaches> {
    const [result] = await this.db.query<Teaches[][]>(
      'RELATE $in -> type::table($table) -> $out CONTENT $data RETURN AFTER',
      { in: this.inRid(inId), table: this.table, out: this.outRid(outId), data },
    );
    return ((result ?? []) as Teaches[])[0]!;
  }

  async findAll(): Promise<Teaches[]> {
    const [result] = await this.db.query<Teaches[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Teaches[];
  }

  async findById(id: string): Promise<Teaches | null> {
    const [result] = await this.db.query<Teaches[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Teaches[])[0] ?? null;
  }

  async findByProfile(profileId: string): Promise<Teaches[]> {
    const [result] = await this.db.query<Teaches[][]>(
      'SELECT * FROM type::table($table) WHERE in = $inRid',
      { table: this.table, inRid: this.inRid(profileId) },
    );
    return (result ?? []) as Teaches[];
  }

  async findByTemplate(templateId: string): Promise<Teaches[]> {
    const [result] = await this.db.query<Teaches[][]>(
      'SELECT * FROM type::table($table) WHERE out = $outRid',
      { table: this.table, outRid: this.outRid(templateId) },
    );
    return (result ?? []) as Teaches[];
  }

  /** Delete all teaches rows for a given template (used on template delete). */
  async deleteByTemplate(templateId: string): Promise<void> {
    await this.db.query(
      'DELETE FROM type::table($table) WHERE out = $outRid',
      { table: this.table, outRid: this.outRid(templateId) },
    );
  }

  async update(id: string, data: UpdateTeachesDto): Promise<Teaches | null> {
    const [result] = await this.db.query<Teaches[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Teaches[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
