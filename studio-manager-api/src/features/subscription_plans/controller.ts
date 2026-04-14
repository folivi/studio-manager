import { Elysia, t } from 'elysia';
import { SubscriptionPlanService } from './service';
import { CreateSubscriptionPlanSchema, UpdateSubscriptionPlanSchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';

/**
 * Subscription-plans controller.
 *
 * Two route surfaces:
 *   - `GET /subscription-plans` — public read of `active=true` plans, sorted
 *     for the frontend's pricing page. Any verified profile can hit this.
 *   - `/platform/subscription-plans[/:id]` — full CRUD for users whose
 *     `users.is_platform_admin = true`. There is intentionally NO admin
 *     listing endpoint exposing inactive plans separately — `GET /…?include=all`
 *     can be added if needed; for now `GET /platform/…` returns everything.
 *
 * Stripe Price IDs are validated against Stripe at write-time (when
 * `STRIPE_SECRET_KEY` is set) so a typo doesn't surface as a checkout
 * failure later.
 */
const planService = new SubscriptionPlanService();

export const subscriptionPlansController = new Elysia({ tags: ['subscription-plans'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // ── Public catalog read ───────────────────────────────────────────────
  .get(
    '/subscription-plans',
    () => planService.findActive(),
    { detail: { summary: 'List active subscription plans (public catalog)', security: [{ bearerAuth: [] }] } },
  )

  // ── Platform-admin: list everything (incl. inactive) ──────────────────
  .use(
    new Elysia()
      .use(requirePermission((pid) => rebac.platform.canManageCatalog(pid)))
      .get(
        '/platform/subscription-plans',
        () => planService.findAll(),
        { detail: { summary: '[admin] List all subscription plans', security: [{ bearerAuth: [] }] } },
      )
      .get(
        '/platform/subscription-plans/:id',
        ({ params }) => planService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: '[admin] Get subscription plan by id', security: [{ bearerAuth: [] }] },
        },
      )
      .post(
        '/platform/subscription-plans',
        async ({ body, profileId, set }) => {
          try {
            return await planService.create(body as any, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          body: CreateSubscriptionPlanSchema,
          detail: { summary: '[admin] Create a subscription plan', security: [{ bearerAuth: [] }] },
        },
      )
      .patch(
        '/platform/subscription-plans/:id',
        async ({ params, body, profileId, set }) => {
          try {
            return await planService.update(params.id, body as any, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdateSubscriptionPlanSchema,
          detail: { summary: '[admin] Update a subscription plan', security: [{ bearerAuth: [] }] },
        },
      )
      .delete(
        '/platform/subscription-plans/:id',
        async ({ params, profileId, set }) => {
          try {
            return await planService.delete(params.id, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: '[admin] Delete a subscription plan', security: [{ bearerAuth: [] }] },
        },
      ),
  );
