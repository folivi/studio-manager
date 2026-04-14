import { Elysia, t } from 'elysia';
import { ClassSessionService } from './service';
import {
  CreateOneOffSessionSchema,
  DuplicateSessionSchema,
  UpdateClassSessionBodySchema,
} from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireActiveSubscription, resolveOrgIdFromSchool, resolveOrgIdFromClassSession } from '../../shared/subscription';

const sessionsService = new ClassSessionService();

export const classSessionsController = new Elysia({ tags: ['class_sessions'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // ── Calendar: GET /schools/:id/calendar?from=&to=&... ─────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/calendar',
        async ({ params, query, set }) => {
          try {
            return await sessionsService.calendar({
              schoolId: params.schoolId,
              from: new Date(query.from),
              to: new Date(query.to),
              locationId: query.location,
              roomId: query.room,
              style: query.style,
              level: query.level,
              instructorProfileId: query.instructor,
            });
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            from: t.String({ format: 'date-time' }),
            to: t.String({ format: 'date-time' }),
            location: t.Optional(t.String()),
            room: t.Optional(t.String()),
            style: t.Optional(t.String()),
            level: t.Optional(t.String()),
            instructor: t.Optional(t.String()),
          }),
          detail: {
            summary: 'School calendar — sessions overlapping [from, to). ≤ 31-day range.',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // ── Manual one-off session creation under a school ────────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFacilities(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/sessions',
        async ({ params, body, set }) => {
          try {
            return await sessionsService.createOneOff(params.schoolId, body);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          body: CreateOneOffSessionSchema,
          detail: { summary: 'Create a one-off session (no template).', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Session-scoped: read ──────────────────────────────────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_session.canView(pid, params!.id!),
      ))
      .get(
        '/sessions/:id',
        async ({ params }) => sessionsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a session', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Session-scoped: patch / duplicate / cancel ─────────────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_session.canEdit(pid, params!.id!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromClassSession(params!.id!)))
      .patch(
        '/sessions/:id',
        async ({ params, body, set }) => {
          try {
            return await sessionsService.updateSingle(params.id, body);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdateClassSessionBodySchema,
          detail: { summary: 'Edit a single session (rechecks conflicts).', security: [{ bearerAuth: [] }] },
        },
      )

      .post(
        '/sessions/:id/duplicate',
        async ({ params, body, set }) => {
          try {
            return await sessionsService.duplicate(params.id, body.starts_at);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: DuplicateSessionSchema,
          detail: { summary: 'Duplicate a session at a new starts_at.', security: [{ bearerAuth: [] }] },
        },
      )

      .post(
        '/sessions/:id/cancel',
        async ({ params, set }) => {
          try {
            return await sessionsService.cancel(params.id);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: {
            summary: 'Cancel a session (emits class_sessions.cancelled for the notifications consumer).',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
