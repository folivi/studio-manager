import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unit_price_cents: number;
  total_cents: number;
  invoice: string;
  plan?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateInvoiceLineDto {
  description: string;
  quantity: number;
  unit_price_cents: number;
  total_cents: number;
  invoice: string;
  plan?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

// Lines are created by the invoice service (one per invoice on issue) — not
// directly via the controller. Schemas elided.
export const _UnusedSchema = t.Object({});

// ─── Table constants ─────────────────────────────────────────────────────────

export type InvoiceLineTable = 'invoice_lines';
export const INVOICELINE_TABLE: InvoiceLineTable = 'invoice_lines';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeInvoiceLineInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
