import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Room, CreateRoomDto, UpdateRoomDto } from './types';
import { ROOM_TABLE } from './types';

export class RoomRepository {
  private readonly table = ROOM_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Room[]> {
    const [result] = await this.db.query<Room[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Room[];
  }

  async findById(id: string): Promise<Room | null> {
    const [result] = await this.db.query<Room[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Room[])[0] ?? null;
  }

  /** List rooms belonging to a location. */
  async findByLocation(locationId: string): Promise<Room[]> {
    const [result] = await this.db.query<Room[][]>(
      'SELECT * FROM rooms WHERE location = $loc',
      { loc: new StringRecordId(`locations:${locationId}`) },
    );
    return (result ?? []) as Room[];
  }

  async create(data: CreateRoomDto): Promise<Room> {
    const [result] = await this.db.query<Room[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Room[])[0]!;
  }

  async update(id: string, data: UpdateRoomDto): Promise<Room | null> {
    const [result] = await this.db.query<Room[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Room[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
