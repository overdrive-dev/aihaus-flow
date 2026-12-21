# Greenfield — Build Mode

1. Initialize Git and choose a pinned AIHAUS Flow package. Run the installer with `--check --json` from the target repo first, then apply the reviewed plan.
2. Keep one root AGENTS.md as L0. Where Claude needs a root adapter, use the single line `@AGENTS.md`. Start from MAP, choose the relevant room and use the role's Inputs, Process, and Outputs.
3. Choose one queue authority. Use the native file kanban by default or set external authority in project-owned `.aihaus/config.json`. Put project rules and procedures in current project memory and local additions in `.aihaus/extensions/`.
4. Verify with `node .aihaus/tools/icm-verify.mjs --repo . --json`, run refresh status and do a Cold Walk Test. Commit the reviewed repository-local installation and verify the same behavior in a clean clone.
