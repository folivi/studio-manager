import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Profile, CreateProfileDto, UpdateProfileDto } from './types';
import { PROFILE_TABLE } from './types';

export class ProfileRepository {
  private readonly table = PROFILE_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Profile[]> {
    const [result] = await this.db.query<Profile[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Profile[];
  }

  async findById(id: string): Promise<Profile | null> {
    const [result] = await this.db.query<Profile[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Profile[])[0] ?? null;
  }

  /**
   * Look up a profile by its linked user record id.
   * `userId` is the bare id (no table prefix); we prepend `users:` here.
   */
  async findByUser(userId: string): Promise<Profile | null> {
    const [result] = await this.db.query<[Profile | undefined]>(
      'SELECT * FROM ONLY profiles WHERE user = $user LIMIT 1',
      { user: new StringRecordId(`users:${userId}`) },
    );
    return result ?? null;
  }

  async create(data: CreateProfileDto): Promise<Profile> {
    const [result] = await this.db.query<Profile[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Profile[])[0]!;
  }

  async update(id: string, data: UpdateProfileDto): Promise<Profile | null> {
    const [result] = await this.db.query<Profile[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Profile[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
