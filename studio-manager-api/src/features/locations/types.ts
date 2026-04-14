import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface Location {
  id: string;
  name: string;
  address?: string;
  city?: string;
  country?: string;
  school: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateLocationDto {
  name: string;
  address?: string;
  city?: string;
  country?: string;
  school: string;
}

export interface UpdateLocationDto {
  name?: string;
  address?: string;
  city?: string;
  country?: string;
  school?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateLocationSchema = t.Object({
  name: t.String({ minLength: 1 }),
  address: t.Optional(t.String()),
  city: t.Optional(t.String()),
  country: t.Optional(t.String()),
  school: t.String(),
});
export const UpdateLocationSchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  address: t.Optional(t.String()),
  city: t.Optional(t.String()),
  country: t.Optional(t.String()),
  school: t.Optional(t.String()),
});

export type LocationTable = 'locations';
export const LOCATION_TABLE: LocationTable = 'locations';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeLocationInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
