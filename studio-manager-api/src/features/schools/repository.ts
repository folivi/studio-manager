import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { School, CreateSchoolDto, UpdateSchoolDto } from './types';
import { SCHOOL_TABLE } from './types';

export class SchoolRepository {
  private readonly table = SCHOOL_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<School[]> {
    const [result] = await this.db.query<School[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as School[];
  }

  async findById(id: string): Promise<School | null> {
    const [result] = await this.db.query<School[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as School[])[0] ?? null;
  }

  /** List schools belonging to an organization. */
  async findByOrganization(organizationId: string): Promise<School[]> {
    const [result] = await this.db.query<School[][]>(
      'SELECT * FROM schools WHERE organization = $org',
      { org: new StringRecordId(`organizations:${organizationId}`) },
    );
    return (result ?? []) as School[];
  }

  async create(data: CreateSchoolDto): Promise<School> {
    const [result] = await this.db.query<School[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as School[])[0]!;
  }

  async update(id: string, data: UpdateSchoolDto): Promise<School | null> {
    const [result] = await this.db.query<School[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as School[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
