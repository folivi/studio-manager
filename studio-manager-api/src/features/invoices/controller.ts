import { Elysia, t } from 'elysia';
import { InvoiceService } from './service';
import { RefundInvoiceBodySchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
import { requireProfileId } from '../../shared/identity';
// TODO(subscription-gate): all write routes in this controller anchor on a
// bare `:id` whose school context is only knowable after DB lookup. Gating
// requires a new resolver that walks invoice:id → school → organization.
// The `/schools/:schoolId/invoices` sub-app has only GET routes so there is
// no schoolId-anchored write path to gate here; add the resolver in a
// follow-up.

const invoicesService = new InvoiceService();

export const invoicesController = new Elysia({ tags: ['invoices'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /me/invoices?school= — student self-view
  .get(
    '/me/invoices',
    async ({ user, query, set }) => {
      try {
        const pid = await requireProfileId({ user });
        if (!query.school) {
          set.status = 400;
          return { error: 'school query param required', code: 'MISSING_SCHOOL' };
        }
        return await invoicesService.findByStudentAndSchool(pid, query.school);
      } catch (err: any) {
        set.status = err?.statusCode ?? 500;
        return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
      }
    },
    {
      query: t.Object({ school: t.String() }),
      detail: { summary: 'List my invoices at a school', security: [{ bearerAuth: [] }] },
    },
  )

  // GET /schools/:id/invoices?status= — staff browse
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/invoices',
        async ({ params, query }) =>
          invoicesService.findBySchool(params.schoolId, {
            status: query.status as 'unpaid' | 'partially_paid' | 'paid' | 'refunded' | undefined,
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            status: t.Optional(
              t.Union([
                t.Literal('unpaid'),
                t.Literal('partially_paid'),
                t.Literal('paid'),
                t.Literal('refunded'),
              ]),
            ),
          }),
          detail: { summary: 'List invoices of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /invoices/:id — owning student or canManageFinance
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.invoice.canView(pid, params!.id!),
      ))
      .get(
        '/invoices/:id',
        async ({ params }) => invoicesService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get an invoice', security: [{ bearerAuth: [] }] },
        },
      )
      .get(
        '/invoices/:id/lines',
        async ({ params }) => invoicesService.findLines(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'List the lines of an invoice', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // POST /invoices/:id/refund — staff only
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.invoice.canRefund(pid, params!.id!),
      ))
      .post(
        '/invoices/:id/refund',
        async ({ params, body, profileId, set }) => {
          try {
            return await invoicesService.refund(params.id, profileId, body.note);
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          params: t.Object({ id: t.String() }),
          body: RefundInvoiceBodySchema,
          detail: {
            summary: 'Mark an invoice as refunded for record-keeping (does NOT process money movement).',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  );
