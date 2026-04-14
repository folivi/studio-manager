import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Invoice, CreateInvoiceDto, UpdateInvoiceDto } from './types';
import { INVOICE_TABLE } from './types';

export class InvoiceRepository {
  private readonly table = INVOICE_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Invoice[]> {
    const [result] = await this.db.query<Invoice[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Invoice[];
  }

  async findById(id: string): Promise<Invoice | null> {
    const [result] = await this.db.query<Invoice[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Invoice[])[0] ?? null;
  }

  /** Per-school invoice list, optional status filter. */
  async findBySchool(
    schoolId: string,
    options: { status?: 'unpaid' | 'partially_paid' | 'paid' | 'refunded' } = {},
  ): Promise<Invoice[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM invoices WHERE school = $school';
    if (options.status) {
      query += ' AND status = $status';
      params.status = options.status;
    }
    query += ' ORDER BY issued_at DESC';
    const [result] = await this.db.query<Invoice[][]>(query, params);
    return (result ?? []) as Invoice[];
  }

  /** Per-student invoice list within a school. */
  async findByStudentAndSchool(profileId: string, schoolId: string): Promise<Invoice[]> {
    const [result] = await this.db.query<Invoice[][]>(
      `SELECT * FROM invoices
         WHERE student = $student AND school = $school
         ORDER BY issued_at DESC`,
      {
        student: new StringRecordId(`profiles:${profileId}`),
        school: new StringRecordId(`schools:${schoolId}`),
      },
    );
    return (result ?? []) as Invoice[];
  }

  /**
   * Highest invoice number used in a given school for a given calendar year.
   * Used by `nextNumber()` to allocate sequential ids. Returns 0 when none.
   */
  async maxNumberForYear(schoolId: string, year: number): Promise<number> {
    const prefix = `INV-${year}-`;
    const result = await this.db.query<Array<Array<{ number: string }>>>(
      `SELECT number FROM invoices
         WHERE school = $school AND string::starts_with(number, $prefix)
         ORDER BY number DESC
         LIMIT 1`,
      { school: new StringRecordId(`schools:${schoolId}`), prefix },
    );
    const top = result?.[0]?.[0]?.number;
    if (!top) return 0;
    const tail = top.slice(prefix.length);
    const n = parseInt(tail, 10);
    return Number.isFinite(n) ? n : 0;
  }

  async create(data: CreateInvoiceDto): Promise<Invoice> {
    const [result] = await this.db.query<Invoice[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Invoice[])[0]!;
  }

  async update(id: string, data: UpdateInvoiceDto): Promise<Invoice | null> {
    const [result] = await this.db.query<Invoice[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Invoice[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
