import { Elysia, t } from 'elysia';
import { PaymentService } from './service';
import { RecordPaymentBodySchema } from './types';
import { requireFirebaseAuth, requireVerifiedEmail } from '../../middleware/auth';
import { rebac, requirePermission } from '../../shared/rebac';
// TODO(subscription-gate): POST /payments carries school_id in the request
// body, not in the URL, so none of the standard resolvers apply directly.
// The `/schools/:schoolId/payments` sub-app only has a GET route, leaving no
// schoolId-anchored write path to gate here. Add a body-aware resolver in a
// follow-up (resolveOrgIdFromSchool(body.school_id)).

const paymentsService = new PaymentService();

/**
 * Body for POST /payments — `school_id` lives in the body so the payment
 * isn't bound to a URL prefix; the canManageFinance check derives the scope
 * from `body.school_id`.
 */
function deriveSchoolFromBody(body: unknown): string | undefined {
  if (typeof body === 'object' && body !== null && 'school_id' in body) {
    const v = (body as { school_id: unknown }).school_id;
    return typeof v === 'string' ? v : undefined;
  }
  return undefined;
}

export const paymentsController = new Elysia({ tags: ['payments'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // POST /payments — record a payment (manage_finance).
  .use(
    new Elysia()
      .use(requirePermission(async (pid, ctx) => {
        const schoolId = deriveSchoolFromBody(ctx.body);
        if (!schoolId) return false;
        return rebac.school.canManageFinance(pid, schoolId);
      }))
      .post(
        '/payments',
        async ({ body, profileId, set }) => {
          try {
            return await paymentsService.record({
              amountCents: body.amount_cents,
              currency: body.currency,
              method: body.method,
              receivedAt: body.received_at,
              note: body.note,
              invoiceId: body.invoice_id,
              schoolId: body.school_id,
              recordedByProfileId: profileId,
            });
          } catch (err: any) {
            set.status = err?.statusCode ?? 500;
            return { error: err?.message ?? 'Internal error', code: err?.code ?? 'INTERNAL_ERROR' };
          }
        },
        {
          body: RecordPaymentBodySchema,
          detail: {
            summary: 'Record a payment. If invoice_id is supplied, recomputes the invoice status (unpaid/partial/paid).',
            security: [{ bearerAuth: [] }],
          },
        },
      ),
  )

  // GET /schools/:id/payments?from=&to= — staff list
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/payments',
        async ({ params, query }) =>
          paymentsService.findBySchool(params.schoolId, {
            from: query.from ? new Date(query.from) : undefined,
            to: query.to ? new Date(query.to) : undefined,
          }),
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({
            from: t.Optional(t.String({ format: 'date-time' })),
            to: t.Optional(t.String({ format: 'date-time' })),
          }),
          detail: { summary: 'List payments of a school', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /payments/:id — staff view
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.payment.canView(pid, params!.id!),
      ))
      .get(
        '/payments/:id',
        async ({ params }) => paymentsService.findById(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'Get a payment', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /invoices/:id/payments — list payments for an invoice
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.invoice.canView(pid, params!.id!),
      ))
      .get(
        '/invoices/:id/payments',
        async ({ params }) => paymentsService.findByInvoice(params.id),
        {
          params: t.Object({ id: t.String() }),
          detail: { summary: 'List payments recorded against an invoice', security: [{ bearerAuth: [] }] },
        },
      ),
  );
