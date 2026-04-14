## 1. Backend — TypeBox enum constraint

- [x] 1.1 In [`studio-manager-api/src/features/profiles/types.ts`](studio-manager-api/src/features/profiles/types.ts): export a `DANCE_ROLES` const array `['leader', 'follower', 'both', 'not_applicable'] as const` and a `DanceRole` type derived from it. Replace the existing `dance_role: t.Optional(t.String())` in both `CreateProfileSchema` and `UpdateProfileSchema` with `t.Optional(t.Union([t.Literal('leader'), t.Literal('follower'), t.Literal('both'), t.Literal('not_applicable')]))`.
- [x] 1.2 In [`studio-manager-api/src/features/profiles/controller.ts`](studio-manager-api/src/features/profiles/controller.ts): update `MyProfileSchema` to use the same literal union for `dance_role` (replace `t.Optional(t.String())` with the four-literal union).
- [x] 1.3 Run `bun typecheck` in `studio-manager-api/` — must pass clean.

## 2. Frontend — profile settings select

- [x] 2.1 Confirm the `/onboarding/profile` form (task 1.4 of `add-mvp-frontend-shell`) does **not** include a `dance_role` field. If it was included in any draft, remove it.
- [ ] 2.2 On the profile settings page, add an optional `<Select>` for `dance_role` with four options: "Leader" (`leader`), "Follower" (`follower`), "Both" (`both`), "Not applicable" (`not_applicable`), and a placeholder "Select a dance role".
- [ ] 2.3 When the user selects the placeholder / clears the field, the form submission omits `dance_role` from the `PUT /me/profile` body entirely (do not send `null` or `""`).
- [ ] 2.4 Run `bun typecheck` in `studio-manager-front/` — must pass clean.

## 3. Validation + archive

- [x] 3.1 `openspec validate clarify-dance-role` resolves clean.
- [ ] 3.2 After human review, run `/opsx:archive clarify-dance-role` to merge the `account-and-onboarding` delta into `openspec/specs/account-and-onboarding/spec.md`.
