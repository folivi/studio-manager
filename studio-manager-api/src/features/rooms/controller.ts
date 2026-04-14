import { Elysia, t } from 'elysia';
import { RoomService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireActiveSubscription, resolveOrgIdFromLocation, resolveOrgIdFromRoom } from '../../shared/subscription';

const roomsService = new RoomService();

const CreateRoomBodySchema = t.Object({
  name: t.String({ minLength: 1 }),
  capacity: t.Number({ minimum: 1 }),
  active: t.Optional(t.Boolean()),
  notes: t.Optional(t.String()),
});

const UpdateRoomBodySchema = t.Object({
  name: t.Optional(t.String({ minLength: 1 })),
  capacity: t.Optional(t.Number({ minimum: 1 })),
  active: t.Optional(t.Boolean()),
  notes: t.Optional(t.String()),
});

export const roomsController = new Elysia({ tags: ['rooms'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /locations/:id/rooms — permission: location.view
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.location.canView(pid, params!.locationId!),
      ))
      .get(
        '/locations/:locationId/rooms',
        async ({ params }) => roomsService.findByLocation(params.locationId),
        {
          params: t.Object({ locationId: t.String() }),
          detail: { summary: 'List rooms of a location', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /locations/:id/rooms — permission: location.edit (via location → school.manage_facilities)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.location.canEdit(pid, params!.locationId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromLocation(params!.locationId!)))
      .post(
        '/locations/:locationId/rooms',
        async ({ params, body, set }) => {
          try {
            return await roomsService.createForLocation(body as any, params.locationId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ locationId: t.String() }),
          body: CreateRoomBodySchema,
          detail: { summary: 'Create a room under a location', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /rooms/:id — permission: room.view (room → location → school.view)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.room.canView(pid, params!.id!),
      ))
      .get(
        '/rooms/:id',
        async ({ params }) => roomsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a room', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // PATCH /rooms/:id — permission: room.edit (room → location → school.manage_facilities)
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.room.canEdit(pid, params!.id!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromRoom(params!.id!)))
      .patch(
        '/rooms/:id',
        async ({ params, body, set }) => {
          try {
            return await roomsService.update(params.id, body as any);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdateRoomBodySchema,
          detail: { summary: 'Update a room', security: [{ bearerAuth: [] }] },
        },
      ),
  );
