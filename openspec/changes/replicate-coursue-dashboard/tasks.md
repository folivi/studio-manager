## 1. Design tokens & shared primitives

- [x] 1.1 Add CSS custom properties to `src/index.css`: `--color-primary` (#5B4CF5), `--color-primary-light` (#EEF0FF), `--color-sidebar-bg` (#F8F8FB), and any accent colors used in category badges (teal, pink)
- [x] 1.2 Create `src/components/ui/avatar.tsx` — `<Avatar initials size>` renders a rounded circle with initials text; `size` prop accepts "sm" | "md" | "lg"
- [x] 1.3 Create `src/components/ui/progress-ring.tsx` — `<ProgressRing value children>` renders an SVG circle with `stroke-dashoffset`-based arc fill and slots `children` in the center

## 2. App shell — sidebar

- [x] 2.1 Rewrite `src/components/AppLayout.tsx`: add a 224 px fixed sidebar with three sections: logo block at top, primary nav (OVERVIEW group with Dashboard/Inbox/Lesson/Task/Group items + icons), friends list (FRIENDS section), settings section (Setting + Logout)
- [x] 2.2 Active route detection: use `useRouterState` to highlight the current nav item with `bg-[var(--color-primary)] text-white rounded-lg` pill; inactive items use muted text
- [x] 2.3 Friends section: render up to 3 mock contacts with `<Avatar>` initials, name, and relationship label from `mockContacts` in mock-data
- [x] 2.4 Settings section: "Setting" item with a settings/gear HugeIcon; "Logout" item with exit icon in orange text at the very bottom of sidebar

## 3. App shell — top navigation bar

- [x] 3.1 Add a top bar row above `<main>` inside the right column: height 64 px, white background, bottom border
- [x] 3.2 Search input: left-aligned, rounded-full, gray border, search icon prefix, placeholder "Search your course…", width ~360 px
- [x] 3.3 Icon buttons: message envelope icon button and bell notification icon button, both in rounded square style (44×44 px), right of search
- [x] 3.4 User profile chip: circular avatar (initials from `mockProfile`) + display name text, rightmost in top bar

## 4. Mock data extensions

- [x] 4.1 Add `mockContacts` array to `mock-data.ts` — 3 entries with `id`, `name`, `relationship` ("Friend" | "Old Friend")
- [x] 4.2 Add `mockCourseProgress` array — 3 entries with `id`, `title`, `watched`, `total`, `icon_color`
- [x] 4.3 Add `mockContinueWatching` array — 3 entries with `id`, `title`, `category` ("FRONT END"|"UI/UX DESIGN"|"BRANDING"), `instructor_name`, `thumbnail_color`
- [x] 4.4 Add `mockLessons` array — 3 entries with `id`, `mentor_name`, `mentor_date`, `category`, `description`
- [x] 4.5 Add `mockStats` object — `completion_percent` (number), `greeting_name` (string), `activity` array of `{ label: string, value: number }` (3 items)
- [x] 4.6 Add `mockMentors` array — 3 entries with `id`, `name`, `role: "Mentor"`
- [x] 4.7 Seed all new keys in `main.tsx` inside the `if (IS_MOCK)` block

## 5. Dashboard page rewrite

- [ ] 5.1 Rewrite `src/routes/_authenticated/dashboard.tsx` with a two-column outer layout: left/main column (flexible) + right statistics column (280 px fixed)
- [ ] 5.2 **Hero banner**: full-width card with `bg-[var(--color-primary)]` violet gradient, "ONLINE COURSE" overline label, bold headline (2 lines), "Join Now" button with right-arrow icon, and a decorative 4-pointed star SVG on the right
- [ ] 5.3 **Progress cards row**: 3-column grid of cards from `mockCourseProgress`; each card has colored icon circle, "N/M watched" label, course title, three-dot menu trigger
- [ ] 5.4 **Continue Watching section**: section heading + left/right arrow buttons; horizontal flex container with `overflow-x-hidden`; 3 `CourseCard` components; arrow onClick handlers shift `scrollLeft` via `useRef`
- [ ] 5.5 **CourseCard component** (inline or separate file): colored thumbnail block (height 140 px), category badge chip, title (2-line clamp), instructor row (avatar + name + "Mentor" label), heart favorite icon
- [ ] 5.6 **Your Lesson table**: section heading + "See all" link; `<Table>` with columns Mentor (avatar + name + date), Type (category badge), Desc, Action (arrow circle button)
- [ ] 5.7 **Statistics panel** (right column): "Statistic" heading + three-dot menu; `<ProgressRing value={mockStats.completion_percent}>` with user avatar initials inside; greeting text + subtitle; bar chart (3 groups, div-based, violet bars)
- [ ] 5.8 **Mentor list panel** (below stats): "Your mentor" heading + "+" add button; up to 3 mentor rows (avatar + name + label + "Follow" outline button); "See All" full-width button at bottom
- [ ] 5.9 Category badge helper: `categoryBadge(cat)` returns `{ label, bg, text }` for FRONT END (teal), UI/UX DESIGN (violet), BRANDING (pink/rose)

## 6. Validation

- [ ] 6.1 `bun typecheck` passes (zero errors) in `studio-manager-front`
- [ ] 6.2 Navigate to `/dashboard` in the browser — all 6 sections render without console errors
- [ ] 6.3 Visual check: sidebar logo, nav items, top bar, hero banner, progress cards, continue watching, lesson table, statistics ring + chart, mentor list all visible
