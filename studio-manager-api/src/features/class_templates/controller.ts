import { Elysia, t } from 'elysia';
import { ClassTemplateService } from './service';
import {
  CreateClassTemplateBodySchema,
  UpdateClassTemplateBodySchema,
} from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireActiveSubscription, resolveOrgIdFromSchool, resolveOrgIdFromClassTemplate } from '../../shared/subscription';

const templatesService = new ClassTemplateService();

export const classTemplatesController = new Elysia({ tags: ['class_templates'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // ── School-scoped: list + create ──────────────────────────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/class-templates',
        async ({ params, profileId }) => {
          // Staff (manage_facilities) see internal templates too; everyone else
          // only sees public ones.
          const canManage = await rebac.school.canManageFacilities(profileId, params.schoolId);
          return templatesService.findBySchool(params.schoolId, {
            onlyPublic: !canManage,
          });
        },
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'List class templates of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFacilities(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/class-templates',
        async ({ params, body, set }) => {
          try {
            return await templatesService.createFromInput({
              ...body,
              school_id: params.schoolId,
            });
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          body: CreateClassTemplateBodySchema,
          detail: {
            summary: 'Create a class template. Materializes sessions for the 90-day horizon and wires `teaches` relations. Returns the template + count of sessions created.',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // ── Template-scoped: read + update + delete ───────────────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_template.canView(pid, params!.id!),
      ))
      .get(
        '/class-templates/:id',
        async ({ params }) => templatesService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a class template', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.class_template.canEdit(pid, params!.id!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromClassTemplate(params!.id!)))
      .patch(
        '/class-templates/:id',
        async ({ params, body, set }) => {
          try {
            const { apply_scope, ...patch } = body;
            return await templatesService.updateFromInput(
              params.id,
              patch,
              apply_scope ?? 'future',
            );
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdateClassTemplateBodySchema,
          detail: {
            summary: 'Update a class template. By default rematerializes future sessions.',
            security: [{ bearerAuth: [] }],
          },
        },
      )

      .delete(
        '/class-templates/:id',
        async ({ params, set }) => {
          try {
            return await templatesService.delete(params.id);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: {
            summary: 'Delete a class template (does not delete already-materialized sessions).',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
