# studio-manager-api — AGENTS.md

> Cheatsheet for AI assistants and contributors working in this workspace.

## Rule: code goes through elykit first

This project is generated and maintained by [elykit](https://github.com/folivif/elykit). The CLI owns the project skeleton, error handling, logging, security headers, sanitization, event publishing, app.ts injection markers, and `.elykitrc.json` registry.

**Every new feature, relation, event, consumer, cron task, or auth scaffold MUST be created via the `elykit` CLI before any manual edit.**

Hand-writing files in elykit-owned paths means you will silently miss conventions. Don't do it.

## CLI cheatsheet

Run `elykit help` for the authoritative list. As of writing:

| Command | Alias | Purpose | Example |
|---|---|---|---|
| `elykit init` | — | Create a new ElysiaJS application | `elykit init` (run once at project creation) |
| `elykit generate` | `g` | Generate a new feature (controller/resolver, service, repository, types, events, schema.surql) | `elykit generate --name products --fields "name:string:required,price:number:required"` |
| `elykit add-event` | `ae` | Add an event type to a feature's `events.ts` | `elykit add-event` (interactive) |
| `elykit add-consumer` | `ac` | Generate consumer boilerplate for one or more features | `elykit add-consumer` (interactive multi-select) |
| `elykit add-task` | `at` | Add a cron task | `elykit add-task` (interactive) |
| `elykit add-relation` | `ar` | Add a SurrealDB RELATION table between two features | `elykit add-relation --name works_at --in employees --out companies --fields "since:datetime:required,role:string"` |
| `elykit add-auth` | `aa` | Scaffold Firebase auth, users feature, email verification & consumer | `elykit add-auth` (interactive) |

### `generate` flags

| Flag | Short | Description |
|---|---|---|
| `--name` | `-n` | Feature name (plural). Enables non-interactive mode. |
| `--fields` | `-f` | Comma-separated specs: `name:type[:relatedModel][:required]` |
| `--no-model` | — | Skip data model generation (e.g. `notifications` with no DB table) |

### `add-relation` flags

| Flag | Short | Description |
|---|---|---|
| `--name` | `-n` | Relation name (snake_case). Triggers non-interactive mode. |
| `--in` | `-i` | In-feature (source, must exist in `.elykitrc.json`) |
| `--out` | `-o` | Out-feature (target, must exist in `.elykitrc.json`) |
| `--fields` | `-f` | Extra edge fields: `name:type[:required]` |

## Field type shorthand

`name:type[:relatedModel][:required]`

- Types: `string`, `number`, `boolean`, `datetime`, `record` (when used with a related model name)
- Required is a literal trailing token: `name:string:required`
- Record (relation field): `customer:record:user:required`

## When NOT to hand-write

You MUST use the generator instead of hand-writing any of these:

- [ ] Anything new under `src/features/<name>/` (controller, service, repository, types, events, schema.surql) → `elykit generate`
- [ ] Anything new under `src/relations/<name>/` (RELATE-based join tables) → `elykit add-relation`
- [ ] Adding a new union member to `src/features/<name>/events.ts` → `elykit add-event`
- [ ] Anything new under `src/consumer/handlers/` or any rewrite of `src/consumer/index.ts` → `elykit add-consumer`
- [ ] Anything new under `src/cron/tasks/` or any edit to `src/cron/index.ts` → `elykit add-task`
- [ ] Modifying the `/* FEATURE_IMPORTS */` or `/* FEATURE_ROUTES */` markers in `src/app.ts` → run a generator (it injects automatically)
- [ ] Editing `.elykitrc.json` → run a generator (it maintains the file)
- [ ] Auth scaffolding (Firebase, users feature, email verification) → `elykit add-auth`

## Post-scaffold edits (allowed without re-running the generator)

After the generator has produced the scaffold, you may edit by hand:

- **Service method bodies** — fill in the actual business logic inside the generated stubs.
- **Controller / resolver business logic** — add validation, side effects, response shaping, between the route declarations elykit emitted.
- **TypeBox refinements** in `types.ts` — tighten constraints (e.g. add `minLength`, `maximum`), add new optional helper schemas.
- **Service-level helpers** — add private methods to a generated service.
- **Migration `.surql` files** in `scripts/migrations/` — these are user-authored, never generated.
- **`config/*.ts`** — connection tuning, retry policies, environment additions (these are config, not feature code).
- **`shared/*.ts`** — adding new shared error classes or types.
- **`README.md`, `package.json` scripts, `.env.example`** — normal project upkeep.

If in doubt: did the generator create the file or directory? If yes, ask whether your change is _filling in_ existing scaffolding (OK) or _adding new structural elements_ (not OK — re-run the generator).

## Workflow: adding a feature end-to-end

```bash
# 1. Generate the scaffold
elykit generate --name posts --fields "title:string:required,body:string,publishedAt:datetime"

# 2. Run the migration so the SurrealDB schema is applied
bun migrate

# 3. Open src/features/posts/service.ts and fill in any non-trivial business logic
#    (the generator emits CRUD + sanitization + event publishing — usually enough)

# 4. Type-check
bun typecheck

# 5. (Optional) Add a domain event
elykit add-event   # select 'posts', name it e.g. 'post.published'

# 6. (Optional) Add a consumer for it
elykit add-consumer   # select 'posts'
```

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Consumer handler not generated | Feature missing from `.elykitrc.json` | Re-run the generator that owns the feature, then `elykit add-consumer` |
| `events.ts` empty | Feature predates Iggy support | `elykit add-event` auto-scaffolds it |
| Iggy events silently dropped | `IGGY_ENABLED` not `true`, or Iggy unreachable | Set `IGGY_ENABLED=true` and verify `IGGY_TCP_URL` |
| Firebase `verifyIdToken` throws | Wrong `FIREBASE_PRIVATE_KEY` encoding | Must be base64-encoded in `.env` |

## See also

- elykit Claude Code skill (always read first when working in this workspace): `~/.claude/skills/elykit/SKILL.md`
- Authoritative CLI reference: `elykit help`
- Repo-wide policy: [../AGENTS.md](../AGENTS.md)
- Policy spec: [../openspec/specs/elykit-codegen-workflow/spec.md](../openspec/specs/elykit-codegen-workflow/spec.md) (after archival) or [../openspec/changes/adopt-elykit-codegen-workflow/](../openspec/changes/adopt-elykit-codegen-workflow/)
