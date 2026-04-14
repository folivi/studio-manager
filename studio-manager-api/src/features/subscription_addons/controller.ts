import { Elysia, t } from 'elysia';
import { SubscriptionAddonService } from './service';
import { CreateSubscriptionAddonSchema, UpdateSubscriptionAddonSchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';

/**
 * Subscription-addons controller — mirror of the plans catalog.
 * Public read on `/subscription-addons`, platform-admin CRUD under
 * `/platform/subscription-addons`. Same Stripe Price ID validation
 * pattern as plans.
 */
const addonService = new SubscriptionAddonService();

export const subscriptionAddonsController = new Elysia({ tags: ['subscription-addons'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  .get(
    '/subscription-addons',
    () => addonService.findActive(),
    { detail: { summary: 'List active subscription add-ons (public catalog)', security: [{ bearerAuth: [] }] } },
  )

  .use(
    new Elysia()
      .use(requirePermission((pid) => rebac.platform.canManageCatalog(pid)))
      .get(
        '/platform/subscription-addons',
        () => addonService.findAll(),
        { detail: { summary: '[admin] List all subscription add-ons', security: [{ bearerAuth: [] }] } },
      )
      .get(
        '/platform/subscription-addons/:id',
        ({ params }) => addonService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: '[admin] Get subscription add-on by id', security: [{ bearerAuth: [] }] },
        },
      )
      .post(
        '/platform/subscription-addons',
        async ({ body, profileId, set }) => {
          try {
            return await addonService.create(body as any, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          body: CreateSubscriptionAddonSchema,
          detail: { summary: '[admin] Create a subscription add-on', security: [{ bearerAuth: [] }] },
        },
      )
      .patch(
        '/platform/subscription-addons/:id',
        async ({ params, body, profileId, set }) => {
          try {
            return await addonService.update(params.id, body as any, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdateSubscriptionAddonSchema,
          detail: { summary: '[admin] Update a subscription add-on', security: [{ bearerAuth: [] }] },
        },
      )
      .delete(
        '/platform/subscription-addons/:id',
        async ({ params, profileId, set }) => {
          try {
            return await addonService.delete(params.id, profileId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: '[admin] Delete a subscription add-on', security: [{ bearerAuth: [] }] },
        },
      ),
  );
