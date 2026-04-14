import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type TemplateVisibility = 'public' | 'internal';

export interface ClassTemplate {
  id: string;
  title: string;
  description?: string;
  dance_style?: string;
  level?: string;
  duration_minutes: number;
  capacity: number;
  /** RFC 5545 RRULE string (may include DTSTART). Null for one-offs. */
  recurrence_rrule?: string;
  start_date: string;
  end_date?: string;
  visibility: TemplateVisibility;
  /** Comma-separated subset of: drop_in, membership, class_pack, workshop_ticket */
  allowed_pricing_types?: string;
  school: string;
  location?: string;
  room?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateClassTemplateDto {
  title: string;
  description?: string;
  dance_style?: string;
  level?: string;
  duration_minutes: number;
  capacity: number;
  recurrence_rrule?: string;
  start_date: string;
  end_date?: string;
  visibility: TemplateVisibility;
  allowed_pricing_types?: string;
  school: string; // full record id, e.g. 'schools:abc'
  location?: string;
  room?: string;
}

export interface UpdateClassTemplateDto {
  title?: string;
  description?: string;
  dance_style?: string;
  level?: string;
  duration_minutes?: number;
  capacity?: number;
  recurrence_rrule?: string;
  start_date?: string;
  end_date?: string;
  visibility?: TemplateVisibility;
  allowed_pricing_types?: string;
  location?: string;
  room?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const VisibilitySchema = t.Union([t.Literal('public'), t.Literal('internal')]);

/** Body for POST /schools/:schoolId/class-templates. */
export const CreateClassTemplateBodySchema = t.Object({
  title: t.String({ minLength: 1 }),
  description: t.Optional(t.String()),
  dance_style: t.Optional(t.String()),
  level: t.Optional(t.String()),
  duration_minutes: t.Number({ minimum: 1 }),
  capacity: t.Number({ minimum: 1 }),
  recurrence_rrule: t.Optional(t.String()),
  start_date: t.String({ format: 'date-time' }),
  end_date: t.Optional(t.String({ format: 'date-time' })),
  visibility: VisibilitySchema,
  allowed_pricing_types: t.Optional(t.String()),
  location_id: t.Optional(t.String()),
  room_id: t.Optional(t.String()),
  /** Optional profile ids of instructors; `teaches` relations created. */
  instructor_profile_ids: t.Optional(t.Array(t.String())),
});

/** Body for PATCH /class-templates/:id. */
export const UpdateClassTemplateBodySchema = t.Object({
  title: t.Optional(t.String({ minLength: 1 })),
  description: t.Optional(t.String()),
  dance_style: t.Optional(t.String()),
  level: t.Optional(t.String()),
  duration_minutes: t.Optional(t.Number({ minimum: 1 })),
  capacity: t.Optional(t.Number({ minimum: 1 })),
  recurrence_rrule: t.Optional(t.String()),
  start_date: t.Optional(t.String({ format: 'date-time' })),
  end_date: t.Optional(t.String({ format: 'date-time' })),
  visibility: t.Optional(VisibilitySchema),
  allowed_pricing_types: t.Optional(t.String()),
  location_id: t.Optional(t.String()),
  room_id: t.Optional(t.String()),
  instructor_profile_ids: t.Optional(t.Array(t.String())),
  /** 'future' (default): rematerialize sessions whose starts_at >= now(); 'none': skip. */
  apply_scope: t.Optional(t.Union([t.Literal('future'), t.Literal('none')])),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type ClassTemplateTable = 'class_templates';
export const CLASSTEMPLATE_TABLE: ClassTemplateTable = 'class_templates';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeClassTemplateInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
