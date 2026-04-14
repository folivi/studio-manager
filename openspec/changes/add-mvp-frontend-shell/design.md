## Context

The bootstrap change wired up a complete REST API + ReBAC + auth + events + notifications stack and stopped at the boundary where a UI would consume it. The frontend workspace exists today as a default Vite + React + TypeScript scaffold with shadcn's `components.json` already present but no real code beyond a starter `App.tsx`. Every per-phase task that mentioned the frontend was deferred with a "Deferred to the frontend-focus go" note. Likewise every end-to-end smoke task was deferred with a "Deferred until a local SurrealDB is running" note.

This change carves both bodies of work into one delivery vehicle so the bootstrap change archives cleanly.

## Goals / Non-Goals

**Goals**

- A working back-office SPA that exercises every authenticated route the bootstrap backend exposes, sufficient for a school owner / manager / receptionist / instructor to run a school day-to-day from a browser.
- A login/signup/verify/onboarding flow that respects the `account-and-onboarding` capability scenarios pixel-for-pixel (esp. the redirect rules for "no profile yet", "no organization yet", "no school yet").
- One end-to-end smoke walkthrough per phase that proves the frontend + backend + Iggy + notifications + cron + audit chain works on a real local stack.
- Tablet-friendliness for the attendance roster page (large tap targets, optimistic updates, no required keyboard input).

**Non-Goals**

- Mobile-native applications. Tablet-responsive web only.
- Student-facing portal beyond what bootstrap requires (booking + viewing own bookings + own membership status). No marketing pages, no public class browsing, no student-to-student social features.
- Multi-language i18n. The shell is structured so adding `react-i18next` is mechanical later, but only English ships now.
- Visual polish beyond shadcn defaults. We pick reasonable spacings, the brand colors are placeholders.
- Storybook / a component playground. Defer until the component set stabilizes.
- E2E test automation (Playwright). The smokes here are manual walkthroughs; automating them is a follow-up.

## Decisions

### Decision 1 — Routing: TanStack Router (file-based + typed)

We pick TanStack Router over React Router because its typed route tree pairs naturally with the typed API client we'll generate from the backend's OpenAPI doc (via `bun run gen:client` — already scaffolded in bootstrap). File-based routing under `src/routes/` keeps the route tree obvious without manual registration.

**Alternatives considered**: React Router (untyped params; would mean hand-typing every route's loader); Next.js (overkill for a SPA — no SSR needed because everything is behind auth); Remix (same SSR overkill).

### Decision 2 — Server state: TanStack Query, no global client store

All server data flows through `useQuery` / `useMutation`. UI state stays in component state or in URL search params (TanStack Router exposes those typed). We do not introduce Redux / Zustand / Jotai — the only "global" concern is the Firebase auth user, which lives in a tiny React context fed by `onAuthStateChanged`.

**Why**: introducing a global state container before it's needed creates two sources of truth. TanStack Query's caching plus URL state plus React context covers everything we need.

### Decision 3 — Auth: Firebase Web SDK directly, no wrapper library

We use `firebase/auth` straight: `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `sendPasswordResetEmail`, `applyActionCode` for the verification oobCode, `onAuthStateChanged` for the session subscription. The bootstrap backend already trusts Firebase ID tokens, so the frontend's job is just "get a token, attach it as `Authorization: Bearer …`."

The axios interceptor calls `auth.currentUser.getIdToken()` on every request. Firebase caches the token internally and refreshes it automatically when it's within 5 minutes of expiry, so we don't need to write any refresh logic.

### Decision 4 — API client: hand-written axios over generated SDK (for now)

The backend exposes `/swagger/json` and bootstrap shipped a `bun run gen:client` script that snapshots it. We will *not* generate a typed client in this change — we hand-write a thin `api.ts` with one function per endpoint we use. Reasons:
- Generated clients are noisy and the codegen for elysia's swagger output is an open question (eden-treaty needs the server type, openapi-typescript needs an extra wrapper).
- We touch at most ~30 endpoints — a hand-written wrapper is small, debuggable, and lets us shape error handling exactly the way TanStack Query wants.
- A future change can add the generator once we know the request/response shapes are stable.

### Decision 5 — Forms: React Hook Form + Zod

`react-hook-form` for form state, `zod` for schema validation, `@hookform/resolvers/zod` to bridge them. Server-side `VALIDATION_ERROR` responses are mapped to RHF's `setError` so the same field surfaces both client and server validation messages.

### Decision 6 — UI primitives: shadcn/ui (already initialized)

`components.json` exists in the workspace. We initialize via `bunx shadcn@latest init` and add primitives on demand (`button`, `input`, `form`, `dialog`, `table`, `card`, `badge`, `dropdown-menu`, `select`, `toast`, `tabs`, `sheet`). We do not write a custom design system — shadcn's owned-source-in-repo model means we can edit primitives later if needed.

### Decision 7 — Calendar: FullCalendar React

For the schedule page we use `@fullcalendar/react` with the `daygrid`, `timegrid`, and `interaction` plugins. It handles day/week/month views, drag-to-create, and resizable events out of the box. The session list comes from a TanStack Query hook backed by `GET /class-sessions?from=&to=`; the date range is bound to the calendar's current view via `datesSet`.

### Decision 8 — Onboarding guard

A `<OnboardingGuard>` wraps every authenticated route. On every render it consults:

1. Is `firebaseUser` present? → if no, redirect to `/auth/login`.
2. Is `firebaseUser.emailVerified` true? → if no, redirect to `/onboarding/verify-email`.
3. Does the user have a profile (`GET /me/profile` returns 200, not 404)? → if no, redirect to `/onboarding/profile`.
4. Does the user have at least one organization (`GET /me/organizations` returns non-empty)? → if no, redirect to `/onboarding/organization`.
5. Does the org have at least one school? → if no, redirect to `/onboarding/school`.
6. Otherwise let the requested route render.

The guard caches each check via TanStack Query and invalidates on mutations from the relevant onboarding steps. The cascade matches the `account-and-onboarding` capability's redirect scenarios exactly.

### Decision 9 — Smoke walkthroughs are manual checklists, not automated tests

Each phase's smoke walkthrough is a Markdown checklist in `studio-manager-front/SMOKES.md`. A human runs through them end-to-end. We do this rather than Playwright because:
- The full stack (Surreal + Firebase + Iggy + SMTP) is non-trivial to spin up reproducibly in CI for v1.
- Our biggest risk is "the system doesn't actually work together" — that's something a human catches faster than a brittle Playwright suite.
- Automated E2E lands in a follow-up change once the UX is settled.

### Decision 10 — Smoke walkthroughs gate the change

A smoke walkthrough that fails is a bug, not a known limitation — the corresponding implementation task gets reopened. We do not archive this change with red smokes.

## Risks / Trade-offs

- **[Hand-written API client diverges from backend]** — every backend route change requires a manual frontend update. → Mitigation: the swagger snapshot script (already in bootstrap) is run before every release; reviewer compares the diff against frontend `api.ts`. Generated client is a future change.
- **[Firebase project setup is a manual onboarding step]** — first-time contributors need a Firebase project to run the frontend. → Mitigation: `studio-manager-front/.env.example` lists the required vars, and `studio-manager-front/README.md` walks through "create a Firebase project + enable email/password" in 5 steps.
- **[shadcn primitives drift from upstream]** — once we've added them, they live in our repo and don't auto-upgrade. → Accepted — that's the shadcn model; the trade-off is that we own the source and can patch.
- **[FullCalendar bundle weight]** — adds ~120kB. → Accepted for v1; tree-shake by importing only the plugins we use; if it becomes a problem we can lazy-load the schedule route.
- **[Tablet performance on attendance]** — bookmarks-laden iPads are slow. → Mitigation: the roster page uses optimistic mutations (no full refetch on every tap), virtualizes long lists with `@tanstack/react-virtual` if a roster exceeds 80 students.

## Migration Plan

Frontend-only change — no DB migrations, no backend rewrites. Rollout is "merge, redeploy the frontend bundle." If the new frontend reveals a backend bug during smoke walkthroughs, we fix it in a focused commit on this change rather than scope-creeping the change boundary.

## Open Questions

- Should the student-facing booking flow (`SchedulePage` + book button + `MyBookingsPage`) ship in this change, or split into a separate "student-portal" change once the back-office is proven? Leaning split, but starting both in this change and carving if the surface grows too big.
- Once backend OpenAPI is stable, do we adopt eden-treaty (Elysia-native typed client) or openapi-typescript? Defer until after this change.
- Do we want a top-of-page banner that surfaces a 402 `SUBSCRIPTION_REQUIRED` response (once `add-platform-subscription-plans` lands) so users see "renew now" without needing to inspect failed mutations? Yes, but tracked under the subscription change, not here.
