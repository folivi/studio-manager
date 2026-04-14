/**
 * Relationship-Based Access Control (ReBAC).
 *
 * Authorization is decided by traversing the domain graph rather than by
 * matching a flat role list. Every permission is a function that answers
 * "does this profile have permission P on object O?" by walking SurrealDB
 * relations, following `record<...>` links, and checking edge-field roles.
 *
 * Two namespaces fall outside the pure-graph model:
 *   - `rebac.organization.canManageBilling` — strict equality against the
 *     org's `created_by` field. Org membership with role=owner is NOT
 *     enough; only the *creator* (or whoever ownership has been transferred
 *     to via `POST /orgs/:id/transfer-ownership`) can touch billing.
 *   - `rebac.platform.canManageCatalog` — checks the auth-shadow `users`
 *     row's `is_platform_admin` flag, set out-of-band by ops via
 *     `scripts/seed-founding-admin.ts`. Used to gate the
 *     `/platform/subscription-plans` and `/platform/subscription-addons`
 *     CRUD routes.
 *
 * Why ReBAC (vs RBAC):
 * - Hierarchy is inherent, not bolted on. Organization owners automatically
 *   have permissions on every school of that org, and transitively on every
 *   location, room, class template, session, etc. — without duplicating
 *   role checks in every controller.
 * - Object-scoped permissions (e.g. "can this instructor mark attendance
 *   on THIS session") fall out naturally from graph edges.
 * - The data model is already graph-shaped in SurrealDB; ReBAC consumes
 *   the existing relations (`member_of_org`, `member_of_school`) and record
 *   links (`schools.organization`, `locations.school`, `rooms.location`)
 *   without needing extra tables.
 *
 * Building blocks:
 * - `resolveProfileId(authUser)` — Firebase token → users → profiles chain.
 *   (Lives in `identity.ts` for reuse; re-exported here for symmetry.)
 * - `edgeRole(edgeTable, from, to)` — read the `role` field from an edge,
 *   or null if no edge exists.
 * - `recordLink(fromTable, fromId, field)` — follow a `record<T>` link,
 *   returning the bare target id.
 *
 * Permission catalog:
 * - `rebac.organization.*` — checks against `member_of_org`.
 * - `rebac.school.*` — checks against `member_of_school`, falling back to
 *   the school's parent org via `schools.organization`.
 * - `rebac.location.*` — derives from `locations.school` then delegates.
 * - `rebac.room.*` — derives from `rooms.location` → `locations.school`.
 *
 * Extending the model: add a new permission by writing a function that
 * traverses the relevant edges. No DSL, no code generation — just queries.
 * If this grows beyond ~30 permissions, consider a declarative rules table.
 */

import { Elysia } from 'elysia';
import { db } from '../config/database';
import { logger } from '../config/logger';
import { bareId, resolveProfileId } from './identity';
import type { AuthUser } from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * The `role` values stored on membership edges. Kept as a union for type
 * safety when writing edges; the ReBAC layer itself doesn't hardcode the
 * role set — it just checks whether the edge's `role` is one of a given
 * list.
 */
export type Role = 'owner' | 'manager' | 'instructor' | 'receptionist' | 'student';

// ─── Low-level graph primitives ──────────────────────────────────────────────

/**
 * Return the `role` field on an edge from `fromId` (in table `fromTable`)
 * to `toId` (in table `toTable`) via `edgeTable`. Null if no edge exists.
 * `toId` / `fromId` are bare (no table prefix).
 */
async function edgeRole(
  edgeTable: string,
  fromTable: string,
  fromId: string,
  toTable: string,
  toId: string,
): Promise<string | null> {
  try {
    // `in`/`out` on a RELATION table hold full record ids; compare via
    // `type::thing()` so callers supply bare ids.
    const result = await db.query<[Array<{ role: string }>]>(
      `SELECT role FROM type::table($edge)
         WHERE in = type::thing($ft, $fi)
           AND out = type::thing($tt, $ti)
         LIMIT 1`,
      { edge: edgeTable, ft: fromTable, fi: fromId, tt: toTable, ti: toId },
    );
    return result?.[0]?.[0]?.role ?? null;
  } catch (err) {
    logger.warn({ err, edgeTable, fromId, toId }, 'edgeRole query failed');
    return null;
  }
}

/**
 * Follow a `record<T>` field on a row and return the target's bare id.
 * Null if the row or field is missing.
 */
async function recordLink(
  fromTable: string,
  fromId: string,
  field: string,
): Promise<string | null> {
  try {
    const result = await db.query<[Array<Record<string, unknown>>]>(
      `SELECT ${field} FROM type::thing($t, $i) LIMIT 1`,
      { t: fromTable, i: fromId },
    );
    const row = result?.[0]?.[0];
    const raw = row?.[field];
    if (!raw) return null;
    return bareId(raw);
  } catch (err) {
    logger.warn({ err, fromTable, fromId, field }, 'recordLink query failed');
    return null;
  }
}

// ─── Membership helpers (org-level, school-level) ────────────────────────────

/** True if profile has any of `roles` on the organization via `member_of_org`. */
async function hasOrgRole(profileId: string, organizationId: string, roles: Role[]): Promise<boolean> {
  const role = await edgeRole('member_of_org', 'profiles', profileId, 'organizations', organizationId);
  return role !== null && roles.includes(role as Role);
}

/** True if profile has any of `roles` on the school via `member_of_school`. */
async function hasSchoolRole(profileId: string, schoolId: string, roles: Role[]): Promise<boolean> {
  const role = await edgeRole('member_of_school', 'profiles', profileId, 'schools', schoolId);
  return role !== null && roles.includes(role as Role);
}

/** True if profile has any of `roles` on the school's *parent org*. */
async function hasParentOrgRole(profileId: string, schoolId: string, roles: Role[]): Promise<boolean> {
  const orgId = await recordLink('schools', schoolId, 'organization');
  if (!orgId) return false;
  return hasOrgRole(profileId, orgId, roles);
}

/**
 * True iff `profileId` is the value of `organizations.created_by` for `orgId`.
 * Strict equality, not graph traversal — co-owners (other `member_of_org`
 * rows with role=owner) do NOT pass this check; they have to be promoted via
 * `POST /orgs/:id/transfer-ownership` first.
 */
async function isOrgCreator(profileId: string, orgId: string): Promise<boolean> {
  try {
    const result = await db.query<[Array<{ created_by: unknown }>]>(
      `SELECT created_by FROM type::thing('organizations', $oid) LIMIT 1`,
      { oid: orgId },
    );
    const raw = result?.[0]?.[0]?.created_by;
    if (!raw) return false;
    return bareId(raw) === profileId;
  } catch (err) {
    logger.warn({ err, orgId }, 'isOrgCreator query failed');
    return false;
  }
}

/**
 * True iff the user behind `profileId` has `users.is_platform_admin = true`.
 * Walks `profiles → user → users.is_platform_admin` in a single query.
 * Per-request memoised at the call site (use `requirePermission` once, the
 * resolver caches the result on the ctx via the `_permOk` derive).
 */
async function isPlatformAdmin(profileId: string): Promise<boolean> {
  try {
    const result = await db.query<[Array<{ is_platform_admin: boolean }>]>(
      `SELECT user.is_platform_admin AS is_platform_admin
         FROM type::thing('profiles', $pid)
         LIMIT 1`,
      { pid: profileId },
    );
    return result?.[0]?.[0]?.is_platform_admin === true;
  } catch (err) {
    logger.warn({ err, profileId }, 'isPlatformAdmin query failed');
    return false;
  }
}

// ─── Permission catalog ──────────────────────────────────────────────────────

export const rebac = {
  organization: {
    /** View an org's details. Owners, managers, and any school member of a
     * school in this org also implicitly see the org's public info via
     * `GET /me/organizations`. This permission gates the admin-level read. */
    canView: (profileId: string, orgId: string) => hasOrgRole(profileId, orgId, ['owner', 'manager']),
    canEdit: (profileId: string, orgId: string) => hasOrgRole(profileId, orgId, ['owner', 'manager']),
    canDelete: (profileId: string, orgId: string) => hasOrgRole(profileId, orgId, ['owner']),
    canInviteStaff: (profileId: string, orgId: string) => hasOrgRole(profileId, orgId, ['owner', 'manager']),
    canListMembers: (profileId: string, orgId: string) => hasOrgRole(profileId, orgId, ['owner', 'manager']),
    canCreateSchool: (profileId: string, orgId: string) => hasOrgRole(profileId, orgId, ['owner', 'manager']),
    /**
     * Manage the org's subscription (Checkout, cancel, resume, attach/
     * detach add-ons, view billing details, transfer ownership). Restricted
     * to the single profile referenced by `organizations.created_by` —
     * see `isOrgCreator`. Co-owners need a transfer first.
     */
    canManageBilling: (profileId: string, orgId: string) => isOrgCreator(profileId, orgId),
    /**
     * Transfer ownership of the org. Same restriction as billing — only
     * the current `created_by` profile may hand off.
     */
    canTransferOwnership: (profileId: string, orgId: string) => isOrgCreator(profileId, orgId),
  },

  /**
   * Platform-admin namespace. Gates the `/platform/subscription-plans` and
   * `/platform/subscription-addons` CRUD routes. Resolves entirely off
   * `users.is_platform_admin`, set out-of-band — no API path elevates a
   * user to platform admin.
   */
  platform: {
    canManageCatalog: (profileId: string) => isPlatformAdmin(profileId),
  },

  school: {
    /** Any school member can view; parent org owners/managers inherit. */
    canView: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager', 'receptionist', 'instructor']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    canEdit: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    canDelete: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner'])),

    /** Create/update locations, rooms, class templates, sessions. */
    canManageFacilities: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    /** Manage students (create/search/tag/deactivate). Receptionist included. */
    canManageStudents: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager', 'receptionist']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    /** Manage instructors/staff roster of this school. */
    canManageStaff: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    /** Mark attendance (any instructor, receptionist, manager, owner, or org owner/manager). */
    canMarkAttendance: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager', 'receptionist', 'instructor']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    /** Record payments / manage invoices. */
    canManageFinance: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager', 'receptionist']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),
  },

  location: {
    canView: async (profileId: string, locationId: string) => {
      const schoolId = await recordLink('locations', locationId, 'school');
      return schoolId ? rebac.school.canView(profileId, schoolId) : false;
    },
    canEdit: async (profileId: string, locationId: string) => {
      const schoolId = await recordLink('locations', locationId, 'school');
      return schoolId ? rebac.school.canManageFacilities(profileId, schoolId) : false;
    },
  },

  room: {
    canView: async (profileId: string, roomId: string) => {
      const locationId = await recordLink('rooms', roomId, 'location');
      if (!locationId) return false;
      return rebac.location.canView(profileId, locationId);
    },
    canEdit: async (profileId: string, roomId: string) => {
      const locationId = await recordLink('rooms', roomId, 'location');
      if (!locationId) return false;
      return rebac.location.canEdit(profileId, locationId);
    },
  },

  class_template: {
    canView: async (profileId: string, templateId: string) => {
      const schoolId = await recordLink('class_templates', templateId, 'school');
      return schoolId ? rebac.school.canView(profileId, schoolId) : false;
    },
    canEdit: async (profileId: string, templateId: string) => {
      const schoolId = await recordLink('class_templates', templateId, 'school');
      return schoolId ? rebac.school.canManageFacilities(profileId, schoolId) : false;
    },
  },

  pricing_plan: {
    canView: async (profileId: string, planId: string) => {
      const schoolId = await recordLink('pricing_plans', planId, 'school');
      return schoolId ? rebac.school.canView(profileId, schoolId) : false;
    },
    canEdit: async (profileId: string, planId: string) => {
      const schoolId = await recordLink('pricing_plans', planId, 'school');
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
  },

  membership: {
    canView: async (profileId: string, membershipId: string) => {
      const schoolId = await recordLink('memberships', membershipId, 'school');
      const studentRid = await recordLink('memberships', membershipId, 'student');
      // The student themselves can always view their own membership.
      if (studentRid && studentRid === profileId) return true;
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
    canCancel: async (profileId: string, membershipId: string) => {
      const schoolId = await recordLink('memberships', membershipId, 'school');
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
  },

  class_pack: {
    canView: async (profileId: string, packId: string) => {
      const schoolId = await recordLink('class_packs', packId, 'school');
      const studentRid = await recordLink('class_packs', packId, 'student');
      if (studentRid && studentRid === profileId) return true;
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
    canCancel: async (profileId: string, packId: string) => {
      const schoolId = await recordLink('class_packs', packId, 'school');
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
  },

  class_session: {
    canView: async (profileId: string, sessionId: string) => {
      const schoolId = await recordLink('class_sessions', sessionId, 'school');
      return schoolId ? rebac.school.canView(profileId, schoolId) : false;
    },
    canEdit: async (profileId: string, sessionId: string) => {
      const schoolId = await recordLink('class_sessions', sessionId, 'school');
      return schoolId ? rebac.school.canManageFacilities(profileId, schoolId) : false;
    },
    /**
     * True iff the profile can mark attendance on this session:
     * - `school.canMarkAttendance` at the session's school (any staff or
     *   parent-org owner/manager), OR
     * - is an assigned instructor via the `leads` relation for this session.
     */
    canMarkAttendance: async (profileId: string, sessionId: string) => {
      const schoolId = await recordLink('class_sessions', sessionId, 'school');
      if (schoolId && (await rebac.school.canMarkAttendance(profileId, schoolId))) {
        return true;
      }
      // Is this profile in the `leads` relation for this session?
      try {
        const result = await db.query<[Array<{ id: unknown }>]>(
          `SELECT id FROM leads
             WHERE in = type::thing('profiles', $pid)
               AND out = type::thing('class_sessions', $sid)
             LIMIT 1`,
          { pid: profileId, sid: sessionId },
        );
        return (result?.[0]?.length ?? 0) > 0;
      } catch {
        return false;
      }
    },
  },

  enrollment: {
    canView: async (profileId: string, enrollmentId: string) => {
      const studentRid = await recordLink('enrollments', enrollmentId, 'student');
      // Owning student can always view their own enrollment.
      if (studentRid && studentRid === profileId) return true;
      const sessionId = await recordLink('enrollments', enrollmentId, 'session');
      if (!sessionId) return false;
      const schoolId = await recordLink('class_sessions', sessionId, 'school');
      return schoolId ? rebac.school.canManageStudents(profileId, schoolId) : false;
    },
    canCancel: async (profileId: string, enrollmentId: string) => {
      const studentRid = await recordLink('enrollments', enrollmentId, 'student');
      // Student can always cancel their own enrollment.
      if (studentRid && studentRid === profileId) return true;
      const sessionId = await recordLink('enrollments', enrollmentId, 'session');
      if (!sessionId) return false;
      const schoolId = await recordLink('class_sessions', sessionId, 'school');
      return schoolId ? rebac.school.canManageStudents(profileId, schoolId) : false;
    },
  },

  invoice: {
    canView: async (profileId: string, invoiceId: string) => {
      const studentRid = await recordLink('invoices', invoiceId, 'student');
      // Owning student auto-passes.
      if (studentRid && studentRid === profileId) return true;
      const schoolId = await recordLink('invoices', invoiceId, 'school');
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
    canRefund: async (profileId: string, invoiceId: string) => {
      const schoolId = await recordLink('invoices', invoiceId, 'school');
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
  },

  payment: {
    canView: async (profileId: string, paymentId: string) => {
      const schoolId = await recordLink('payments', paymentId, 'school');
      return schoolId ? rebac.school.canManageFinance(profileId, schoolId) : false;
    },
  },

  notification: {
    /**
     * Owning profile auto-passes; otherwise any school staff with
     * `canManageStudents` (notifications are student-facing data they may
     * need to debug). Per-row only — bulk audit uses
     * `school.canManageStudents` at the route level.
     */
    canView: async (profileId: string, notificationId: string) => {
      const ownerRid = await recordLink('notifications', notificationId, 'profile');
      if (ownerRid && ownerRid === profileId) return true;
      const schoolId = await recordLink('notifications', notificationId, 'school');
      return schoolId ? rebac.school.canManageStudents(profileId, schoolId) : false;
    },
  },

  audit_log: {
    /**
     * Audit logs are sensitive — only owners and managers (via the standard
     * org-inheritance chain) may read them. Receptionists and instructors
     * are explicitly excluded.
     */
    canView: async (profileId: string, schoolId: string) =>
      (await hasSchoolRole(profileId, schoolId, ['owner', 'manager']))
      || (await hasParentOrgRole(profileId, schoolId, ['owner', 'manager'])),

    canViewOrg: async (profileId: string, organizationId: string) =>
      (await hasOrgRole(profileId, organizationId, ['owner', 'manager'])),
  },
};

// ─── Elysia plugin ───────────────────────────────────────────────────────────

/**
 * Minimal shape of an Elysia handler context readable by permission checks.
 * We pass the full context to the check function so it can pick the object
 * id from params/body/query however the route shapes its input.
 */
export interface PermissionCtx {
  params?: Record<string, string | undefined> | undefined;
  body?: unknown;
  query?: Record<string, string | undefined> | undefined;
  user?: AuthUser | null;
}

/**
 * Elysia plugin — runs after `requireFirebaseAuth` (and typically after
 * `requireVerifiedEmail`). The `check` function receives the caller's
 * profile id and the handler context; it must return `true` iff the action
 * is permitted.
 *
 * Usage:
 *   .use(requirePermission(async (pid, { params }) =>
 *     rebac.school.canEdit(pid, params.schoolId!)
 *   ))
 *
 * Responses:
 *   - 401 UNAUTHORIZED   — no authenticated user
 *   - 403 PROFILE_REQUIRED — user has no profile yet
 *   - 403 FORBIDDEN      — profile lacks the permission
 */
export function requirePermission(
  check: (profileId: string, ctx: PermissionCtx) => Promise<boolean>,
) {
  return new Elysia({ name: 'requirePermission' })
    .resolve({ as: 'scoped' }, async ({ params, body, query, ...rest }) => {
      const user = (rest as { user?: AuthUser | null }).user ?? null;
      if (!user) {
        return {
          _permOk: false as const,
          _permReason: 'unauthenticated' as const,
          profileId: '' as string,
          user: null as AuthUser | null,
        };
      }
      const profileId = await resolveProfileId(user);
      if (!profileId) {
        return {
          _permOk: false as const,
          _permReason: 'no_profile' as const,
          profileId: '' as string,
          user,
        };
      }
      try {
        const ok = await check(profileId, {
          params: params as Record<string, string | undefined>,
          body,
          query: query as Record<string, string | undefined>,
          user,
        });
        return ok
          ? { _permOk: true as const, _permReason: 'ok' as const, profileId, user }
          : { _permOk: false as const, _permReason: 'forbidden' as const, profileId, user };
      } catch (err) {
        logger.warn({ err }, 'requirePermission check threw; denying');
        return {
          _permOk: false as const,
          _permReason: 'forbidden' as const,
          profileId,
          user,
        };
      }
    })
    .onBeforeHandle({ as: 'scoped' }, ({ _permOk, _permReason, set }) => {
      if (_permOk) return;
      if (_permReason === 'unauthenticated') {
        set.status = 401;
        return { error: 'Unauthorized', code: 'UNAUTHORIZED' };
      }
      if (_permReason === 'no_profile') {
        set.status = 403;
        return { error: 'Profile required', code: 'PROFILE_REQUIRED' };
      }
      set.status = 403;
      return { error: 'Forbidden', code: 'FORBIDDEN' };
    });
}
