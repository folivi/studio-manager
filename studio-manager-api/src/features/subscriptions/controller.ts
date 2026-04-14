import { Elysia, t } from 'elysia';
import { SubscriptionService } from './service';
import { StartCheckoutSchema, AttachAddonSchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';

/**
 * Subscriptions controller (org-owner-facing).
 *
 * Every route resolves the org from `:orgId` and guards on
 * `rebac.organization.canManageBilling` (strict equality against
 * `organizations.created_by`). Co-owners do NOT pass — they need
 * `POST /orgs/:id/transfer-ownership` first.
 *
 * NONE of these routes are gated by `requireActiveSubscription` — that
 * would prevent renewal. The Stripe webhook (`POST /webhooks/stripe`) is
 * a separate file mounted outside the Firebase auth chain.
 *
 * The single read endpoint is dual-shape:
 *   - org owner gets the full payload (subscription + plan + add-ons +
 *     effective entitlements);
 *   - any other org member gets a redacted view (`status`, `plan_slug`,
 *     `ends_at`).
 *   - non-members get 403 via the inner `canView` gate.
 */
const subscriptionService = new SubscriptionService();

export const subscriptionsController = new Elysia({ tags: ['subscriptions'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // ── GET — owner full payload, member redacted, non-member 403 ─────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canView(pid, params!.orgId!),
      ))
      .get(
        '/orgs/:orgId/subscription',
        async ({ params, profileId, set }) => {
          try {
            // Owner sees full; member sees redacted.
            const isOwner = await rebac.organization.canManageBilling(profileId, params.orgId);
            if (isOwner) {
              return await subscriptionService.readForOwner(params.orgId);
            }
            return (await subscriptionService.readForMember(params.orgId)) ?? null;
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String() }),
          detail: { summary: 'Read the org subscription (owner gets full payload, members see redacted view)', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // ── Owner-only routes ────────────────────────────────────────────────
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.organization.canManageBilling(pid, params!.orgId!),
      ))

      // POST /orgs/:orgId/subscription/checkout — start Stripe Checkout
      .post(
        '/orgs/:orgId/subscription/checkout',
        async ({ params, body, profileId, set }) => {
          try {
            return await subscriptionService.startCheckout(params.orgId, profileId, body as any);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String() }),
          body: StartCheckoutSchema,
          detail: { summary: 'Start a Stripe Checkout session', security: [{ bearerAuth: [] }] },
        },
      )

      // POST /orgs/:orgId/subscription/cancel
      .post(
        '/orgs/:orgId/subscription/cancel',
        async ({ params, profileId, set }) => {
          try {
            return await subscriptionService.cancel(params.orgId, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String() }),
          detail: { summary: 'Cancel at period end', security: [{ bearerAuth: [] }] },
        },
      )

      // POST /orgs/:orgId/subscription/resume
      .post(
        '/orgs/:orgId/subscription/resume',
        async ({ params, profileId, set }) => {
          try {
            return await subscriptionService.resume(params.orgId, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String() }),
          detail: { summary: 'Reverse a pending cancellation', security: [{ bearerAuth: [] }] },
        },
      )

      // POST /orgs/:orgId/subscription/addons/:addonSlug
      .post(
        '/orgs/:orgId/subscription/addons/:addonSlug',
        async ({ params, body, profileId, set }) => {
          try {
            return await subscriptionService.attachAddon(
              params.orgId,
              profileId,
              params.addonSlug,
              (body as { quantity: number }).quantity,
            );
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String(), addonSlug: t.String() }),
          body: AttachAddonSchema,
          detail: { summary: 'Attach an add-on to the subscription', security: [{ bearerAuth: [] }] },
        },
      )

      // DELETE /orgs/:orgId/subscription/addons/:addonSlug
      .delete(
        '/orgs/:orgId/subscription/addons/:addonSlug',
        async ({ params, profileId, set }) => {
          try {
            return await subscriptionService.detachAddon(params.orgId, profileId, params.addonSlug);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String(), addonSlug: t.String() }),
          detail: { summary: 'Detach an add-on from the subscription', security: [{ bearerAuth: [] }] },
        },
      )

      // POST /orgs/:orgId/subscription/portal — Stripe Customer Portal
      .post(
        '/orgs/:orgId/subscription/portal',
        async ({ params, set }) => {
          try {
            return await subscriptionService.createPortalSession(params.orgId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ orgId: t.String() }),
          detail: { summary: 'Open a Stripe Customer Portal session', security: [{ bearerAuth: [] }] },
        },
      ),
  );
