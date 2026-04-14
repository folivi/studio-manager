import { Elysia, t } from 'elysia';
import { AttendanceService } from './service';
import { MarkAttendanceBodySchema, MarkAttendanceBulkBodySchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';
import { requireActiveSubscription, resolveOrgIdFromClassSession } from '../../shared/subscription';

const attendanceService = new AttendanceService();

export const attendancesController = new Elysia({ tags: ['attendances'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /me/attendance?school=&limit= — student self-view (no per-object
  // permission needed; the service scopes to the requesting profile).
  .get(
    '/me/attendance',
    async ({ user, query, set }) => {
      try {
        const pid = await requireProfileId({ user });
        const limit = query.limit ? parseInt(query.limit, 10) : 50;
        return await attendanceService.findByStudent(pid, {
          schoolId: query.school,
          limit: Number.isFinite(limit) ? limit : 50,
        });
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      query: t.Object({
        school: t.Optional(t.String()),
        limit: t.Optional(t.String()),
      }),
      detail: { summary: 'List my attendance history', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /sessions/:id/roster — staff/instructor view of session roster
  // joined with attendance status (null if not yet marked).
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_session.canMarkAttendance(pid, params!.id!),
      ))
      .get(
        '/sessions/:id/roster',
        async ({ params }) => attendanceService.getRoster(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: {
            summary: 'Session roster: enrollments + per-student attendance status (null if not yet marked).',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // POST /sessions/:id/attendance — single mark
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_session.canMarkAttendance(pid, params!.id!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromClassSession(params!.id!)))
      .post(
        '/sessions/:id/attendance',
        async ({ params, body, profileId, set }) => {
          try {
            return await attendanceService.mark({
              sessionId: params.id,
              studentProfileId: body.student_profile_id,
              status: body.status,
              markedByProfileId: profileId,
            });
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: MarkAttendanceBodySchema,
          detail: {
            summary: 'Mark attendance for one student. Idempotent on (session, student); transitions enrollment status.',
            security: [{ bearerAuth: [] }],
          },
        },
      )

      // POST /sessions/:id/attendance/bulk — tablet-friendly bulk mark
      .post(
        '/sessions/:id/attendance/bulk',
        async ({ params, body, profileId, set }) => {
          try {
            return await attendanceService.markBulk({
              sessionId: params.id,
              items: body.items.map((it) => ({
                studentProfileId: it.student_profile_id,
                status: it.status,
              })),
              markedByProfileId: profileId,
            });
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: MarkAttendanceBulkBodySchema,
          detail: {
            summary: 'Bulk-mark attendance for many students. Pre-validates all items; on partial failure aborts before writing further rows.',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
