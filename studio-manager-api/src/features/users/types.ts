import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  email: string;
  uid: string;
  email_verified: boolean;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateUserDto {
  email: string;
  uid: string;
}

export interface UpdateUserDto {
  email?: string;
  uid?: string;
  email_verified?: boolean;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateUserSchema = t.Object({
  email: t.String({ minLength: 1 }),
  uid: t.String({ minLength: 1 }),
});
export const UpdateUserSchema = t.Object({
  email: t.Optional(t.String({ minLength: 1 })),
  uid: t.Optional(t.String({ minLength: 1 })),
});

export type UserTable = 'users';
export const USER_TABLE: UserTable = 'users';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeUserInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
