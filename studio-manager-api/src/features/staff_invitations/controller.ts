import { Elysia, t } from 'elysia';
import { StaffInvitationService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';
import { requireActiveSubscription, resolveOrgIdPassthrough } from '../../shared/subscription';

const staffInvitationsService = new StaffInvitationService();

const InviteBodySchema = t.Object({
  email: t.String({ format: 'email', minLength: 3 }),
  // Phase 3: 'student' is a valid invitation role so admins can onboard
  // students by emailing them a link (same token-and-accept flow as staff).
  role: t.Union([
    t.Literal('manager'),
    t.Literal('instructor'),
    t.Literal('receptionist'),
    t.Literal('student'),
  ]),
  school_id: t.Optional(t.String()),
});

const AcceptBodySchema = t.Object({
  token: t.String({ minLength: 1 }),
});

export const staffInvitationsController = new Elysia({ tags: ['staff_invitations'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // POST /invitations/accept — the invitation token IS the capability; no
  // permission gate beyond "authenticated + verified + has profile". The
  // accepting profile is the one authenticated on the request.
  .post(
    '/invitations/accept',
    async ({ body, user, set }) => {
      try {
        const profileId = await requireProfileId({ user });
        return await staffInvitationsService.accept(body.token, profileId);
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      body: AcceptBodySchema,
      detail: { summary: 'Accept a staff invitation with its raw token', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /orgs/:id/invitations — permission: organization.invite_staff
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canInviteStaff(pid, params!.organizationId!),
      ))
      .get(
        '/orgs/:organizationId/invitations',
        async ({ params }) => staffInvitationsService.listForOrganization(params.organizationId),
        {
          params: t.Object({ organizationId: t.String() }),
          detail: { summary: 'List invitations for an organization', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /orgs/:id/invitations — permission: organization.invite_staff
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canInviteStaff(pid, params!.organizationId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdPassthrough(params!.organizationId!)))
      .post(
        '/orgs/:organizationId/invitations',
        async ({ params, body, profileId, set }) => {
          try {
            return await staffInvitationsService.invite(
              {
                email: body.email,
                role: body.role,
                organizationId: params.organizationId,
                schoolId: body.school_id,
              },
              profileId,
            );
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ organizationId: t.String() }),
          body: InviteBodySchema,
          detail: { summary: 'Create a staff invitation for an organization (and optionally a school)', security: [{ bearerAuth: [] }] },
        },
      ),
  );
