import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type InvoiceStatus = 'unpaid' | 'partially_paid' | 'paid' | 'refunded';

export interface Invoice {
  id: string;
  number: string;
  issued_at: string;
  subtotal_cents: number;
  tax_cents: number;
  discount_cents: number;
  total_cents: number;
  currency: string;
  status: InvoiceStatus;
  note?: string;
  student: string;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateInvoiceDto {
  number: string;
  issued_at: string;
  subtotal_cents: number;
  tax_cents: number;
  discount_cents: number;
  total_cents: number;
  currency: string;
  status: InvoiceStatus;
  note?: string;
  student: string;
  school: string;
}

export interface UpdateInvoiceDto {
  status?: InvoiceStatus;
  note?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const StatusSchema = t.Union([
  t.Literal('unpaid'),
  t.Literal('partially_paid'),
  t.Literal('paid'),
  t.Literal('refunded'),
]);

/** Body for POST /invoices/:id/refund. */
export const RefundInvoiceBodySchema = t.Object({
  note: t.Optional(t.String()),
});

export type _StatusSchemaType = typeof StatusSchema;

// ─── Table constants ─────────────────────────────────────────────────────────

export type InvoiceTable = 'invoices';
export const INVOICE_TABLE: InvoiceTable = 'invoices';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeInvoiceInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
