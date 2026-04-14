# elykit-codegen-workflow Specification

## Purpose
TBD - created by archiving change adopt-elykit-codegen-workflow. Update Purpose after archive.
## Requirements
### Requirement: Backend code MUST originate from the elykit CLI

All new files under `studio-manager-api/src/features/**`, `studio-manager-api/src/relations/**`, `studio-manager-api/src/consumer/handlers/**`, `studio-manager-api/src/cron/tasks/**`, and any modification to `studio-manager-api/src/app.ts` route registration markers or `studio-manager-api/.elykitrc.json` SHALL be produced by the corresponding `elykit` CLI command before any manual edit. Manual edits are permitted only after the generator has produced the initial scaffold.

#### Scenario: New feature requested
- **WHEN** a contributor (human or AI) is asked to add a new feature (e.g. "add a `posts` feature with `title:string:required` and `body:string`")
- **THEN** the contributor MUST run `elykit generate --name posts --fields "title:string:required,body:string"` (or the interactive equivalent) before writing any file under `studio-manager-api/src/features/posts/`

#### Scenario: New relation between two features requested
- **WHEN** a contributor is asked to add a relation (e.g. "let employees work_at companies")
- **THEN** the contributor MUST run `elykit add-relation --name works_at --in employees --out companies` before writing any file under `studio-manager-api/src/relations/works_at/`

#### Scenario: New event type requested
- **WHEN** a contributor is asked to add a new event for an existing feature (e.g. "publish `post.published`")
- **THEN** the contributor MUST run `elykit add-event` (or `ae`) and select the feature, instead of hand-editing `events.ts`

#### Scenario: New consumer requested
- **WHEN** a contributor is asked to consume events for one or more features
- **THEN** the contributor MUST run `elykit add-consumer` (or `ac`) instead of hand-writing `src/consumer/handlers/<feature>-events.handler.ts` or `src/consumer/index.ts`

#### Scenario: New cron task requested
- **WHEN** a contributor is asked to add a scheduled task
- **THEN** the contributor MUST run `elykit add-task` (or `at`) instead of hand-writing `src/cron/tasks/<name>.ts` or modifying `src/cron/index.ts`

#### Scenario: Auth scaffolding requested
- **WHEN** a contributor is asked to add Firebase auth, the `users` feature, email verification, or the auth consumer
- **THEN** the contributor MUST run `elykit add-auth` (or `aa`) instead of hand-writing the auth files

#### Scenario: Post-scaffold edit
- **WHEN** the elykit-generated scaffold for a feature exists and a contributor needs to add business logic (e.g. fill in the body of a service method)
- **THEN** the contributor MAY edit the generated file directly without re-running the generator, provided the edit does not add a new feature, relation, event, consumer handler, or cron task

### Requirement: Repository MUST advertise the elykit-first rule in agent-discoverable locations

The repository SHALL contain documentation files that any AI assistant or new contributor will read on first contact, naming elykit as the mandatory entry point for backend code.

#### Scenario: Repo-root agent file present
- **WHEN** an AI assistant starts a session in the repository root
- **THEN** it SHALL find an `AGENTS.md` file in the repository root that states the elykit-first rule and links to `studio-manager-api/AGENTS.md` for the CLI cheatsheet

#### Scenario: Claude-specific file present
- **WHEN** Claude Code starts a session in the repository root
- **THEN** it SHALL find a `CLAUDE.md` file that contains the same elykit-first rule (either as a direct copy or as a pointer to `AGENTS.md`)

#### Scenario: API-workspace agent file present
- **WHEN** an AI assistant or contributor opens `studio-manager-api/`
- **THEN** it SHALL find an `AGENTS.md` inside that workspace containing the full elykit CLI cheatsheet (one line per command: `init`, `generate`/`g`, `add-event`/`ae`, `add-consumer`/`ac`, `add-task`/`at`, `add-relation`/`ar`, `add-auth`/`aa`) and a "When NOT to hand-write" checklist

#### Scenario: OpenSpec context advertises the rule
- **WHEN** an AI assistant uses any OpenSpec workflow (propose, apply, archive)
- **THEN** the `context:` block in `openspec/config.yaml` SHALL include the elykit-first rule so it is injected into every generated artifact

#### Scenario: README references the skill
- **WHEN** a new contributor opens `studio-manager-api/README.md`
- **THEN** they SHALL find a section that links to the `elykit` Claude skill and the `elykit help` command output as the authoritative CLI reference

### Requirement: Tooling SHALL warn when elykit-owned paths are written without going through the generator

A Claude Code `PreToolUse` hook SHALL fire on `Write` operations targeting elykit-owned paths and emit a non-blocking warning that names the suggested `elykit` command.

#### Scenario: Write to a feature path triggers the warning
- **WHEN** a `Write` tool call targets a path matching `studio-manager-api/src/features/**`, `studio-manager-api/src/relations/**`, `studio-manager-api/src/consumer/handlers/**`, or `studio-manager-api/src/cron/tasks/**`
- **THEN** the hook SHALL emit a warning to stderr that includes the matched path and the suggested `elykit` command, and SHALL NOT block the operation

#### Scenario: Write to app.ts triggers the warning
- **WHEN** a `Write` tool call targets `studio-manager-api/src/app.ts` (full overwrite)
- **THEN** the hook SHALL emit a warning recommending the contributor use `elykit generate` or `elykit add-relation` (which inject into `app.ts` via markers) instead of overwriting the file

#### Scenario: Write to .elykitrc.json triggers the warning
- **WHEN** a `Write` tool call targets `studio-manager-api/.elykitrc.json`
- **THEN** the hook SHALL emit a warning recommending the contributor run the appropriate `elykit` command (which updates `.elykitrc.json` automatically) instead of editing it by hand

#### Scenario: Edit operations are not blocked
- **WHEN** an `Edit` tool call targets any elykit-owned path
- **THEN** the hook SHALL NOT fire (post-scaffold edits are explicitly allowed by the rule above)

#### Scenario: Frontend writes are unaffected
- **WHEN** a `Write` tool call targets any path under `studio-manager-front/**`
- **THEN** the hook SHALL NOT fire (the frontend workspace is out of scope for elykit)

### Requirement: Policy changes SHALL go through OpenSpec

Future changes to the elykit-first policy (e.g. exempting a path, adding a new generator command to the cheatsheet, loosening or tightening enforcement) SHALL be proposed through a new OpenSpec change that amends the `elykit-codegen-workflow` capability spec.

#### Scenario: Adding a new exempt path
- **WHEN** a contributor wants to allow hand-written files in a new directory (e.g. `studio-manager-api/src/lib/`)
- **THEN** they SHALL create an OpenSpec change with a `MODIFIED Requirements` block on `elykit-codegen-workflow` rather than silently editing the hook or the documentation

