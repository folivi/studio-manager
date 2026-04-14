import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type PaymentMethod = 'card' | 'cash' | 'bank' | 'manual';
export type PaymentStatus = 'recorded' | 'refunded';

export interface Payment {
  id: string;
  amount_cents: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  received_at: string;
  note?: string;
  invoice?: string;
  recorded_by: string;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreatePaymentDto {
  amount_cents: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  received_at: string;
  note?: string;
  invoice?: string;
  recorded_by: string;
  school: string;
}

export interface UpdatePaymentDto {
  status?: PaymentStatus;
  note?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const MethodSchema = t.Union([
  t.Literal('card'),
  t.Literal('cash'),
  t.Literal('bank'),
  t.Literal('manual'),
]);

/** Body for POST /payments. */
export const RecordPaymentBodySchema = t.Object({
  amount_cents: t.Number({ minimum: 1 }),
  currency: t.String({ minLength: 3, maxLength: 3 }),
  method: MethodSchema,
  received_at: t.Optional(t.String({ format: 'date-time' })),
  note: t.Optional(t.String()),
  invoice_id: t.Optional(t.String()),
  school_id: t.String({ minLength: 1 }),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type PaymentTable = 'payments';
export const PAYMENT_TABLE: PaymentTable = 'payments';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizePaymentInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
