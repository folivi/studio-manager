import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type ClassPackStatus = 'active' | 'expired' | 'cancelled' | 'exhausted';

export interface ClassPack {
  id: string;
  credits_total: number;
  credits_remaining: number;
  expires_at?: string;
  status: ClassPackStatus;
  plan: string;
  student: string;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateClassPackDto {
  credits_total: number;
  credits_remaining: number;
  expires_at?: string;
  status: ClassPackStatus;
  plan: string;
  student: string;
  school: string;
}

export interface UpdateClassPackDto {
  credits_remaining?: number;
  status?: ClassPackStatus;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

/** Body for POST /students/:profileId/class-packs. */
export const IssueClassPackBodySchema = t.Object({
  plan_id: t.String({ minLength: 1 }),
  starts_at: t.Optional(t.String({ format: 'date-time' })),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type ClassPackTable = 'class_packs';
export const CLASSPACK_TABLE: ClassPackTable = 'class_packs';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeClassPackInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
