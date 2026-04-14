import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { PricingPlan, CreatePricingPlanDto, UpdatePricingPlanDto } from './types';
import { PRICINGPLAN_TABLE } from './types';

export class PricingPlanRepository {
  private readonly table = PRICINGPLAN_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<PricingPlan[]> {
    const [result] = await this.db.query<PricingPlan[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as PricingPlan[];
  }

  async findById(id: string): Promise<PricingPlan | null> {
    const [result] = await this.db.query<PricingPlan[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as PricingPlan[])[0] ?? null;
  }

  /** List pricing plans of a school. Optional active-only filter. */
  async findBySchool(
    schoolId: string,
    options: { activeOnly?: boolean } = {},
  ): Promise<PricingPlan[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM pricing_plans WHERE school = $school';
    if (options.activeOnly) query += ' AND active = true';
    query += ' ORDER BY kind ASC, name ASC';
    const [result] = await this.db.query<PricingPlan[][]>(query, params);
    return (result ?? []) as PricingPlan[];
  }

  async create(data: CreatePricingPlanDto): Promise<PricingPlan> {
    const [result] = await this.db.query<PricingPlan[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as PricingPlan[])[0]!;
  }

  async update(id: string, data: UpdatePricingPlanDto): Promise<PricingPlan | null> {
    const [result] = await this.db.query<PricingPlan[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as PricingPlan[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
