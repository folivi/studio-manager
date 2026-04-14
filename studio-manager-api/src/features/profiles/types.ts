import { t } from 'elysia';

// ─── Dance role enum ──────────────────────────────────────────────────────────

export const DANCE_ROLES = ['leader', 'follower', 'both', 'not_applicable'] as const;
export type DanceRole = (typeof DANCE_ROLES)[number];

/** Reusable TypeBox schema for the dance_role enum — import in controllers too. */
export const DanceRoleSchema = t.Union([
  t.Literal('leader'),
  t.Literal('follower'),
  t.Literal('both'),
  t.Literal('not_applicable'),
]);

// ─── Model ───────────────────────────────────────────────────────────────────

export interface Profile {
  id: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  phone?: string;
  language?: string;
  photo_url?: string;
  dance_role?: DanceRole;
  notifications_opt_out?: boolean;
  user: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateProfileDto {
  first_name?: string;
  last_name?: string;
  display_name?: string;
  phone?: string;
  language?: string;
  photo_url?: string;
  dance_role?: DanceRole;
  notifications_opt_out?: boolean;
  user: string;
}

export interface UpdateProfileDto {
  first_name?: string;
  last_name?: string;
  display_name?: string;
  phone?: string;
  language?: string;
  photo_url?: string;
  dance_role?: DanceRole;
  notifications_opt_out?: boolean;
  user?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateProfileSchema = t.Object({
  first_name: t.Optional(t.String()),
  last_name: t.Optional(t.String()),
  display_name: t.Optional(t.String()),
  phone: t.Optional(t.String()),
  language: t.Optional(t.String()),
  photo_url: t.Optional(t.String()),
  dance_role: t.Optional(DanceRoleSchema),
  notifications_opt_out: t.Optional(t.Boolean()),
  user: t.String(),
});
export const UpdateProfileSchema = t.Object({
  first_name: t.Optional(t.String()),
  last_name: t.Optional(t.String()),
  display_name: t.Optional(t.String()),
  phone: t.Optional(t.String()),
  language: t.Optional(t.String()),
  photo_url: t.Optional(t.String()),
  dance_role: t.Optional(DanceRoleSchema),
  notifications_opt_out: t.Optional(t.Boolean()),
  user: t.Optional(t.String()),
});

export type ProfileTable = 'profiles';
export const PROFILE_TABLE: ProfileTable = 'profiles';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeProfileInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
