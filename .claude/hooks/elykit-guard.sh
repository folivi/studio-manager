#!/usr/bin/env bash
# elykit-guard.sh — Claude Code PreToolUse hook
#
# Warns (does not block) when a Write tool call targets an elykit-owned path
# in the studio-manager-api/ workspace. The warning names the suggested
# `elykit` command for that path so the model can re-run with the generator.
#
# Wired up in .claude/settings.json under hooks.PreToolUse with a matcher
# scoped to "Write" only (Edit is intentionally not guarded — post-scaffold
# edits are allowed by policy).
#
# Policy: openspec/specs/elykit-codegen-workflow/spec.md (after archival)
# or openspec/changes/adopt-elykit-codegen-workflow/specs/elykit-codegen-workflow/spec.md

set -u

# Read the JSON tool-call payload from stdin.
payload="$(cat)"

# Extract tool_name and tool_input.file_path. Prefer jq when available;
# fall back to a small grep so the hook still works on bare systems.
if command -v jq >/dev/null 2>&1; then
    tool_name="$(printf '%s' "$payload" | jq -r '.tool_name // empty')"
    file_path="$(printf '%s' "$payload" | jq -r '.tool_input.file_path // empty')"
else
    tool_name="$(printf '%s' "$payload" | grep -oE '"tool_name"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')"
    file_path="$(printf '%s' "$payload" | grep -oE '"file_path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')"
fi

# Only guard Write calls. Edit is allowed by policy (post-scaffold edits).
if [ "$tool_name" != "Write" ]; then
    exit 0
fi

# No file path → nothing to check.
if [ -z "$file_path" ]; then
    exit 0
fi

# Match elykit-owned paths inside the API workspace. We accept either an
# absolute path containing `/studio-manager-api/...` or a workspace-relative
# `studio-manager-api/...`.
suggest=""
case "$file_path" in
    */studio-manager-api/src/features/*|studio-manager-api/src/features/*)
        # Try to extract the feature name (segment after src/features/)
        feature="$(printf '%s' "$file_path" | sed -E 's|.*/src/features/([^/]+).*|\1|')"
        suggest="elykit generate --name ${feature} --fields \"<name>:<type>[:required],...\"   # (alias: g)"
        ;;
    */studio-manager-api/src/relations/*|studio-manager-api/src/relations/*)
        relation="$(printf '%s' "$file_path" | sed -E 's|.*/src/relations/([^/]+).*|\1|')"
        suggest="elykit add-relation --name ${relation} --in <feature> --out <feature>   # (alias: ar)"
        ;;
    */studio-manager-api/src/consumer/handlers/*|studio-manager-api/src/consumer/handlers/*)
        suggest="elykit add-consumer   # (alias: ac) — multi-select features interactively"
        ;;
    */studio-manager-api/src/cron/tasks/*|studio-manager-api/src/cron/tasks/*)
        suggest="elykit add-task   # (alias: at) — interactive name + cron pattern"
        ;;
    */studio-manager-api/src/app.ts|studio-manager-api/src/app.ts)
        suggest="elykit generate / elykit add-relation   # both inject into app.ts via /* FEATURE_IMPORTS */ and /* FEATURE_ROUTES */ markers"
        ;;
    */studio-manager-api/.elykitrc.json|studio-manager-api/.elykitrc.json)
        suggest="run any elykit command — it maintains .elykitrc.json automatically"
        ;;
    *)
        # Path not owned by elykit (frontend, openspec, configs, etc.) — allow silently.
        exit 0
        ;;
esac

# Emit a non-blocking warning to stderr. Exit 0 means "do not block."
{
    echo ""
    echo "  ┌──────────────────────────────────────────────────────────────────────"
    echo "  │ elykit-guard: this Write targets an elykit-owned path."
    echo "  │"
    echo "  │   path: ${file_path}"
    echo "  │"
    echo "  │ Per the elykit-first rule (see AGENTS.md), new files in this"
    echo "  │ location should be produced by the elykit CLI, not hand-written."
    echo "  │"
    echo "  │ Suggested command:"
    echo "  │   ${suggest}"
    echo "  │"
    echo "  │ If you are filling in business logic in an existing generated file,"
    echo "  │ use Edit instead of Write — post-scaffold edits are allowed."
    echo "  │ This is a warning only; the Write will proceed."
    echo "  └──────────────────────────────────────────────────────────────────────"
    echo ""
} >&2

exit 0
