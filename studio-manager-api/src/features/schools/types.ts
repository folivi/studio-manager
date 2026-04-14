import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface School {
  id: string;
  name: string;
  timezone?: string;
  currency?: string;
  cancellation_hours?: number;
  enrollment_open?: boolean;
  waitlist_enabled?: boolean;
  booking_deadline_minutes?: number;
  branding_logo_url?: string;
  contact_email?: string;
  organization: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateSchoolDto {
  name: string;
  timezone?: string;
  currency?: string;
  cancellation_hours?: number;
  enrollment_open?: boolean;
  waitlist_enabled?: boolean;
  booking_deadline_minutes?: number;
  branding_logo_url?: string;
  contact_email?: string;
  organization: string;
}

export interface UpdateSchoolDto {
  name?: string;
  timezone?: string;
  currency?: string;
  cancellation_hours?: number;
  enrollment_open?: boolean;
  waitlist_enabled?: boolean;
  booking_deadline_minutes?: number;
  branding_logo_url?: string;
  contact_email?: string;
  organization?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateSchoolSchema = t.Object({
  name: t.String({ minLength: 1 }),
  timezone: t.Optional(t.String()),
  currency: t.Optional(t.String()),
  cancellation_hours: t.Optional(t.Number()),
  enrollment_open: t.Optional(t.Boolean()),
  waitlist_enabled: t.Optional(t.Boolean()),
  booking_deadline_minutes: t.Optional(t.Number()),
  branding_logo_url: t.Optional(t.String()),
  contact_email: t.Optional(t.String()),
  organization: t.String(),
});
export const UpdateSchoolSchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  timezone: t.Optional(t.String()),
  currency: t.Optional(t.String()),
  cancellation_hours: t.Optional(t.Number()),
  enrollment_open: t.Optional(t.Boolean()),
  waitlist_enabled: t.Optional(t.Boolean()),
  booking_deadline_minutes: t.Optional(t.Number()),
  branding_logo_url: t.Optional(t.String()),
  contact_email: t.Optional(t.String()),
  organization: t.Optional(t.String()),
});

export type SchoolTable = 'schools';
export const SCHOOL_TABLE: SchoolTable = 'schools';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeSchoolInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
