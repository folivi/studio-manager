import { Elysia, t } from 'elysia';
import { LocationService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireActiveSubscription, resolveOrgIdFromSchool, resolveOrgIdFromLocation } from '../../shared/subscription';

const locationsService = new LocationService();

const CreateLocationBodySchema = t.Object({
  name: t.String({ minLength: 1 }),
  address: t.Optional(t.String()),
  city: t.Optional(t.String()),
  country: t.Optional(t.String()),
});

const UpdateLocationBodySchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  address: t.Optional(t.String()),
  city: t.Optional(t.String()),
  country: t.Optional(t.String()),
});

export const locationsController = new Elysia({ tags: ['locations'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /schools/:id/locations — permission: school.view (any school member or parent org)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/locations',
        async ({ params }) => locationsService.findBySchool(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'List locations of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /schools/:id/locations — permission: school.manage_facilities
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFacilities(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/locations',
        async ({ params, body, set }) => {
          try {
            return await locationsService.createForSchool(body as any, params.schoolId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          body: CreateLocationBodySchema,
          detail: { summary: 'Create a location under a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /locations/:id — permission: location.view
  // (ReBAC traverses location → school and checks school.canView)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.location.canView(pid, params!.id!),
      ))
      .get(
        '/locations/:id',
        async ({ params }) => locationsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a location', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // PATCH /locations/:id — permission: location.edit (traverses to school.manage_facilities)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.location.canEdit(pid, params!.id!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromLocation(params!.id!)))
      .patch(
        '/locations/:id',
        async ({ params, body, set }) => {
          try {
            return await locationsService.update(params.id, body as any);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdateLocationBodySchema,
          detail: { summary: 'Update a location', security: [{ bearerAuth: [] }] },
        },
      ),
  );
