import { Elysia, t } from 'elysia';
import { PricingPlanService } from './service';
import {
  CreatePricingPlanBodySchema,
  UpdatePricingPlanBodySchema,
} from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireActiveSubscription, resolveOrgIdFromSchool } from '../../shared/subscription';

const plansService = new PricingPlanService();

export const pricingPlansController = new Elysia({ tags: ['pricing_plans'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /schools/:id/pricing-plans — any school member can browse plans
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canView(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/pricing-plans',
        async ({ params, query }) =>
          plansService.findBySchool(params.schoolId, {
            activeOnly: query.active === 'true',
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({ active: t.Optional(t.String()) }),
          detail: { summary: 'List pricing plans of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /schools/:id/pricing-plans — manage_finance permission
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .use(requireActiveSubscription(({ params }) => resolveOrgIdFromSchool(params!.schoolId!)))
      .post(
        '/schools/:schoolId/pricing-plans',
        async ({ params, body, set }) => {
          try {
            return await plansService.createForSchool(body, params.schoolId);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ schoolId: t.String() }),
          body: CreatePricingPlanBodySchema,
          detail: { summary: 'Create a pricing plan', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.pricing_plan.canView(pid, params!.id!),
      ))
      .get(
        '/pricing-plans/:id',
        async ({ params }) => plansService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a pricing plan', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // TODO(subscription-gate): routes here anchor on a bare `:id` whose school
  // context is only knowable after DB lookup. Gating requires a new resolver
  // that walks pricing_plan:id → school → organization. The parent
  // `/schools/:schoolId/pricing-plans` sub-app IS gated, which covers the
  // common write paths; bare-id writes are lower-volume and can be gated in a
  // follow-up.
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.pricing_plan.canEdit(pid, params!.id!),
      ))
      .patch(
        '/pricing-plans/:id',
        async ({ params, body, set }) => {
          try {
            return await plansService.update(params.id, body);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: UpdatePricingPlanBodySchema,
          detail: { summary: 'Update a pricing plan (kind is immutable)', security: [{ bearerAuth: [] }] },
        },
      )

      .delete(
        '/pricing-plans/:id',
        async ({ params, set }) => {
          try {
            return await plansService.deactivate(params.id);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          detail: {
            summary: 'Deactivate a pricing plan (soft delete; preserves existing memberships/packs).',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
