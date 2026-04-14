## 1. Repo-root agent documentation

- [x] 1.1 Create `AGENTS.md` at the repository root stating the elykit-first rule, naming the API workspace as the governed area, and pointing to `studio-manager-api/AGENTS.md` for the CLI cheatsheet
- [x] 1.2 Create `CLAUDE.md` at the repository root containing the same rule (or a one-line `@AGENTS.md` reference if the Claude Code version supports imports — otherwise duplicate the content)
- [x] 1.3 Verify both files render correctly when previewed (markdown well-formed, links resolve)

## 2. API-workspace cheatsheet

- [x] 2.1 Create `studio-manager-api/AGENTS.md` containing the elykit-first rule, the full CLI cheatsheet (one row per command: `init`, `generate`/`g`, `add-event`/`ae`, `add-consumer`/`ac`, `add-task`/`at`, `add-relation`/`ar`, `add-auth`/`aa`), the typical flag examples for each, and a "When NOT to hand-write" checklist enumerating the elykit-owned paths
- [x] 2.2 In the same file, add a short "Post-scaffold edits" section clarifying what edits ARE allowed without re-running the generator (filling in service method bodies, controller business logic, etc.)
- [x] 2.3 Add a "See also" footer linking to the elykit Claude skill (`~/.claude/skills/elykit/SKILL.md`) and to `elykit help` as the authoritative CLI reference

## 3. README cheatsheet section

- [x] 3.1 Read the existing `studio-manager-api/README.md`
- [x] 3.2 Append a "Code generation (elykit)" section that lists the most common commands with one-line descriptions and links to `AGENTS.md` for the full reference

## 4. OpenSpec project context

- [x] 4.1 Edit `openspec/config.yaml` to populate the `context:` block with: tech stack (Bun, ElysiaJS, SurrealDB, MinIO, Iggy, PASETO, Pino), the elykit-first rule, the list of elykit-owned paths, and a one-line "always run `elykit help` if unsure which command to use"
- [x] 4.2 Verify the YAML parses (`openspec status` runs without error)

## 5. Claude Code guard hook

- [x] 5.1 Create `.claude/hooks/elykit-guard.sh` — a shell script that reads the JSON tool-call payload from stdin, checks whether `tool_name` is `Write` and `tool_input.file_path` matches any elykit-owned glob (`studio-manager-api/src/features/**`, `src/relations/**`, `src/consumer/handlers/**`, `src/cron/tasks/**`, `src/app.ts`, or `.elykitrc.json`), and on match emits a non-blocking warning to stderr that names the suggested `elykit` command for that path
- [x] 5.2 Make the hook script executable (`chmod +x .claude/hooks/elykit-guard.sh`)
- [x] 5.3 Read existing `.claude/settings.json` if present (or create it) and register the hook under `hooks.PreToolUse` with a matcher for `Write` only (not `Edit`)
- [x] 5.4 Smoke-test: in a throwaway session, attempt a `Write` to `studio-manager-api/src/features/orders/types.ts` and confirm the warning fires with the suggested `elykit generate --name orders ...` command, and that the operation is NOT blocked
- [x] 5.5 Smoke-test the negative case: confirm a `Write` to `studio-manager-front/src/foo.tsx` does NOT trigger the warning
- [x] 5.6 Smoke-test the negative case: confirm an `Edit` to `studio-manager-api/src/features/users/service.ts` does NOT trigger the warning

## 6. Validate and archive

- [x] 6.1 Run `openspec validate adopt-elykit-codegen-workflow` and resolve any errors
- [x] 6.2 Run `openspec status --change adopt-elykit-codegen-workflow` and confirm all artifacts are `done`
- [ ] 6.3 After human review and merge, run `/opsx:archive adopt-elykit-codegen-workflow` to promote the spec into `openspec/specs/elykit-codegen-workflow/`
