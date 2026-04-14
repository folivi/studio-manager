import { Elysia, t } from 'elysia';
import { SchoolService } from './service';
import { UpdateSchoolSchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireActiveSubscription, resolveOrgIdPassthrough, resolveOrgIdFromSchool } from '../../shared/subscription';

const schoolsService = new SchoolService();

/** Body for POST /orgs/:organizationId/schools — `organization` is derived from the URL. */
const CreateSchoolBodySchema = t.Object({
  name: t.String({ minLength: 1 }),
  timezone: t.Optional(t.String()),
  currency: t.Optional(t.String()),
  cancellation_hours: t.Optional(t.Number()),
  enrollment_open: t.Optional(t.Boolean()),
  waitlist_enabled: t.Optional(t.Boolean()),
  booking_deadline_minutes: t.Optional(t.Number()),
  branding_logo_url: t.Optional(t.String()),
  contact_email: t.Optional(t.String()),
});

export const schoolsController = new Elysia({ tags: ['schools'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /orgs/:id/schools — permission: organization.view (any member sees the schools list)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canView(pid, params!.organizationId!),
      ))
      .get(
        '/orgs/:organizationId/schools',
        async ({ params }) => schoolsService.findByOrganization(params.organizationId),
        {
          params: t.Object({ organizationId: t.String() }),
          detail: { summary: 'List schools of an organization', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /orgs/:id/schools — permission: organization.create_school + active subscription
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canCreateSchool(pid, params!.organizationId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdPassthrough(params!.organizationId!)))
      .post(
        '/orgs/:organizationId/schools',
        async ({ params, body, profileId, set }) => {
          try {
            return await schoolsService.createWithOwner(
              { ...(body as any), organization: params.organizationId },
              profileId,
            );
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ organizationId: t.String() }),
          body: CreateSchoolBodySchema,
          detail: { summary: 'Create a school under the organization (creator becomes owner)', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /schools/:id — permission: school.view (any school member OR parent org owner/manager)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId',
        async ({ params }) => schoolsService.findById(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'Get a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // PATCH /schools/:id — permission: school.edit + active subscription
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canEdit(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .patch(
        '/schools/:schoolId',
        async ({ params, body, profileId, set }) => {
          try {
            return await schoolsService.update(params.schoolId, body as any, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          body: UpdateSchoolSchema,
          detail: { summary: 'Update school settings', security: [{ bearerAuth: [] }] },
        },
      ),
  );
