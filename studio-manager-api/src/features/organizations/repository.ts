import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Organization, CreateOrganizationDto, UpdateOrganizationDto } from './types';
import { ORGANIZATION_TABLE } from './types';

export class OrganizationRepository {
  private readonly table = ORGANIZATION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Organization[]> {
    const [result] = await this.db.query<Organization[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Organization[];
  }

  async findById(id: string): Promise<Organization | null> {
    const [result] = await this.db.query<Organization[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Organization[])[0] ?? null;
  }

  async create(data: CreateOrganizationDto): Promise<Organization> {
    const [result] = await this.db.query<Organization[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Organization[])[0]!;
  }

  async update(id: string, data: UpdateOrganizationDto): Promise<Organization | null> {
    const [result] = await this.db.query<Organization[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Organization[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
