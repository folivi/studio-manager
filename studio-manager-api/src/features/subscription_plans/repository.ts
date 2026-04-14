import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { SubscriptionPlan, CreateSubscriptionPlanDto, UpdateSubscriptionPlanDto } from './types';
import { SUBSCRIPTIONPLAN_TABLE } from './types';

export class SubscriptionPlanRepository {
  private readonly table = SUBSCRIPTIONPLAN_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<SubscriptionPlan[]> {
    const [result] = await this.db.query<SubscriptionPlan[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as SubscriptionPlan[];
  }

  async findById(id: string): Promise<SubscriptionPlan | null> {
    const [result] = await this.db.query<SubscriptionPlan[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as SubscriptionPlan[])[0] ?? null;
  }

  async create(data: CreateSubscriptionPlanDto): Promise<SubscriptionPlan> {
    const [result] = await this.db.query<SubscriptionPlan[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as SubscriptionPlan[])[0]!;
  }

  async update(id: string, data: UpdateSubscriptionPlanDto): Promise<SubscriptionPlan | null> {
    const [result] = await this.db.query<SubscriptionPlan[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as SubscriptionPlan[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
