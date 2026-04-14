import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type CreditReason =
  | 'enrollment'
  | 'cancellation_refund'
  | 'admin_adjustment'
  | 'expiry_forfeit';

export interface CreditTransaction {
  id: string;
  delta: number;
  reason: CreditReason;
  occurred_at: string;
  class_pack?: string;
  /** Phase 6: the enrollment that caused this credit movement (if any). */
  enrollment?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateCreditTransactionDto {
  delta: number;
  reason: CreditReason;
  occurred_at: string;
  class_pack?: string;
  enrollment?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

/** Body for POST /class-packs/:id/adjust (admin manual adjustment). */
export const AdjustCreditsBodySchema = t.Object({
  delta: t.Number(),
  note: t.Optional(t.String()),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type CreditTransactionTable = 'credit_transactions';
export const CREDITTRANSACTION_TABLE: CreditTransactionTable = 'credit_transactions';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeCreditTransactionInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
