import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Attendance, CreateAttendanceDto, UpdateAttendanceDto } from './types';
import { ATTENDANCE_TABLE } from './types';

export class AttendanceRepository {
  private readonly table = ATTENDANCE_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findById(id: string): Promise<Attendance | null> {
    const [result] = await this.db.query<Attendance[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Attendance[])[0] ?? null;
  }

  /** All attendance rows for a session. */
  async findBySession(sessionId: string): Promise<Attendance[]> {
    const [result] = await this.db.query<Attendance[][]>(
      `SELECT * FROM attendances WHERE session = $session ORDER BY marked_at DESC`,
      { session: new StringRecordId(`class_sessions:${sessionId}`) },
    );
    return (result ?? []) as Attendance[];
  }

  /** Attendance rows for a student. Optional school filter via session.school. */
  async findByStudent(
    profileId: string,
    options: { schoolId?: string; limit?: number } = {},
  ): Promise<Attendance[]> {
    const params: Record<string, unknown> = {
      student: new StringRecordId(`profiles:${profileId}`),
    };
    let query = 'SELECT * FROM attendances WHERE student = $student';
    if (options.schoolId) {
      query += ' AND session.school = $school';
      params.school = new StringRecordId(`schools:${options.schoolId}`);
    }
    query += ' ORDER BY marked_at DESC';
    if (options.limit && options.limit > 0) {
      query += ` LIMIT ${Math.floor(options.limit)}`;
    }
    const [result] = await this.db.query<Attendance[][]>(query, params);
    return (result ?? []) as Attendance[];
  }

  /** Find the single attendance row for (session, student), or null. */
  async findPair(sessionId: string, profileId: string): Promise<Attendance | null> {
    const [result] = await this.db.query<Attendance[][]>(
      `SELECT * FROM attendances
         WHERE session = $session AND student = $student
         LIMIT 1`,
      {
        session: new StringRecordId(`class_sessions:${sessionId}`),
        student: new StringRecordId(`profiles:${profileId}`),
      },
    );
    return ((result ?? []) as Attendance[])[0] ?? null;
  }

  async create(data: CreateAttendanceDto): Promise<Attendance> {
    const [result] = await this.db.query<Attendance[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Attendance[])[0]!;
  }

  async update(id: string, data: UpdateAttendanceDto): Promise<Attendance | null> {
    const [result] = await this.db.query<Attendance[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Attendance[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
