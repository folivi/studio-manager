import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface MemberOfOrg {
  id: string;
  in: string;
  out: string;
  role: string;
  joined_at: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateMemberOfOrgDto {
  in: string;
  out: string;
  role: string;
  joined_at: string;
}

export interface UpdateMemberOfOrgDto {
  role?: string;
  joined_at?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateMemberOfOrgSchema = t.Object({
  in: t.String({ minLength: 1 }),
  out: t.String({ minLength: 1 }),
  role: t.String({ minLength: 1 }),
  joined_at: t.String({ format: "date-time" }),
});

export const UpdateMemberOfOrgSchema = t.Object({
  role: t.Optional(t.String({ minLength: 1 })),
  joined_at: t.Optional(t.String({ format: "date-time" })),
});

// ─── Table constants ─────────────────────────────────────────────────────────

export const MEMBER_OF_ORG_TABLE = 'member_of_org';
export const MEMBER_OF_ORG_IN_TABLE = 'profiles';
export const MEMBER_OF_ORG_OUT_TABLE = 'organizations';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeMemberOfOrgInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
