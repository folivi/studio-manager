import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────
//
// Phase 3 extended `member_of_school` with per-school context for instructors
// and students. Instructors and students are NOT separate entities — they
// are regular profiles whose role-at-this-school lives on this edge.
//
// Fields are split into three groups:
//   - Common: role, is_instructor, notes
//   - Instructor-only (meaningful when is_instructor=true): biography,
//     dance_styles, levels, social_links
//   - Student-only (meaningful when role='student'): active, tags,
//     student_dance_role
//
// The schema carries all fields as optional; the service enforces semantic
// coherence (e.g. students cannot have is_instructor=true).

export type SchoolMemberRole = 'owner' | 'manager' | 'receptionist' | 'instructor' | 'student';

export interface MemberOfSchool {
  id: string;
  in: string;
  out: string;
  role: SchoolMemberRole;
  is_instructor?: boolean;
  notes?: string;
  // Instructor-only
  biography?: string;
  dance_styles?: string;
  levels?: string;
  social_links?: string;
  // Student-only
  active?: boolean;
  tags?: string;
  student_dance_role?: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateMemberOfSchoolDto {
  in: string;
  out: string;
  role: SchoolMemberRole;
  is_instructor?: boolean;
  notes?: string;
  biography?: string;
  dance_styles?: string;
  levels?: string;
  social_links?: string;
  active?: boolean;
  tags?: string;
  student_dance_role?: string;
}

export interface UpdateMemberOfSchoolDto {
  role?: SchoolMemberRole;
  is_instructor?: boolean;
  notes?: string;
  biography?: string;
  dance_styles?: string;
  levels?: string;
  social_links?: string;
  active?: boolean;
  tags?: string;
  student_dance_role?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

const RoleSchema = t.Union([
  t.Literal('owner'),
  t.Literal('manager'),
  t.Literal('receptionist'),
  t.Literal('instructor'),
  t.Literal('student'),
]);

export const CreateMemberOfSchoolSchema = t.Object({
  in: t.String({ minLength: 1 }),
  out: t.String({ minLength: 1 }),
  role: RoleSchema,
  is_instructor: t.Optional(t.Boolean()),
  notes: t.Optional(t.String()),
  biography: t.Optional(t.String()),
  dance_styles: t.Optional(t.String()),
  levels: t.Optional(t.String()),
  social_links: t.Optional(t.String()),
  active: t.Optional(t.Boolean()),
  tags: t.Optional(t.String()),
  student_dance_role: t.Optional(t.String()),
});

export const UpdateMemberOfSchoolSchema = t.Object({
  role: t.Optional(RoleSchema),
  is_instructor: t.Optional(t.Boolean()),
  notes: t.Optional(t.String()),
  biography: t.Optional(t.String()),
  dance_styles: t.Optional(t.String()),
  levels: t.Optional(t.String()),
  social_links: t.Optional(t.String()),
  active: t.Optional(t.Boolean()),
  tags: t.Optional(t.String()),
  student_dance_role: t.Optional(t.String()),
});

/** Fields a staff member may set on their own membership (instructor details). */
export const SelfInstructorDetailsSchema = t.Object({
  biography: t.Optional(t.String()),
  dance_styles: t.Optional(t.String()),
  levels: t.Optional(t.String()),
  social_links: t.Optional(t.String()),
});

/** Fields an admin may set on a student's membership. */
export const AdminStudentDetailsSchema = t.Object({
  active: t.Optional(t.Boolean()),
  tags: t.Optional(t.String()),
  student_dance_role: t.Optional(t.String()),
  notes: t.Optional(t.String()),
});

/** Fields an admin may set on an instructor's membership. */
export const AdminInstructorDetailsSchema = t.Object({
  biography: t.Optional(t.String()),
  dance_styles: t.Optional(t.String()),
  levels: t.Optional(t.String()),
  social_links: t.Optional(t.String()),
  notes: t.Optional(t.String()),
});

/** Fields an admin may change when reassigning role / instructor flag. */
export const SetMemberRoleSchema = t.Object({
  role: t.Optional(RoleSchema),
  is_instructor: t.Optional(t.Boolean()),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export const MEMBER_OF_SCHOOL_TABLE = 'member_of_school';
export const MEMBER_OF_SCHOOL_IN_TABLE = 'profiles';
export const MEMBER_OF_SCHOOL_OUT_TABLE = 'schools';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeMemberOfSchoolInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
