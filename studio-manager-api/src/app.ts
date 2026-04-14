import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { swagger } from '@elysiajs/swagger';
import { rateLimit } from 'elysia-rate-limit';
import { logger } from './config/logger';
import { cronPlugin } from './cron';
import { requestId } from './middleware/request-id';
import { securityHeaders } from './middleware/security-headers';
import { AppError, toErrorResponse } from './shared/errors';
/* FEATURE_IMPORTS */
import { subscriptionsController } from './features/subscriptions/controller';
import { subscriptionAddonsController } from './features/subscription_addons/controller';
import { subscriptionPlansController } from './features/subscription_plans/controller';
// subscription_addons_attached has no controller — relation rows are managed
// through the subscriptions controller / Stripe webhook handler. The
// auto-generated controller was deleted (same pattern as the other relations).
// Unmounted controllers (intentional):
//   - relation controllers (teaches, leads, memberOfOrg): relation rows managed via business controllers
//   - credit_transactions: read-only ledger; reads exposed via /class-packs/:id/transactions
//   - invoice_lines: managed by invoices service; reads exposed via /invoices/:id/lines
// memberOfSchoolController was rewritten with business routes and IS mounted.
// dashboardController is a thin read-only aggregator (not an elykit feature).
import { dashboardController } from './dashboard/controller';
import { stripeWebhookController } from './webhooks/stripe';
import { auditLogsController } from './features/audit_logs/controller';
import { notificationsController } from './features/notifications/controller';
import { paymentsController } from './features/payments/controller';
import { invoicesController } from './features/invoices/controller';
import { attendancesController } from './features/attendances/controller';
import { enrollmentsController } from './features/enrollments/controller';
import { classPacksController } from './features/class_packs/controller';
import { membershipsController } from './features/memberships/controller';
import { pricingPlansController } from './features/pricing_plans/controller';
import { classSessionsController } from './features/class_sessions/controller';
import { classTemplatesController } from './features/class_templates/controller';
import { staffInvitationsController } from './features/staff_invitations/controller';
import { roomsController } from './features/rooms/controller';
import { locationsController } from './features/locations/controller';
import { memberOfSchoolController } from './relations/member_of_school/controller';
import { schoolsController } from './features/schools/controller';
import { organizationsController } from './features/organizations/controller';
import { profilesController } from './features/profiles/controller';
import { usersController } from './features/users/controller';

const ipGenerator = (req: Request, server: { requestIP?: (r: Request) => { address: string } | null } | null) =>
  server?.requestIP?.(req)?.address
  ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  ?? req.headers.get('x-real-ip')
  ?? '127.0.0.1';

export function buildApp() {
  const app = new Elysia()
    .use(requestId)
    .use(securityHeaders)
    .use(cors())
    // Stripe webhook ingress — mounted BEFORE the global rate limiter so
    // Stripe's retry bursts aren't accidentally dropped. Signature-verified
    // inside the handler; no Firebase auth.
    .use(stripeWebhookController)
    // Global rate limit: 100 requests per minute
    .use(rateLimit({ duration: 60_000, max: 100, generator: ipGenerator as any }))
    .use(
      swagger({
        documentation: {
          info: { title: 'API Docs', version: '1.0.0' },
          components: {
            securitySchemes: {
              bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
            },
          },
        },
      }),
    )

    // ── Health ─────────────────────────────────────────────────────────────
    .get('/health', () => ({ status: 'ok', timestamp: new Date().toISOString() }))

    // ── Cron ───────────────────────────────────────────────────────────────
    .use(cronPlugin)

    // Auth: Firebase-handled on the frontend. The frontend obtains an ID
    // token via the Firebase Web SDK and sends it as `Authorization: Bearer
    // <token>`. Per-route guards: requireFirebaseAuth (token valid) and
    // requireVerifiedEmail (token's email_verified=true, see middleware/auth.ts).

    // ── Error handler ──────────────────────────────────────────────────────
    .onError(({ error, code, set }) => {
      if (error instanceof AppError) {
        set.status = error.statusCode;
        return toErrorResponse(error.message, error.code, error.statusCode);
      }
      if (code === 'VALIDATION') {
        set.status = 422;
        return toErrorResponse(error.message, 'VALIDATION_ERROR', 422);
      }
      if (code === 'NOT_FOUND') {
        set.status = 404;
        return toErrorResponse('Route not found', 'NOT_FOUND', 404);
      }
      if (code === 'PARSE') {
        set.status = 400;
        return toErrorResponse('Invalid JSON body', 'PARSE_ERROR', 400);
      }
      logger.error({ err: error }, 'Unhandled error');
      set.status = 500;
      return toErrorResponse('Internal server error', 'INTERNAL_ERROR', 500);
    })

        .use(usersController)
        .use(profilesController)
        .use(organizationsController)
        .use(schoolsController)
        .use(memberOfSchoolController)
        .use(locationsController)
        .use(roomsController)
        .use(staffInvitationsController)
        .use(classTemplatesController)
        .use(classSessionsController)
        .use(pricingPlansController)
        .use(membershipsController)
        .use(classPacksController)
        .use(enrollmentsController)
        .use(attendancesController)
        .use(invoicesController)
        .use(paymentsController)
        .use(notificationsController)
        .use(auditLogsController)
        .use(dashboardController)
        .use(subscriptionPlansController)
        .use(subscriptionAddonsController)
        .use(subscriptionsController)
    /* FEATURE_ROUTES */;

  return app;
}
