import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { Payment, CreatePaymentDto, UpdatePaymentDto } from './types';
import { PAYMENT_TABLE } from './types';

export class PaymentRepository {
  private readonly table = PAYMENT_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<Payment[]> {
    const [result] = await this.db.query<Payment[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as Payment[];
  }

  async findById(id: string): Promise<Payment | null> {
    const [result] = await this.db.query<Payment[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as Payment[])[0] ?? null;
  }

  /**
   * Sum of `amount_cents` for all `recorded` payments linked to an invoice.
   * Used by `invoices.recomputeStatus` to decide unpaid/partial/paid.
   */
  async sumByInvoice(invoiceId: string): Promise<number> {
    const result = await this.db.query<Array<Array<{ total: number }>>>(
      `SELECT math::sum(amount_cents) AS total FROM payments
         WHERE invoice = $invoice AND status = 'recorded'
         GROUP ALL`,
      { invoice: new StringRecordId(`invoices:${invoiceId}`) },
    );
    return result?.[0]?.[0]?.total ?? 0;
  }

  /** Per-school payment list, optional date range. */
  async findBySchool(
    schoolId: string,
    options: { from?: Date; to?: Date } = {},
  ): Promise<Payment[]> {
    const params: Record<string, unknown> = {
      school: new StringRecordId(`schools:${schoolId}`),
    };
    let query = 'SELECT * FROM payments WHERE school = $school';
    if (options.from) {
      query += ' AND received_at >= $from';
      params.from = options.from.toISOString();
    }
    if (options.to) {
      query += ' AND received_at <= $to';
      params.to = options.to.toISOString();
    }
    query += ' ORDER BY received_at DESC';
    const [result] = await this.db.query<Payment[][]>(query, params);
    return (result ?? []) as Payment[];
  }

  /** Per-invoice payment list. */
  async findByInvoice(invoiceId: string): Promise<Payment[]> {
    const [result] = await this.db.query<Payment[][]>(
      `SELECT * FROM payments WHERE invoice = $invoice ORDER BY received_at DESC`,
      { invoice: new StringRecordId(`invoices:${invoiceId}`) },
    );
    return (result ?? []) as Payment[];
  }

  async create(data: CreatePaymentDto): Promise<Payment> {
    const [result] = await this.db.query<Payment[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as Payment[])[0]!;
  }

  async update(id: string, data: UpdatePaymentDto): Promise<Payment | null> {
    const [result] = await this.db.query<Payment[][]>(
      'UPDATE $rid MERGE $data RETURN AFTER',
      { rid: this.rid(id), data },
    );
    return ((result ?? []) as Payment[])[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    await this.db.query('DELETE $rid', { rid: this.rid(id) });
    return true;
  }
}
