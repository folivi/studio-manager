## Why

The studio manager frontend currently uses a minimal, unstyled shell. We want to replace the dashboard with a polished, production-quality design inspired by a reference screenshot — a modern learning-platform dashboard — adapted for the dance studio domain.

## What Changes

- Replace the current `/dashboard` route with a fully designed layout matching the reference: hero banner, course progress cards, continue-watching row, lesson table, statistics panel, and mentor list
- Introduce a new global app shell: branded sidebar with logo, nav icons, friends/contacts list, and settings section
- Add a top navigation bar: search input, notification icon, message icon, and user avatar
- Port all visual tokens (colors, radius, shadows, typography) to match the reference design system: indigo/violet primary, soft card surfaces, inter-like font

## Capabilities

### New Capabilities
- `dashboard-v2`: Full redesign of the `/dashboard` page — hero banner, progress cards, "Continue Watching" carousel row, "Your Lesson" table, statistics chart panel, and mentor list
- `app-shell-v2`: New sidebar layout with logo, primary navigation items with icons, friends list section, and settings/logout section; top bar with search, icon buttons, and user profile chip

### Modified Capabilities
- (none — this is purely frontend; no API contracts change)

## Impact

- `studio-manager-front/src/routes/_authenticated/dashboard.tsx` — full rewrite
- `studio-manager-front/src/components/AppLayout.tsx` — full rewrite (new sidebar + topbar)
- New shared UI primitives may be needed: `Avatar`, `ProgressRing`, `BarChart`, `Badge` variants
- No backend or API changes
- No new routes; existing mock data extended to supply progress/stats fields
