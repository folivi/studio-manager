import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface Teaches {
  id: string;
  in: string;
  out: string;
  /** Free-form role e.g. 'lead' | 'assistant'. Optional. */
  role?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateTeachesDto {
  in: string;
  out: string;
  role?: string;
}

export interface UpdateTeachesDto {
  role?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateTeachesSchema = t.Object({
  in: t.String({ minLength: 1 }),
  out: t.String({ minLength: 1 }),
  role: t.Optional(t.String()),
});

export const UpdateTeachesSchema = t.Object({
  role: t.Optional(t.String()),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export const TEACHES_TABLE = 'teaches';
export const TEACHES_IN_TABLE = 'profiles';
export const TEACHES_OUT_TABLE = 'class_templates';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeTeachesInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
