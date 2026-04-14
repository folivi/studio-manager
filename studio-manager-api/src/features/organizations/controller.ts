import { Elysia, t } from 'elysia';
import { OrganizationService } from './service';
import { CreateOrganizationSchema, UpdateOrganizationSchema, TransferOwnershipSchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';

const organizationsService = new OrganizationService();

/**
 * Permission pattern for per-route gates: wrap each protected route in a
 * small sub-app that installs `requirePermission(check)` just for that
 * route. Each action has its own ReBAC check anchored on the target
 * resource, so no single group-level role guard can fit them all.
 */
export const organizationsController = new Elysia({ tags: ['organizations'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /me/organizations — list orgs the requesting profile belongs to.
  // Filtered to the caller's own memberships, no per-object check needed.
  .get(
    '/me/organizations',
    async ({ user, set }) => {
      try {
        const profileId = await requireProfileId({ user });
        return organizationsService.findMineFor(profileId);
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    { detail: { summary: 'List organizations the current profile belongs to', security: [{ bearerAuth: [] }] } },
  )

  // POST /orgs — create an organization; creator becomes owner. Self-serve.
  .post(
    '/orgs',
    async ({ user, body, set }) => {
      try {
        const profileId = await requireProfileId({ user });
        return await organizationsService.createWithOwner(body as any, profileId);
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      body: CreateOrganizationSchema,
      detail: { summary: 'Create an organization (creator becomes owner)', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /orgs/:id — permission: organization.view
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canView(pid, params!.organizationId!),
      ))
      .get(
        '/orgs/:organizationId',
        async ({ params }) => organizationsService.findById(params.organizationId),
        {
          params: t.Object({ organizationId: t.String() }),
          detail: { summary: 'Get an organization', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // PATCH /orgs/:id — permission: organization.edit
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canEdit(pid, params!.organizationId!),
      ))
      .patch(
        '/orgs/:organizationId',
        async ({ params, body, profileId, set }) => {
          try {
            return await organizationsService.update(params.organizationId, body as any, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ organizationId: t.String() }),
          body: UpdateOrganizationSchema,
          detail: { summary: 'Update an organization', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /orgs/:id/members — permission: organization.list_members
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canListMembers(pid, params!.organizationId!),
      ))
      .get(
        '/orgs/:organizationId/members',
        async ({ params }) => organizationsService.listMembers(params.organizationId),
        {
          params: t.Object({ organizationId: t.String() }),
          detail: { summary: 'List organization members', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /orgs/:id/transfer-ownership — only the current `created_by`
  // profile may call this. Target must already be an owner-role member.
  // This is the SOLE path that mutates `organizations.created_by`.
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canTransferOwnership(pid, params!.organizationId!),
      ))
      .post(
        '/orgs/:organizationId/transfer-ownership',
        async ({ params, body, profileId, set }) => {
          try {
            return await organizationsService.transferOwnership(
              params.organizationId,
              (body as { to_profile_id: string }).to_profile_id,
              profileId,
            );
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ organizationId: t.String() }),
          body: TransferOwnershipSchema,
          detail: {
            summary: 'Transfer org ownership to another owner-role member',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
