import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type SessionStatus = 'scheduled' | 'cancelled' | 'completed';

export interface ClassSession {
  id: string;
  starts_at: string;
  ends_at: string;
  status: SessionStatus;
  capacity: number;
  template?: string;
  room?: string;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateClassSessionDto {
  starts_at: string;
  ends_at: string;
  status: SessionStatus;
  capacity: number;
  template?: string;
  room?: string;
  school: string;
}

export interface UpdateClassSessionDto {
  starts_at?: string;
  ends_at?: string;
  status?: SessionStatus;
  capacity?: number;
  room?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const StatusSchema = t.Union([
  t.Literal('scheduled'),
  t.Literal('cancelled'),
  t.Literal('completed'),
]);

/** Body for PATCH /sessions/:id (single-session edit). */
export const UpdateClassSessionBodySchema = t.Object({
  starts_at: t.Optional(t.String({ format: 'date-time' })),
  ends_at: t.Optional(t.String({ format: 'date-time' })),
  capacity: t.Optional(t.Number({ minimum: 1 })),
  room_id: t.Optional(t.String()),
  instructor_profile_ids: t.Optional(t.Array(t.String())),
  status: t.Optional(StatusSchema),
});

/** Body for POST /schools/:id/sessions (manual one-off). */
export const CreateOneOffSessionSchema = t.Object({
  starts_at: t.String({ format: 'date-time' }),
  ends_at: t.String({ format: 'date-time' }),
  capacity: t.Number({ minimum: 1 }),
  room_id: t.Optional(t.String()),
  instructor_profile_ids: t.Optional(t.Array(t.String())),
});

/** Body for POST /sessions/:id/duplicate. */
export const DuplicateSessionSchema = t.Object({
  starts_at: t.String({ format: 'date-time' }),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type ClassSessionTable = 'class_sessions';
export const CLASSSESSION_TABLE: ClassSessionTable = 'class_sessions';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeClassSessionInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
