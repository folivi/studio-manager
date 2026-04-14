## Why

The `dance_role` field on `profiles` was added during bootstrap without a definition: no allowed values, no ownership model, and no documented meaning. Before the frontend shell builds the profile creation form, we need to nail down what the field means, who sets it, and whether it warrants an enum constraint — otherwise every consumer (form, API, filter) will invent its own interpretation.

## What Changes

- The `account-and-onboarding` spec gains a clear definition of `dance_role`: what values are allowed, who sets it, and when it appears in the UI.

## Capabilities

### New Capabilities

*(none)*

### Modified Capabilities

- `account-and-onboarding`: add a `dance_role` requirement block that defines allowed values (`leader`, `follower`, `both`, `not_applicable`), ownership (self-declared by the user on their profile, not assigned by staff), and UI placement (optional field on the profile settings page, **not** required during onboarding).

## Impact

- `openspec/specs/account-and-onboarding/spec.md` — gains a new requirement section.
- `studio-manager-api/src/features/profiles/types.ts` — `dance_role` constrained to the four allowed values in TypeBox (backend enforcement).
- `studio-manager-api/src/features/profiles/controller.ts` — `MyProfileSchema` updated to use the same enum literal union.
- `studio-manager-front` — profile settings form adds `dance_role` as an optional select; the onboarding `/onboarding/profile` step does **not** include it.
- No DB migration needed: SurrealDB stores the value as a string; the enum is enforced at the application layer.
