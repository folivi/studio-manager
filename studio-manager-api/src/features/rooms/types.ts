import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface Room {
  id: string;
  name: string;
  capacity: number;
  active: boolean;
  notes?: string;
  location: string;
  created_at: string;
  updated_at: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateRoomDto {
  name: string;
  capacity: number;
  active: boolean;
  notes?: string;
  location: string;
}

export interface UpdateRoomDto {
  name?: string;
  capacity?: number;
  active?: boolean;
  notes?: string;
  location?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateRoomSchema = t.Object({
  name: t.String({ minLength: 1 }),
  capacity: t.Number(),
  active: t.Boolean(),
  notes: t.Optional(t.String()),
  location: t.String(),
});
export const UpdateRoomSchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  capacity: t.Optional(t.Number()),
  active: t.Optional(t.Boolean()),
  notes: t.Optional(t.String()),
  location: t.Optional(t.String()),
});

export type RoomTable = 'rooms';
export const ROOM_TABLE: RoomTable = 'rooms';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeRoomInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
