import { Elysia, t } from 'elysia';
import { ClassPackService } from './service';
import { CreditTransactionService } from '../credit_transactions/service';
import { IssueClassPackBodySchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';
import { requireActiveSubscription, resolveOrgIdFromSchool } from '../../shared/subscription';

const packsService = new ClassPackService();
const ledgerService = new CreditTransactionService();

export const classPacksController = new Elysia({ tags: ['class_packs'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /schools/:id/class-packs?status=  — staff browse
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/class-packs',
        async ({ params, query }) =>
          packsService.findBySchool(params.schoolId, {
            status: query.status as
              | 'active'
              | 'expired'
              | 'cancelled'
              | 'exhausted'
              | undefined,
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            status: t.Optional(
              t.Union([
                t.Literal('active'),
                t.Literal('expired'),
                t.Literal('cancelled'),
                t.Literal('exhausted'),
              ]),
            ),
          }),
          detail: { summary: 'List class packs of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /schools/:schoolId/students/:studentProfileId/class-packs  — issue
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/students/:studentProfileId/class-packs',
        async ({ params, body, profileId, set }) => {
          try {
            return await packsService.issue(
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
          body: IssueClassPackBodySchema,
          detail: { summary: 'Issue a class pack to a student', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /me/class-packs?school=  — student self-view
  .get(
    '/me/class-packs',
    async ({ user, query, set }) => {
      try {
        const pid = await requireProfileId({ user });
        if (!query.school) {
          set.status = 400;
          return { error: 'school query param required', code: 'MISSING_SCHOOL' };
        }
        return await packsService.findByStudentAndSchool(pid, query.school);
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      query: t.Object({ school: t.String() }),
      detail: { summary: 'List my class packs at a school', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /class-packs/:id  — staff or owning student
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_pack.canView(pid, params!.id!),
      ))
      .get(
        '/class-packs/:id',
        async ({ params }) => packsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a class pack', security: [{ bearerAuth: [] }] },
        },
      )

      .get(
        '/class-packs/:id/transactions',
        async ({ params }) => ledgerService.findByPack(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'List the credit ledger entries for a class pack', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // TODO(subscription-gate): routes here anchor on a bare `:id` whose school
  // context is only knowable after DB lookup. Gating requires a new resolver
  // that walks class_pack:id → school → organization. The parent
  // `/schools/:schoolId/…` sub-apps ARE gated, which covers the common write
  // paths; bare-id writes are lower-volume and can be gated in a follow-up.
  // POST /class-packs/:id/cancel  — staff only
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_pack.canCancel(pid, params!.id!),
      ))
      .post(
        '/class-packs/:id/cancel',
        async ({ params, profileId, set }) => {
          try {
            return await packsService.cancel(params.id, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Cancel a class pack', security: [{ bearerAuth: [] }] },
        },
      ),
  );
