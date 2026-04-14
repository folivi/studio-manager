import { db as defaultDb } from '../../config/database';
import { StringRecordId } from 'surrealdb';
import type { Surreal } from 'surrealdb';
import type { InvoiceLine, CreateInvoiceLineDto } from './types';
import { INVOICELINE_TABLE } from './types';

export class InvoiceLineRepository {
  private readonly table = INVOICELINE_TABLE;

  constructor(private readonly db: Surreal = defaultDb) {}

  private rid(id: string): StringRecordId {
    return new StringRecordId(this.table + ':' + id);
  }

  async findAll(): Promise<InvoiceLine[]> {
    const [result] = await this.db.query<InvoiceLine[][]>(
      'SELECT * FROM type::table($table)',
      { table: this.table },
    );
    return (result ?? []) as InvoiceLine[];
  }

  async findById(id: string): Promise<InvoiceLine | null> {
    const [result] = await this.db.query<InvoiceLine[][]>(
      'SELECT * FROM $rid',
      { rid: this.rid(id) },
    );
    return ((result ?? []) as InvoiceLine[])[0] ?? null;
  }

  async create(data: CreateInvoiceLineDto): Promise<InvoiceLine> {
    const [result] = await this.db.query<InvoiceLine[][]>(
      'CREATE type::table($table) CONTENT $data RETURN AFTER',
      { table: this.table, data },
    );
    return ((result ?? []) as InvoiceLine[])[0]!;
  }

  /** All lines for an invoice, ordered by creation. */
  async findByInvoice(invoiceId: string): Promise<InvoiceLine[]> {
    const [result] = await this.db.query<InvoiceLine[][]>(
      'SELECT * FROM invoice_lines WHERE invoice = $invoice ORDER BY created_at ASC',
      { invoice: new StringRecordId(`invoices:${invoiceId}`) },
    );
    return (result ?? []) as InvoiceLine[];
  }
}
