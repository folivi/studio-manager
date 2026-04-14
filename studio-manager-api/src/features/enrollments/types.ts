import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type EnrollmentStatus =
  | 'pending'
  | 'confirmed'
  | 'waitlisted'
  | 'cancelled'
  | 'attended'
  | 'no_show';

export type PricingSource = 'membership' | 'class_pack' | 'drop_in';

export interface Enrollment {
  id: string;
  status: EnrollmentStatus;
  booked_at: string;
  booked_by?: string;
  student: string;
  session: string;
  membership?: string;
  class_pack?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateEnrollmentDto {
  status: EnrollmentStatus;
  booked_at: string;
  booked_by?: string;
  student: string;
  session: string;
  membership?: string;
  class_pack?: string;
}

export interface UpdateEnrollmentDto {
  status?: EnrollmentStatus;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const PricingSourceSchema = t.Union([
  t.Literal('membership'),
  t.Literal('class_pack'),
  t.Literal('drop_in'),
]);

/**
 * Body for POST /sessions/:id/book.
 * - When called by a student, `student_profile_id` may be omitted (defaults to self).
 * - When called by staff, `student_profile_id` is required.
 * - `pricing_source` selects which pricing path to use; the relevant
 *   membership_id / class_pack_id / drop_in_plan_id is then required.
 */
export const BookSessionBodySchema = t.Object({
  student_profile_id: t.Optional(t.String()),
  pricing_source: PricingSourceSchema,
  membership_id: t.Optional(t.String()),
  class_pack_id: t.Optional(t.String()),
  /**
   * For `pricing_source='drop_in'`: the pricing plan id (kind=`drop_in`)
   * to charge. Phase 8 generates an unpaid invoice from this plan on
   * confirmation.
   */
  drop_in_plan_id: t.Optional(t.String()),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type EnrollmentTable = 'enrollments';
export const ENROLLMENT_TABLE: EnrollmentTable = 'enrollments';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeEnrollmentInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}

// ─── State machine ───────────────────────────────────────────────────────────

/**
 * Allowed status transitions. Empty arrays mean a terminal state. Booking
 * (`book(...)`) creates rows directly in `confirmed`/`waitlisted`/`pending`
 * (the latter for drop-in awaiting payment in Phase 8). All in-flight
 * transitions go through `transition(from, to)` which throws ConflictError
 * for an invalid transition.
 */
export const TRANSITIONS: Record<EnrollmentStatus, EnrollmentStatus[]> = {
  pending: ['confirmed', 'waitlisted', 'cancelled'],
  confirmed: ['cancelled', 'attended', 'no_show'],
  waitlisted: ['confirmed', 'cancelled'],
  cancelled: [],
  attended: [],
  no_show: [],
};

export function canTransition(from: EnrollmentStatus, to: EnrollmentStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}
