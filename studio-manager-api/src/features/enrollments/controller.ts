import { Elysia, t } from 'elysia';
import { EnrollmentService } from './service';
import { BookSessionBodySchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId, bareId } from '../../shared/identity';
import { ClassSessionService } from '../class_sessions/service';
import { requireActiveSubscription, resolveOrgIdFromClassSession } from '../../shared/subscription';

const enrollmentsService = new EnrollmentService();
const sessionsService = new ClassSessionService();

export const enrollmentsController = new Elysia({ tags: ['enrollments'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // POST /sessions/:id/book — book yourself (default) or a specified student.
  // Self-booking only requires verified email + profile.
  // Booking on behalf of someone else requires `school.canManageStudents`
  // on the session's school — checked inside the handler since the school is
  // derived from the session, not the URL.
  .use(
    new Elysia()
      .use(requireFirebaseAuth)
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromClassSession(params!.id!)))
      .post(
        '/sessions/:id/book',
        async ({ params, body, user, set }) => {
          try {
            const callerProfileId = await requireProfileId({ user });
            const studentProfileId = body.student_profile_id ?? callerProfileId;

            if (studentProfileId !== callerProfileId) {
              const session = await sessionsService.findById(params.id);
              const schoolId = bareId(session.school);
              const ok = await rebac.school.canManageStudents(callerProfileId, schoolId);
              if (!ok) {
                set.status = 403;
                return { error: 'Forbidden', code: 'FORBIDDEN' };
              }
            }

            return await enrollmentsService.book({
              sessionId: params.id,
              studentProfileId,
              pricingSource: body.pricing_source,
              membershipId: body.membership_id,
              classPackId: body.class_pack_id,
              dropInPlanId: body.drop_in_plan_id,
              bookedByProfileId: callerProfileId,
            });
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: BookSessionBodySchema,
          detail: {
            summary: 'Book a session. Self-book by default; staff can specify student_profile_id.',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // GET /me/enrollments?school=&status= — student self-view of own enrollments
  .get(
    '/me/enrollments',
    async ({ user, query, set }) => {
      try {
        const pid = await requireProfileId({ user });
        const statuses = query.status
          ? Array.isArray(query.status)
            ? query.status
            : [query.status]
          : undefined;
        return await enrollmentsService.findByStudent(pid, {
          schoolId: query.school,
          statuses: statuses as any,
        });
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      query: t.Object({
        school: t.Optional(t.String()),
        status: t.Optional(t.String()),
      }),
      detail: {
        summary: 'List my enrollments (optionally filter by school + status)',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // GET /sessions/:id/enrollments — staff view of a session's roster
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_session.canView(pid, params!.id!),
      ))
      .get(
        '/sessions/:id/enrollments',
        async ({ params, query }) => {
          const statuses = query.status
            ? Array.isArray(query.status)
              ? query.status
              : [query.status]
            : undefined;
          return await enrollmentsService.findBySession(params.id, statuses as any);
        },
        {
          params: t.Object({ id: t.String() }),
          query: t.Object({ status: t.Optional(t.String()) }),
          detail: { summary: 'List enrollments for a session', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /enrollments/:id — owning student or staff
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.enrollment.canView(pid, params!.id!),
      ))
      .get(
        '/enrollments/:id',
        async ({ params }) => enrollmentsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get an enrollment', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // TODO(subscription-gate): routes here anchor on a bare `:id` whose school
  // context is only knowable after DB lookup. Gating requires a new resolver
  // that walks enrollment:id → session → school → organization. The
  // `/sessions/:id/book` sub-app IS gated, which covers the primary write
  // path; bare-id cancel is lower-volume and can be gated in a follow-up.
  // POST /enrollments/:id/cancel — owning student or staff
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.enrollment.canCancel(pid, params!.id!),
      ))
      .post(
        '/enrollments/:id/cancel',
        async ({ params, profileId, set }) => {
          try {
            return await enrollmentsService.cancel(params.id, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: {
            summary: 'Cancel an enrollment. Refund happens if before the school cancellation deadline; promotes the oldest waitlisted enrollee on capacity opening.',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
