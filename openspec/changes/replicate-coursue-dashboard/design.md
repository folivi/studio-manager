## Context

The existing app shell (`AppLayout.tsx`) is a bare two-column layout with a plain text sidebar and no top bar. The dashboard page shows four KPI cards only. The reference design is a polished SaaS learning-platform UI with a multi-section sidebar, a rich top navigation bar, a hero banner, progress cards, a "continue watching" horizontal scroll row, a lesson table, a statistics panel with a bar chart, and a mentor list — all in a card-heavy, rounded-corner design system with an indigo/violet primary palette.

The entire change is **frontend-only**: no API, no backend, no new routes. It rewrites two files (`AppLayout.tsx`, `dashboard.tsx`) and introduces a small number of new shared components.

## Goals / Non-Goals

**Goals:**
- Pixel-faithful replication of the reference layout at 1280 px wide
- Replace `AppLayout.tsx` with the new shell (sidebar + topbar)
- Replace `dashboard.tsx` with the new full-page dashboard
- Keep all existing routes working inside the new shell
- Use only existing dependencies (Tailwind v4, shadcn `@base-ui/react`, HugeIcons, existing mock data)
- New shared components stay in `src/components/ui/` or `src/components/`

**Non-Goals:**
- Responsive / mobile layout (reference is desktop-only)
- Real chart library (bar chart built with plain divs)
- Carousel/scroll library for the "Continue Watching" row (CSS scroll + arrow buttons)
- Any backend change
- Dark mode variant (light only, matching reference)

## Decisions

### 1. Inline bar chart with Tailwind, not a chart library

**Decision:** Render the statistics bar chart as simple `<div>` bars sized with `h-[N%]` utility classes driven by the mock data array.

**Why:** Recharts/Chart.js adds ~50 kB and requires a wrapper component. The reference chart is a plain grouped bar chart with 3 data points. A 20-line div-based chart is zero-dependency and visually identical.

**Alternative considered:** `@tanstack/react-virtual` + a lightweight charting primitive — overkill for 3 bars.

### 2. Progress ring built with SVG `stroke-dashoffset`

**Decision:** `ProgressRing` is a small inline SVG component that takes a `value` (0–100) and renders a circular stroke arc with a centered avatar image.

**Why:** No additional dependency. The reference shows a single ring with ~32% fill around the user avatar — one SVG element is sufficient.

**Alternative considered:** `react-circular-progressbar` — not worth a dependency for one use.

### 3. Rewrite `AppLayout.tsx` fully, not extend it

**Decision:** Delete and rewrite rather than patching the current two-column layout.

**Why:** The structural change is too large (adding top bar, restructuring sidebar into 3 sections, adding avatar/icons). Patching would leave dead code. A clean rewrite is easier to review.

**Risk:** Breaks any page that imports named exports from `AppLayout.tsx`. Mitigation: check imports — only `_authenticated.tsx` uses it.

### 4. Design tokens via Tailwind arbitrary values / CSS variables

**Decision:** Use CSS custom properties defined in `index.css` for the brand palette (`--color-primary: #5B4CF5`, `--color-primary-light: #EEF0FF`, sidebar bg `#F8F8FB`, card surface `#FFFFFF`).

**Why:** Tailwind v4 supports `var(--color-*)` in arbitrary values (`bg-[var(--color-primary)]`). This keeps tokens in one place without touching `tailwind.config.js`.

### 5. "Continue Watching" as a horizontal flex row with overflow-x-auto

**Decision:** Three course cards in a `flex gap-4 overflow-x-hidden` container with prev/next arrow buttons that shift a `scrollLeft` value via `useRef`.

**Why:** The reference shows a 3-card row with left/right chevron navigation. Native scroll + two button handlers needs ~10 lines of JS, no library.

## Risks / Trade-offs

- **Avatar images:** Reference uses realistic face photos. In mock mode we use placeholder initials `<div>` avatars (gray circle + initials). If real images are wanted later, swap the `src` in mock data.
- **Font:** Reference appears to use a geometric sans (similar to Inter or DM Sans). Figtree (already loaded) is close enough; no font change needed.
- **Icon fidelity:** HugeIcons free tier may not include exact icons from the reference. Closest available icons are used; visual parity is ~95%.
- **Bar chart animation:** Reference may have CSS transitions on bars. Not implemented in v1 — static heights only.

## Migration Plan

1. Add CSS variables to `src/index.css`
2. Create new shared components: `Avatar.tsx`, `ProgressRing.tsx`
3. Rewrite `AppLayout.tsx`
4. Rewrite `dashboard.tsx`
5. Extend `mock-data.ts` with progress/stats/mentor fields
6. Seed new cache keys in `main.tsx`
7. `bun typecheck` must pass before marking done

No rollback needed — this is a frontend-only change on `main` with no deployed environment yet.

## Open Questions

- Should the "Continue Watching" cards use real thumbnail images from a CDN, or placeholder color blocks? → **Decision: placeholder color blocks for now** (consistent with mock mode spirit)
- Should the sidebar show the logged-in user's avatar in the profile chip? → **Yes, use `mockProfile` first/last initials**
