import { Elysia, t } from 'elysia';
import { MemberOfSchoolService } from './service';
import {
  AdminInstructorDetailsSchema,
  AdminStudentDetailsSchema,
  SelfInstructorDetailsSchema,
  SetMemberRoleSchema,
} from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';
import { requireActiveSubscription, resolveOrgIdFromSchool } from '../../shared/subscription';

/**
 * School-members controller.
 *
 * Phase 3 folded instructor-profiles and student-profiles into this edge.
 * The routes below are the "staff / instructor / student management" API
 * — operating on the same `member_of_school` relation, filtered by role /
 * is_instructor. Instructors and students do NOT have separate profile
 * entities; they are regular profiles with a specific edge row at a school.
 */

const service = new MemberOfSchoolService();

export const memberOfSchoolController = new Elysia({ tags: ['school-members'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // ── Listings (owner/manager/receptionist depending on action) ──────────────

  // GET /schools/:id/members — all members (staff + students). Any school
  // member or parent-org owner/manager can read (school.canView).
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/members',
        async ({ params }) => service.listMembers(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'List all school members (staff + students) with joined profile fields', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /schools/:id/staff — non-student members (owner/manager/receptionist/instructor).
  // Manage-staff permission gates this.
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStaff(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/staff',
        async ({ params }) =>
          service.listMembers(params.schoolId, {
            roles: ['owner', 'manager', 'receptionist', 'instructor'],
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'List staff of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /schools/:id/instructors — is_instructor=true members. Any school
  // member can see who teaches (school.canView).
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/instructors',
        async ({ params }) => service.listMembers(params.schoolId, { onlyInstructors: true }),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'List instructors of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /schools/:id/students?q=&active= — student search.
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStudents(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/students',
        async ({ params, query }) =>
          service.searchStudents(
            params.schoolId,
            typeof query.q === 'string' ? query.q : undefined,
            query.active === 'true' ? true : query.active === 'false' ? false : undefined,
          ),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            q: t.Optional(t.String()),
            active: t.Optional(t.Union([t.Literal('true'), t.Literal('false')])),
          }),
          detail: { summary: 'Search students of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Self-serve: student self-register at an open-enrollment school ─────────

  .use(
    new Elysia()
      .use(requireFirebaseAuth)
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/self-register',
        async ({ params, user, set }) => {
          try {
            const profileId = await requireProfileId({ user });
            return await service.selfRegisterStudent(profileId, params.schoolId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          detail: {
            summary: 'Self-register as a student at a school (requires schools.enrollment_open=true)',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // ── Self-serve: set own instructor details ────────────────────────────────

  .use(
    new Elysia()
      .use(requireFirebaseAuth)
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .put(
        '/schools/:schoolId/me/instructor-details',
        async ({ params, body, user, set }) => {
          try {
            const profileId = await requireProfileId({ user });
            return await service.setOwnInstructorDetails(profileId, params.schoolId, body);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          body: SelfInstructorDetailsSchema,
          detail: {
            summary: 'Update own instructor details (biography, styles, levels, social links) at a school',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // ── Admin: set role / is_instructor ────────────────────────────────────────

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStaff(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .patch(
        '/schools/:schoolId/members/:memberId/role',
        async ({ params, body, profileId, set }) => {
          try {
            return await service.update(params.memberId, body, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String(), memberId: t.String() }),
          body: SetMemberRoleSchema,
          detail: { summary: 'Change a member’s role or is_instructor flag at a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Admin: update instructor details on someone else's membership ──────────

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStaff(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .patch(
        '/schools/:schoolId/members/:memberId/instructor-details',
        async ({ params, body, profileId, set }) => {
          try {
            return await service.update(params.memberId, body, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String(), memberId: t.String() }),
          body: AdminInstructorDetailsSchema,
          detail: { summary: 'Admin: update instructor details on a member', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Admin: update student details (active, tags, dance_role, notes) ───────

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStudents(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .patch(
        '/schools/:schoolId/members/:memberId/student-details',
        async ({ params, body, profileId, set }) => {
          try {
            return await service.update(params.memberId, body, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String(), memberId: t.String() }),
          body: AdminStudentDetailsSchema,
          detail: { summary: 'Admin: update student details on a member', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Admin: remove a member ─────────────────────────────────────────────────

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStaff(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .delete(
        '/schools/:schoolId/members/:memberId',
        async ({ params, profileId, set }) => {
          try {
            return await service.delete(params.memberId, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String(), memberId: t.String() }),
          detail: { summary: 'Remove a member from a school (rejects last-owner removal)', security: [{ bearerAuth: [] }] },
        },
      ),
  );
