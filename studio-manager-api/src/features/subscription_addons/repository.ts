import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { SubscriptionAddon, CreateSubscriptionAddonDto, UpdateSubscriptionAddonDto } from './types';
import { SUBSCRIPTIONADDON_TABLE } from './types';

export class SubscriptionAddonRepository {
  private readonly table = SUBSCRIPTIONADDON_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<SubscriptionAddon[]> {
    const [result] = await this.db.query<SubscriptionAddon[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as SubscriptionAddon[];
  }

  async findById(id: string): Promise<SubscriptionAddon | null> {
    const [result] = await this.db.query<SubscriptionAddon[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as SubscriptionAddon[])[0] ?? null;
  }

  async create(data: CreateSubscriptionAddonDto): Promise<SubscriptionAddon> {
    const [result] = await this.db.query<SubscriptionAddon[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as SubscriptionAddon[])[0]!;
  }

  async update(id: string, data: UpdateSubscriptionAddonDto): Promise<SubscriptionAddon | null> {
    const [result] = await this.db.query<SubscriptionAddon[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as SubscriptionAddon[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
