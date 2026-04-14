import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Enrollment, CreateEnrollmentDto, UpdateEnrollmentDto } from './types';
import { ENROLLMENT_TABLE } from './types';

export class EnrollmentRepository {
  private readonly table = ENROLLMENT_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Enrollment[]> {
    const [result] = await this.db.query<Enrollment[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Enrollment[];
  }

  async findById(id: string): Promise<Enrollment | null> {
    const [result] = await this.db.query<Enrollment[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Enrollment[])[0] ?? null;
  }

  /** All enrollments for a session. Optional status filter. */
  async findBySession(
    sessionId: string,
    options: { statuses?: string[] } = {},
  ): Promise<Enrollment[]> {
    const params: Record<string, unknown> = {
      session: new StringRecordId(`class_sessions:${sessionId}`),
    };
    let query = 'SELECT * FROM enrollments WHERE session = $session';
    if (options.statuses && options.statuses.length > 0) {
      query += ' AND status IN $statuses';
      params.statuses = options.statuses;
    }
    query += ' ORDER BY booked_at ASC';
    const [result] = await this.db.query<Enrollment[][]>(query, params);
    return (result ?? []) as Enrollment[];
  }

  /** Enrollments by student. Optional school + status filter. */
  async findByStudent(
    profileId: string,
    options: { schoolId?: string; statuses?: string[] } = {},
  ): Promise<Enrollment[]> {
    const params: Record<string, unknown> = {
      student: new StringRecordId(`profiles:${profileId}`),
    };
    let query = 'SELECT * FROM enrollments WHERE student = $student';
    if (options.schoolId) {
      query += ' AND session.school = $school';
      params.school = new StringRecordId(`schools:${options.schoolId}`);
    }
    if (options.statuses && options.statuses.length > 0) {
      query += ' AND status IN $statuses';
      params.statuses = options.statuses;
    }
    query += ' ORDER BY booked_at DESC';
    const [result] = await this.db.query<Enrollment[][]>(query, params);
    return (result ?? []) as Enrollment[];
  }

  /** Find an active (pending|confirmed|waitlisted) enrollment for (session, student). */
  async findActiveForSessionAndStudent(
    sessionId: string,
    profileId: string,
  ): Promise<Enrollment | null> {
    const [result] = await this.db.query<Enrollment[][]>(
      `SELECT * FROM enrollments
         WHERE session = $session
           AND student = $student
           AND status IN ['pending', 'confirmed', 'waitlisted']
         LIMIT 1`,
      {
        session: new StringRecordId(`class_sessions:${sessionId}`),
        student: new StringRecordId(`profiles:${profileId}`),
      },
    );
    return ((result ?? []) as Enrollment[])[0] ?? null;
  }

  /** Count enrollments for a session by status. Used for capacity checks. */
  async countBySessionAndStatus(sessionId: string, status: string): Promise<number> {
    const result = await this.db.query<Array<Array<{ count: number }>>>(
      `SELECT count() AS count FROM enrollments
         WHERE session = $session AND status = $status
         GROUP ALL`,
      {
        session: new StringRecordId(`class_sessions:${sessionId}`),
        status,
      },
    );
    return result?.[0]?.[0]?.count ?? 0;
  }

  /** Oldest waitlisted enrollment for a session, used for promotion on cancel. */
  async findOldestWaitlisted(sessionId: string): Promise<Enrollment | null> {
    const [result] = await this.db.query<Enrollment[][]>(
      `SELECT * FROM enrollments
         WHERE session = $session AND status = 'waitlisted'
         ORDER BY booked_at ASC
         LIMIT 1`,
      { session: new StringRecordId(`class_sessions:${sessionId}`) },
    );
    return ((result ?? []) as Enrollment[])[0] ?? null;
  }

  async create(data: CreateEnrollmentDto): Promise<Enrollment> {
    const [result] = await this.db.query<Enrollment[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Enrollment[])[0]!;
  }

  async update(id: string, data: UpdateEnrollmentDto): Promise<Enrollment | null> {
    const [result] = await this.db.query<Enrollment[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Enrollment[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
