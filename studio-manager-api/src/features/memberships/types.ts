import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export type MembershipStatus = 'active' | 'expired' | 'cancelled';

export interface Membership {
  id: string;
  starts_at: string;
  ends_at: string;
  status: MembershipStatus;
  plan: string;
  student: string;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateMembershipDto {
  starts_at: string;
  ends_at: string;
  status: MembershipStatus;
  plan: string;
  student: string;
  school: string;
}

export interface UpdateMembershipDto {
  status?: MembershipStatus;
  ends_at?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

/** Body for POST /students/:profileId/memberships. */
export const IssueMembershipBodySchema = t.Object({
  plan_id: t.String({ minLength: 1 }),
  starts_at: t.Optional(t.String({ format: 'date-time' })),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export type MembershipTable = 'memberships';
export const MEMBERSHIP_TABLE: MembershipTable = 'memberships';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeMembershipInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as Record<string, unknown>)[key] = value.trim();
    }
  }
  return result;
}
