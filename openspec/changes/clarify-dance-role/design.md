## Context

`profiles.dance_role` was added during bootstrap as a plain `t.Optional(t.String())` — no allowed values, no documentation. Before the frontend shell implements the profile form, we need a precise definition so every layer (backend schema, frontend select, future filters/analytics) agrees on the vocabulary.

This is a small, self-contained change: one enum definition, two schema edits (TypeBox types + controller body schema), one frontend select widget, and a spec update.

## Goals / Non-Goals

**Goals:**
- Define four canonical values for `dance_role` and enforce them at the application layer.
- Exclude the field from the onboarding `/onboarding/profile` step (minimize funnel friction).
- Place the field as an optional select on the profile settings page.

**Non-Goals:**
- DB-level enforcement via SurrealDB ASSERT. The enum is wide enough (4 values + omitted) that an application-layer constraint is sufficient for v1. Adding a SurrealDB ASSERT would require a numbered migration and an ALTER TABLE — not worth it at this stage.
- Role-based restrictions on who can read or write the field. The field is self-declared and publicly visible within an org (e.g. roster views). Access control is governed by the existing ReBAC rules on the profile endpoints.
- Analytics or filtering by dance_role. Future work once the field is populated.

## Decisions

### Decision 1 — Four values: `leader`, `follower`, `both`, `not_applicable`

These cover the common partnered-dance paradigm (salsa, tango, bachata) without over-fitting to a specific style. `not_applicable` handles non-partnered disciplines (contemporary, hip-hop) or users who don't identify with a role.

**Alternatives considered**:
- Free text: keeps maximum flexibility but produces unclean data (typos, synonyms). Rejected — any future filter or display logic would be impossible to write reliably.
- `none` instead of `not_applicable`: ambiguous (could mean "I haven't decided" vs "irrelevant"). Rejected.
- Studio-specific values (e.g. `lead`, `follow`): more idiomatic for some communities but less recognizable across dance styles. Rejected in favor of more explicit nouns.

### Decision 2 — Application-layer enforcement only (no SurrealDB ASSERT)

TypeBox validates the value at the HTTP boundary; the service never persists an invalid value. A SurrealDB ASSERT would require a numbered migration, and the existing schema migration runner runs in a fixed sequence — adding a migration for a one-liner constraint isn't worth the operational overhead at v1.

### Decision 3 — Optional, not required. Omit from onboarding.

The field is meaningful context but not critical for day-1 operations. Requiring it during onboarding would increase drop-off without operational benefit. Users who leave it blank are treated as "role unspecified" everywhere in the app.

### Decision 4 — Frontend: shadcn `<Select>` with an explicit "Not applicable" option and a "No selection" placeholder

The placeholder text ("Select a dance role") makes clear the field is optional. The four values map directly to human-readable labels:

| Value | Label |
|---|---|
| `leader` | Leader |
| `follower` | Follower |
| `both` | Both |
| `not_applicable` | Not applicable |

## Risks / Trade-offs

- **[Enum too narrow]** — A studio that teaches primarily tango might use `lead`/`follow` internally and find the canonical values confusing. → Mitigation: four values are descriptive and broadly understood; individual studios can add display aliases in a future localization pass.
- **[Existing null values]** — Any existing profiles that already have `dance_role = null` or `dance_role = undefined` are valid (the field is optional); only invalid freetext values are a problem. In practice, bootstrap shipped no seed data, so there are no existing dirty values.
