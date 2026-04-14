import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Location, CreateLocationDto, UpdateLocationDto } from './types';
import { LOCATION_TABLE } from './types';

export class LocationRepository {
  private readonly table = LOCATION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Location[]> {
    const [result] = await this.db.query<Location[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Location[];
  }

  async findById(id: string): Promise<Location | null> {
    const [result] = await this.db.query<Location[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Location[])[0] ?? null;
  }

  /** List locations belonging to a school. */
  async findBySchool(schoolId: string): Promise<Location[]> {
    const [result] = await this.db.query<Location[][]>(
      'SELECT * FROM locations WHERE school = $school',
      { school: new StringRecordId(`schools:${schoolId}`) },
    );
    return (result ?? []) as Location[];
  }

  async create(data: CreateLocationDto): Promise<Location> {
    const [result] = await this.db.query<Location[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Location[])[0]!;
  }

  async update(id: string, data: UpdateLocationDto): Promise<Location | null> {
    const [result] = await this.db.query<Location[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Location[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
