# Maintain ICM integrity

| Boundary | Owns |
|---|---|
| ICM | Context budgets, routes, roles, and contracts |
| MCP and scripts | Deterministic tools and checks that consume no model tokens |
| Factory or harness runtime | Concurrency, isolation, worktrees, and parallel agents |

Verify after changes to routing or contracts. Repeat the Cold Walk Test when behavior drifts. Treat prior logs as historical evidence. Change the one normative source for each rule.

For flow-sync or a manual update, pin the old and incoming packages, review preflight changes and local edits, snapshot first, and rerun verification after apply. The generated `.aihaus/manifest.json` declares the installation along with optional ICM ownership metadata. Queue authority stays in project configuration. Preserve `.aihaus/extensions/`, `.aihaus/memory/project/`, task state, and history. Resolve unsafe collisions before writing. Keep third-party skills in `.agents/skills/` and user skills in `~/.agents/skills/`. Update only repository-local adapters with established package ownership.
