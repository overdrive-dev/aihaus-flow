# Conventions

- Durable facts, rules, decisions, and procedures are versioned Markdown. Keep
  each page distilled to current truth rather than chronological session logs:
  replace superseded rules in place (Git history preserves the timeline), retire
  expired one-off exceptions, and split overgrown runbooks (>250 lines) into
  focused topic pages under `.aihaus/memory/project/` indexed in `README.md`.
- `.aihaus/state/` and caches are generated, ignored, and safely rebuildable.
- `.aihaus/config.json` is optional and project-owned. An explicit `task_tracker`
  (or `gestor_tarefas`) takes precedence over the legacy `Task authority: external`
  marker and the native default. In native mode the folder determines task
  status. In external mode the external tracker owns status. Avoid duplicate status.
- `.aihaus/history/deliveries.jsonl` is versionable, project-owned delivery
  history. Append with `tools/history.mjs`; keep earlier lines intact and store
  acceptance evidence separately under `contracts/evidence.md`.
- One active implementation task owns one worktree, branch, and reviewable change.
  Backend, frontend, migrations, and tests for the same outcome stay together;
  unrelated outcomes use separate worktrees. When full-suite cost justifies
  batching, an authorized orchestrator may integrate multiple individually
  reviewed commits in a batch PR after proving patch equivalence.
- Card branches follow `contracts/branches.md`: they start from `origin/main`,
  never from `dev`, and `dev` never enters a card branch, `staging`, or `main`.
  Patch equivalence proves that a batched commit belongs to its card; it opens
  no exception to the batch manifest.
- Coordination-only parent tasks do not own a product diff. Their independently
  deliverable child tasks each receive their own worktree.
- The kanban in a worktree is a branch-local snapshot, not a globally synchronized
  queue. One designated orchestrator or intake worktree owns task ingestion and
  status transitions.
- One writer owns each shared memory file or task transition at a time.
- Parallel writers must own disjoint file sets; shared files merge sequentially.
- A minor, reversible ambiguity with a reasonable reading outside Peneira 2
  is an assumed decision: record it on the task and continue (harness, Working
  style). A missing business rule that materially changes the outcome is a rule
  gap. Route material gaps through Peneira 1 or Peneira 2 and record the
  decision before affected work begins or resumes.
- Technical mechanics follow repository conventions without option menus.
- Code changes take the first option that fully works: skip what nobody asked
  for and name it in the report; reuse what the repository already has, the
  way the surrounding code uses it; then the standard library or platform; then
  an installed dependency, never a new one for a few lines; only then the least
  new code that stays readable. Finish every caller, test, fixture, and export
  the change reaches. A vague request gets the smallest version that does its
  core job; between options of equal size, pick the one correct on edge cases.
- Add no abstraction, wrapper, type conversion, option, config, or code for
  later that the task does not need; keep values in the form the platform
  returns. Comments explain only the why that the code cannot show. Deletion
  beats addition, and the repository's layers and interfaces stay. Never trade
  away, even in moved or merged code, validation at trust
  boundaries, error handling that prevents data loss, security, accessibility,
  calibration that physical hardware needs, or anything requested.
- A shortcut with a known limit carries a `shortcut: <the limit>, <when to
  upgrade>` comment.
- Claims cite `path:line`; executable claims also carry command and exit code.
- Production safety comes from external containment and least privilege, not
  from prompts, rooms, or hooks.
- Managed instruction-file edits use bounded markers and preserve user text.
- Package-owned files (MAP.md, conventions.md, REFRESH.md, THIRD-PARTY-NOTICES.md,
  roles/, rooms/, contracts/, tools/, guides/, artifacts/) are package-managed.
  Upgrade proven package content and preserve unknown/project-owned files. Project routes,
  assignments, and runbooks belong in `.aihaus/memory/project/`; local extensions
  belong in `.aihaus/extensions/`. Both areas are project-owned.
- Procedure text in seeded memory READMEs (`memory/kanban/README.md`,
  `memory/project/README.md`) may date from an earlier version; where it
  conflicts with a package-owned file, the package-owned file wins. Accepted
  project decisions keep their authority under `contracts/harness.md`.

Passages adapted from Ponytail (MIT) carry their notice in `THIRD-PARTY-NOTICES.md`.
