import { t } from 'elysia';

// ─── Model ───────────────────────────────────────────────────────────────────

export interface Organization {
  id: string;
  name: string;
  vat_number?: string;
  currency: string;
  timezone: string;
  locale: string;
  contact_email?: string;
  contact_phone?: string;
  address?: string;
  /** Profile that originally created the org (or whoever it was transferred
   *  to via `POST /orgs/:id/transfer-ownership`). The single profile entitled
   *  to manage the subscription — see `rebac.organization.canManageBilling`.
   *  Option-typed for one release cycle to accommodate the backfill (see
   *  migration `003_backfill_org_created_by.surql`); tightening to NOT NULL
   *  is tracked separately. */
  created_by?: string;
  created_at: string;
  updated_at: string;
}

/** Body schema for transfer-ownership — kept here so both the route's
 *  TypeBox validation and the service share one source of truth. */
export interface TransferOwnershipDto {
  to_profile_id: string;
}

// ─── DTOs ────────────────────────────────────────────────────────────────────

export interface CreateOrganizationDto {
  name: string;
  vat_number?: string;
  currency: string;
  timezone: string;
  locale: string;
  contact_email?: string;
  contact_phone?: string;
  address?: string;
}

export interface UpdateOrganizationDto {
  name?: string;
  vat_number?: string;
  currency?: string;
  timezone?: string;
  locale?: string;
  contact_email?: string;
  contact_phone?: string;
  address?: string;
}

// ─── TypeBox schemas (runtime validation) ────────────────────────────────────

export const CreateOrganizationSchema = t.Object({
  name: t.String({ minLength: 1 }),
  vat_number: t.Optional(t.String()),
  currency: t.String({ minLength: 1 }),
  timezone: t.String({ minLength: 1 }),
  locale: t.String({ minLength: 1 }),
  contact_email: t.Optional(t.String()),
  contact_phone: t.Optional(t.String()),
  address: t.Optional(t.String()),
});
export const UpdateOrganizationSchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  vat_number: t.Optional(t.String()),
  currency: t.Optional(t.String({ minLength: 1 })),
  timezone: t.Optional(t.String({ minLength: 1 })),
  locale: t.Optional(t.String({ minLength: 1 })),
  contact_email: t.Optional(t.String()),
  contact_phone: t.Optional(t.String()),
  address: t.Optional(t.String()),
});

export const TransferOwnershipSchema = t.Object({
  to_profile_id: t.String({ minLength: 1 }),
});

export type OrganizationTable = 'organizations';
export const ORGANIZATION_TABLE: OrganizationTable = 'organizations';

// ─── Input sanitization ─────────────────────────────────────────────────────

export function sanitizeOrganizationInput<T extends object>(data: T): T {
  const result = { ...data };
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string') {
      (result as any)[key] = value.trim();
    }
  }
  return result;
}
