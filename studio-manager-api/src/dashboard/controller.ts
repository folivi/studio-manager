import { Elysia, t } from 'elysia';
import { DashboardService } from './service';
import { requireFirebaseAuth, requireVerifiedEmail } from '../middleware/auth';
import { rebac, requirePermission } from '../shared/rebac';

const dashboardService = new DashboardService();

/**
 * Read-only dashboard endpoints. All routes scoped to a school and gated by
 * `school.canManageStudents` (any staff role can see day-to-day operations
 * widgets; tighter gating for revenue uses `canManageFinance`).
 *
 * The MVP CSV export deliberately doesn't exist — see the spec's
 * "CSV export is out of scope" requirement; any path containing `/export.csv`
 * is rejected by the catch-all below.
 */
export const dashboardController = new Elysia({ tags: ['dashboard'] })
  .use(requireFirebaseAuth)
  .use(requireVerifiedEmail)

  // GET /schools/:id/dashboard/today-classes
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageStudents(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/dashboard/today-classes',
        async ({ params }) => dashboardService.todayClasses(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'Today\'s classes (UTC)', security: [{ bearerAuth: [] }] },
        },
      )

      // GET /schools/:id/dashboard/today-attendance
      .get(
        '/schools/:schoolId/dashboard/today-attendance',
        async ({ params }) => dashboardService.todayAttendance(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'Today\'s attendance summary per session', security: [{ bearerAuth: [] }] },
        },
      )

      // GET /schools/:id/dashboard/active-students
      .get(
        '/schools/:schoolId/dashboard/active-students',
        async ({ params }) => dashboardService.activeStudentsCount(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'Distinct active student count (last 30 days OR active membership/pack)', security: [{ bearerAuth: [] }] },
        },
      )

      // GET /schools/:id/dashboard/occupancy?days=30
      .get(
        '/schools/:schoolId/dashboard/occupancy',
        async ({ params, query }) => {
          const days = query.days ? parseInt(query.days, 10) : 30;
          return dashboardService.occupancy(params.schoolId, Number.isFinite(days) ? days : 30);
        },
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({ days: t.Optional(t.String()) }),
          detail: { summary: 'Class occupancy: average + top/bottom 5 templates', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  // GET /schools/:id/dashboard/unpaid — finance-gated
  .use(
    new Elysia()
      .use(requirePermission(async (pid, { params }) =>
        rebac.school.canManageFinance(pid, params!.schoolId!),
      ))
      .get(
        '/schools/:schoolId/dashboard/unpaid',
        async ({ params }) => dashboardService.unpaidSummary(params.schoolId),
        {
          params: t.Object({ schoolId: t.String() }),
          detail: { summary: 'Count + total cents of unpaid + partially_paid invoices', security: [{ bearerAuth: [] }] },
        },
      )

      // GET /schools/:id/dashboard/revenue?days=30
      .get(
        '/schools/:schoolId/dashboard/revenue',
        async ({ params, query }) => {
          const days = query.days ? parseInt(query.days, 10) : 30;
          return dashboardService.revenue(params.schoolId, Number.isFinite(days) ? days : 30);
        },
        {
          params: t.Object({ schoolId: t.String() }),
          query: t.Object({ days: t.Optional(t.String()) }),
          detail: { summary: 'Revenue total + per-day breakdown (last N days, max 90)', security: [{ bearerAuth: [] }] },
        },
      ),
  )

  ;
// CSV export is explicitly out of MVP scope (per the spec). Since no
// `/export.csv` route is registered, requests to such paths fall through to
// the global onError handler in app.ts which returns 404 — no extra guard
// needed.
