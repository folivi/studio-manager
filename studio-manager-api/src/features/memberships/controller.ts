import { Elysia, t } from 'elysia';
import { MembershipService } from './service';
import { IssueMembershipBodySchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';
import { requireActiveSubscription, resolveOrgIdFromSchool } from '../../shared/subscription';

const membershipsService = new MembershipService();

export const membershipsController = new Elysia({ tags: ['memberships'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /schools/:id/memberships?status=  — staff browse
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/memberships',
        async ({ params, query }) =>
          membershipsService.findBySchool(params.schoolId, {
            status: query.status as 'active' | 'expired' | 'cancelled' | undefined,
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            status: t.Optional(
              t.Union([t.Literal('active'), t.Literal('expired'), t.Literal('cancelled')]),
            ),
          }),
          detail: { summary: 'List memberships of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /schools/:schoolId/students/:studentProfileId/memberships  — issue
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/students/:studentProfileId/memberships',
        async ({ params, body, profileId, set }) => {
          try {
            return await membershipsService.issue(
              params.studentProfileId,
              params.schoolId,
              body.plan_id,
              profileId,
              body.starts_at,
            );
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String(), studentProfileId: t.String() }),
          body: IssueMembershipBodySchema,
          detail: { summary: 'Issue a membership to a student', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /me/memberships?school=  — student self-view
  .get(
    '/me/memberships',
    async ({ user, query, set }) => {
      try {
        const pid = await requireProfileId({ user });
        if (!query.school) {
          set.status = 400;
          return { error: 'school query param required', code: 'MISSING_SCHOOL' };
        }
        return await membershipsService.findByStudentAndSchool(pid, query.school);
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      query: t.Object({ school: t.String() }),
      detail: { summary: 'List my memberships at a school', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /memberships/:id  — staff or owning student
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.membership.canView(pid, params!.id!),
      ))
      .get(
        '/memberships/:id',
        async ({ params }) => membershipsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a membership', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // TODO(subscription-gate): routes here anchor on a bare `:id` whose school
  // context is only knowable after DB lookup. Gating requires a new resolver
  // that walks membership:id → school → organization. The parent
  // `/schools/:schoolId/…` sub-apps ARE gated, which covers the common write
  // paths; bare-id writes are lower-volume and can be gated in a follow-up.
  // POST /memberships/:id/cancel  — staff only
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.membership.canCancel(pid, params!.id!),
      ))
      .post(
        '/memberships/:id/cancel',
        async ({ params, profileId, set }) => {
          try {
            return await membershipsService.cancel(params.id, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Cancel a membership', security: [{ bearerAuth: [] }] },
        },
      ),
  );
