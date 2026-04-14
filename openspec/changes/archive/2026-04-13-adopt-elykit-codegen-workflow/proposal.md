## Why

We are starting a new project (`studio-manager`) whose backend (`studio-manager-api`) is built on the **elykit** framework — an opinionated ElysiaJS/Bun code generator that scaffolds features, relations, events, consumers, and cron tasks with consistent structure, error handling, logging, and security conventions. Hand-written code drifts from these conventions and silently misses the boilerplate elykit injects (request-ID context, security headers, sanitizers, event publishing, schema migrations, app.ts injection markers, `.elykitrc.json` registry). To keep the project coherent and to make every future contribution (human or AI) follow the same conventions, **all backend code must originate from the elykit CLI first**, with hand edits only after the generator has produced the scaffold.

## What Changes

- Document elykit as the **mandatory** code-entry path for the API: any new feature, relation, event, consumer, cron task, or auth scaffold must be created via `elykit <command>` before any manual edits.
- Add a project-root `AGENTS.md` (and a symlinked / mirrored `CLAUDE.md`) that codifies this workflow and points contributors to the elykit skill (`~/.claude/skills/elykit/SKILL.md`) and the framework's `AI_CONTEXT.md`.
- Add a `studio-manager-api/AGENTS.md` that lists the exact elykit commands to use for each kind of change, with a "When NOT to hand-write" checklist.
- Add a Claude Code **PreToolUse hook** in `.claude/settings.json` that warns when `Write`/`Edit` targets a path that elykit owns (e.g. `studio-manager-api/src/features/*`, `src/relations/*`, `src/consumer/handlers/*`, `src/cron/tasks/*`, `src/app.ts` injection markers) without an accompanying CLI invocation in the recent session.
- Update `openspec/config.yaml` `context:` block so future OpenSpec proposals inherit the "elykit-first" rule.
- Add a short developer-facing README section in `studio-manager-api/README.md` linking to the elykit skill and listing the CLI cheatsheet.
- **Non-goal**: Modifying the elykit framework source itself, or changing any existing generated code in `studio-manager-api/src/`.

## Capabilities

### New Capabilities
- `elykit-codegen-workflow`: Defines the policy and tooling that route all backend code creation through the elykit CLI, including documentation surfaces (AGENTS.md, CLAUDE.md, README), the OpenSpec project context, and the Claude Code guard hook.

### Modified Capabilities
<!-- None — this is a greenfield policy capability. No existing specs are being changed. -->

## Impact

- **Affected files**:
  - New: `AGENTS.md`, `CLAUDE.md`, `studio-manager-api/AGENTS.md`, `.claude/settings.json` (or addition to existing), `.claude/hooks/elykit-guard.sh`.
  - Modified: `openspec/config.yaml` (context block), `studio-manager-api/README.md` (CLI cheatsheet section).
- **Affected workflows**: Every future code-creation request in this repo. Contributors and AI assistants must run `elykit generate|add-event|add-consumer|add-task|add-relation|add-auth` before writing any new file under `studio-manager-api/src/features/`, `src/relations/`, `src/consumer/handlers/`, or `src/cron/tasks/`.
- **Dependencies**: Requires the global `elykit` CLI (already installed at `/Users/folivif/.bun/bin/elykit`) and the `elykit` Claude skill (already present at `~/.claude/skills/elykit/SKILL.md`).
- **No runtime impact**: This change introduces only documentation, configuration, and a non-blocking warning hook. No application code paths change.
- **Out of scope**: The `studio-manager-front` (Vite/React) workspace — elykit only governs the API.
