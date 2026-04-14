import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface Leads {
  id: string;
  in: string;
  out: string;
  /** Free-form role e.g. 'lead' | 'assistant'. Optional. */
  role?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateLeadsDto {
  in: string;
  out: string;
  role?: string;
}

export interface UpdateLeadsDto {
  role?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateLeadsSchema = t.Object({
  in: t.String({ minLength: 1 }),
  out: t.String({ minLength: 1 }),
  role: t.Optional(t.String()),
});

export const UpdateLeadsSchema = t.Object({
  role: t.Optional(t.String()),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export const LEADS_TABLE = 'leads';
export const LEADS_IN_TABLE = 'profiles';
export const LEADS_OUT_TABLE = 'class_sessions';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeLeadsInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
