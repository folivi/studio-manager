import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { User, CreateUserDto, UpdateUserDto } from './types';
import { USER_TABLE } from './types';

export class UserRepository {
  private readonly table = USER_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<User[]> {
    const [result] = await this.db.query<User[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as User[];
  }

  async findById(id: string): Promise<User | null> {
    const [result] = await this.db.query<User[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as User[])[0] ?? null;
  }

  async findByUid(uid: string): Promise<User | null> {
    const [result] = await this.db.query<[User | undefined]>(
      'SELECT * FROM ONLY users WHERE uid = $uid LIMIT 1',
      { uid },
    );
    return result ?? null;
  }

  async create(data: CreateUserDto): Promise<User> {
    const [result] = await this.db.query<User[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as User[])[0]!;
  }

  async update(id: string, data: UpdateUserDto): Promise<User | null> {
    const [result] = await this.db.query<User[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as User[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
