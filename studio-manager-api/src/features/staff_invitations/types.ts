import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface StaffInvitation {
  id: string;
  email: string;
  role: string;
  token_hash: string;
  expires_at: string;
  accepted_at?: string;
  organization?: string;
  school?: string;
  invited_by: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateStaffInvitationDto {
  email: string;
  role: string;
  token_hash: string;
  expires_at: string;
  accepted_at?: string;
  organization?: string;
  school?: string;
  invited_by: string;
}

export interface UpdateStaffInvitationDto {
  email?: string;
  role?: string;
  token_hash?: string;
  expires_at?: string;
  accepted_at?: string;
  organization?: string;
  school?: string;
  invited_by?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateStaffInvitationSchema = t.Object({
  email: t.String({ minLength: 1 }),
  role: t.String({ minLength: 1 }),
  token_hash: t.String({ minLength: 1 }),
  expires_at: t.String({ format: "date-time" }),
  accepted_at: t.Optional(t.String({ format: "date-time" })),
  organization: t.Optional(t.String()),
  school: t.Optional(t.String()),
  invited_by: t.String(),
});
export const UpdateStaffInvitationSchema = t.Object({
  email: t.Optional(t.String({ minLength: 1 })),
  role: t.Optional(t.String({ minLength: 1 })),
  token_hash: t.Optional(t.String({ minLength: 1 })),
  expires_at: t.Optional(t.String({ format: "date-time" })),
  accepted_at: t.Optional(t.String({ format: "date-time" })),
  organization: t.Optional(t.String()),
  school: t.Optional(t.String()),
  invited_by: t.Optional(t.String()),
});

export type StaffInvitationTable = 'staff_invitations';
export const STAFFINVITATION_TABLE: StaffInvitationTable = 'staff_invitations';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeStaffInvitationInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
