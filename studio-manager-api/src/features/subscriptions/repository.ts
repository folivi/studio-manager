import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Subscription, CreateSubscriptionDto, UpdateSubscriptionDto } from './types';
import { SUBSCRIPTION_TABLE } from './types';

export class SubscriptionRepository {
  private readonly table = SUBSCRIPTION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Subscription[]> {
    const [result] = await this.db.query<Subscription[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Subscription[];
  }

  async findById(id: string): Promise<Subscription | null> {
    const [result] = await this.db.query<Subscription[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Subscription[])[0] ?? null;
  }

  async create(data: CreateSubscriptionDto): Promise<Subscription> {
    const [result] = await this.db.query<Subscription[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Subscription[])[0]!;
  }

  async update(id: string, data: UpdateSubscriptionDto): Promise<Subscription | null> {
    const [result] = await this.db.query<Subscription[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Subscription[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
