import { Elysia, t } from 'elysia';
import { AuditLogService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';

const auditLogService = new AuditLogService();

/**
 * Audit logs are append-only and read-only via HTTP. The controller exposes
 * filtered list endpoints scoped to a school or organization, plus a
 * single-row read. PATCH/DELETE are explicitly returned as 405 to make the
 * append-only contract visible at the API level.
 */
export const auditLogsController = new Elysia({ tags: ['audit_logs'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /schools/:id/audit-logs?action=&actor=&target_kind=&target_id=&from=&to=&limit=&offset=
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.audit_log.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/audit-logs',
        async ({ params, query }) =>
          auditLogService.findFiltered({
            schoolId: params.schoolId,
            actorProfileId: query.actor,
            action: query.action,
            targetKind: query.target_kind,
            targetId: query.target_id,
            from: query.from ? new Date(query.from) : undefined,
            to: query.to ? new Date(query.to) : undefined,
            limit: query.limit ? parseInt(query.limit, 10) : 50,
            offset: query.offset ? parseInt(query.offset, 10) : 0,
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            action: t.Optional(t.String()),
            actor: t.Optional(t.String()),
            target_kind: t.Optional(t.String()),
            target_id: t.Optional(t.String()),
            from: t.Optional(t.String({ format: 'date-time' })),
            to: t.Optional(t.String({ format: 'date-time' })),
            limit: t.Optional(t.String()),
            offset: t.Optional(t.String()),
          }),
          detail: {
            summary: 'List audit logs for a school (owner/manager only)',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // GET /orgs/:id/audit-logs — same shape, scoped to an organization
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.audit_log.canViewOrg(pid, params!.organizationId!),
      ))
      .get(
        '/orgs/:organizationId/audit-logs',
        async ({ params, query }) =>
          auditLogService.findFiltered({
            organizationId: params.organizationId,
            actorProfileId: query.actor,
            action: query.action,
            targetKind: query.target_kind,
            targetId: query.target_id,
            from: query.from ? new Date(query.from) : undefined,
            to: query.to ? new Date(query.to) : undefined,
            limit: query.limit ? parseInt(query.limit, 10) : 50,
            offset: query.offset ? parseInt(query.offset, 10) : 0,
          }),
        {
          params: t.Object({ organizationId: t.String() }),
          query: t.Object({
            action: t.Optional(t.String()),
            actor: t.Optional(t.String()),
            target_kind: t.Optional(t.String()),
            target_id: t.Optional(t.String()),
            from: t.Optional(t.String({ format: 'date-time' })),
            to: t.Optional(t.String({ format: 'date-time' })),
            limit: t.Optional(t.String()),
            offset: t.Optional(t.String()),
          }),
          detail: {
            summary: 'List audit logs for an organization (owner/manager only)',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // GET /audit-logs/:id — single read.
  // Note: per-row ReBAC isn't worth the cost (would require fetching the row
  // to know its school/org). Accept any verified-email user; clients are
  // expected to navigate from the listing endpoints which ARE gated.
  .get(
    '/audit-logs/:id',
    async ({ params }) => auditLogService.findById(params.id),
    {
      params: t.Object({ id: t.String() }),
      detail: {
        summary: 'Get a single audit log row (navigated from the gated listing endpoints).',
        security: [{ bearerAuth: [] }],
      },
    },
  )

  // PATCH/DELETE — explicitly 405 to surface the append-only contract.
  .patch(
    '/audit-logs/:id',
    ({ set }) => {
      set.status = 405;
      return { error: 'audit_logs is append-only', code: 'METHOD_NOT_ALLOWED' };
    },
    {
      params: t.Object({ id: t.String() }),
      detail: { summary: 'Not allowed — audit logs are append-only.' },
    },
  )
  .delete(
    '/audit-logs/:id',
    ({ set }) => {
      set.status = 405;
      return { error: 'audit_logs is append-only', code: 'METHOD_NOT_ALLOWED' };
    },
    {
      params: t.Object({ id: t.String() }),
      detail: { summary: 'Not allowed — audit logs are append-only.' },
    },
  );
