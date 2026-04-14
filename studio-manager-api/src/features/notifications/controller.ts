import { Elysia, t } from 'elysia';
import { NotificationService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';

const notificationsService = new NotificationService();

const StatusFilterSchema = t.Optional(
  t.Union([
    t.Literal('pending'),
    t.Literal('sent'),
    t.Literal('failed'),
    t.Literal('skipped'),
  ]),
);

export const notificationsController = new Elysia({ tags: ['notifications'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /me/notifications?status=&limit= — student self-view
  .get(
    '/me/notifications',
    async ({ user, query, set }) => {
      try {
        const pid = await requireProfileId({ user });
        const limit = query.limit ? parseInt(query.limit, 10) : 50;
        return await notificationsService.findByProfile(pid, {
          status: query.status,
          limit: Number.isFinite(limit) ? limit : 50,
        });
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      query: t.Object({
        status: StatusFilterSchema,
        limit: t.Optional(t.String()),
      }),
      detail: { summary: 'List my notifications', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /schools/:id/notifications?status=&limit= — staff audit view
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStudents(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/notifications',
        async ({ params, query }) => {
          const limit = query.limit ? parseInt(query.limit, 10) : 100;
          return notificationsService.findBySchool(params.schoolId, {
            status: query.status,
            limit: Number.isFinite(limit) ? limit : 100,
          });
        },
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            status: StatusFilterSchema,
            limit: t.Optional(t.String()),
          }),
          detail: {
            summary: 'List notifications sent for a school (audit/debug view)',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // GET /notifications/:id — owning profile or staff
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.notification.canView(pid, params!.id!),
      ))
      .get(
        '/notifications/:id',
        async ({ params }) => notificationsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a notification', security: [{ bearerAuth: [] }] },
        },
      ),
  );
