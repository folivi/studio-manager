import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { ClassTemplate, CreateClassTemplateDto, UpdateClassTemplateDto } from './types';
import { CLASSTEMPLATE_TABLE } from './types';

export class ClassTemplateRepository {
  private readonly table = CLASSTEMPLATE_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<ClassTemplate[]> {
    const [result] = await this.db.query<ClassTemplate[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as ClassTemplate[];
  }

  async findById(id: string): Promise<ClassTemplate | null> {
    const [result] = await this.db.query<ClassTemplate[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as ClassTemplate[])[0] ?? null;
  }

  /** List class templates belonging to a school. Optional visibility filter. */
  async findBySchool(
    schoolId: string,
    options: { visibility?: 'public' | 'internal' } = {},
  ): Promise<ClassTemplate[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM class_templates WHERE school = $school';
    if (options.visibility) {
      query += ' AND visibility = $visibility';
      params.visibility = options.visibility;
    }
    const [result] = await this.db.query<ClassTemplate[][]>(query, params);
    return (result ?? []) as ClassTemplate[];
  }

  /** All templates that are currently active (end_date null or in the future). */
  async findActive(): Promise<ClassTemplate[]> {
    const [result] = await this.db.query<ClassTemplate[][]>(
      `SELECT * FROM class_templates
         WHERE recurrence_rrule != NONE
           AND (end_date = NONE OR end_date > time::now())`,
    );
    return (result ?? []) as ClassTemplate[];
  }

  async create(data: CreateClassTemplateDto): Promise<ClassTemplate> {
    const [result] = await this.db.query<ClassTemplate[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as ClassTemplate[])[0]!;
  }

  async update(id: string, data: UpdateClassTemplateDto): Promise<ClassTemplate | null> {
    const [result] = await this.db.query<ClassTemplate[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as ClassTemplate[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
