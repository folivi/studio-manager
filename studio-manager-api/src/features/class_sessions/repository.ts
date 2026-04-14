import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { ClassSession, CreateClassSessionDto, UpdateClassSessionDto } from './types';
import { CLASSSESSION_TABLE } from './types';

export interface CalendarFilter {
  schoolId: string;
  from: Date;
  to: Date;
  locationId?: string;
  roomId?: string;
  style?: string;
  level?: string;
  /** Filter by instructor profile id (uses `leads` relation). */
  instructorProfileId?: string;
}

export class ClassSessionRepository {
  private readonly table = CLASSSESSION_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<ClassSession[]> {
    const [result] = await this.db.query<ClassSession[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as ClassSession[];
  }

  async findById(id: string): Promise<ClassSession | null> {
    const [result] = await this.db.query<ClassSession[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as ClassSession[])[0] ?? null;
  }

  /** All sessions materialized from a given template. */
  async findByTemplate(templateId: string): Promise<ClassSession[]> {
    const [result] = await this.db.query<ClassSession[][]>(
      'SELECT * FROM class_sessions WHERE template = $template',
      { template: new StringRecordId(`class_templates:${templateId}`) },
    );
    return (result ?? []) as ClassSession[];
  }

  /**
   * Calendar query — sessions of a school whose [starts_at, ends_at) window
   * overlaps [from, to). Applies optional filters in a single query.
   */
  async calendar(filter: CalendarFilter): Promise<ClassSession[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${filter.schoolId}`),
      from: filter.from.toISOString(),
      to: filter.to.toISOString(),
    };
    const clauses: string[] = [
      'school = $school',
      'starts_at < $to',
      'ends_at > $from',
    ];
    if (filter.roomId) {
      clauses.push('room = $room');
      params.room = new StringRecordId(`rooms:${filter.roomId}`);
    }
    if (filter.locationId) {
      clauses.push('room.location = $location');
      params.location = new StringRecordId(`locations:${filter.locationId}`);
    }
    if (filter.style) {
      clauses.push('template.dance_style = $style');
      params.style = filter.style;
    }
    if (filter.level) {
      clauses.push('template.level = $level');
      params.level = filter.level;
    }
    if (filter.instructorProfileId) {
      clauses.push('id IN (SELECT VALUE out FROM leads WHERE in = $profile)');
      params.profile = new StringRecordId(`profiles:${filter.instructorProfileId}`);
    }
    const query = `SELECT * FROM class_sessions WHERE ${clauses.join(' AND ')} ORDER BY starts_at ASC`;
    const [result] = await this.db.query<ClassSession[][]>(query, params);
    return (result ?? []) as ClassSession[];
  }

  /**
   * Delete all future scheduled sessions for a template — used when
   * regenerating sessions after a template edit with `apply_scope='future'`.
   */
  async deleteFutureByTemplate(templateId: string, now: Date): Promise<void> {
    await this.db.query(
      `DELETE FROM class_sessions
         WHERE template = $template
           AND starts_at >= $now
           AND status = 'scheduled'`,
      {
        template: new StringRecordId(`class_templates:${templateId}`),
        now: now.toISOString(),
      },
    );
  }

  async create(data: CreateClassSessionDto): Promise<ClassSession> {
    const [result] = await this.db.query<ClassSession[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as ClassSession[])[0]!;
  }

  async update(id: string, data: UpdateClassSessionDto): Promise<ClassSession | null> {
    const [result] = await this.db.query<ClassSession[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as ClassSession[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
