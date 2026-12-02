# Conventions

- Durable facts, rules, decisions, and procedures are versioned Markdown. Keep
  each page distilled to current truth rather than chronological session logs:
  replace superseded rules in place (Git history preserves the timeline), retire
  expired one-off exceptions, and split overgrown runbooks (>250 lines) into
  focused topic pages under `.aihaus/memory/project/` indexed in `README.md`.
- `.aihaus/state/` and caches are generated, ignored, and safely rebuildable.
- A task's status is its kanban folder, unless an accepted external tracker is the
  task authority (`Task authority: external` in `decisions.md` or `procedures.md`
  deactivates `tools/task.mjs` writes and empty kanban directories); do not
  duplicate status in frontmatter.
- One active implementation task owns one worktree, branch, and reviewable change.
  Backend, frontend, migrations, and tests for the same outcome stay together;
  unrelated outcomes use separate worktrees. When full-suite cost justifies
  batching, an authorized orchestrator may integrate multiple individually
  reviewed commits in a batch PR after proving patch equivalence.
- Coordination-only parent tasks do not own a product diff. Their independently
  deliverable child tasks each receive their own worktree.
- The kanban in a worktree is a branch-local snapshot, not a globally synchronized
  queue. One designated orchestrator or intake worktree owns task ingestion and
  status transitions.
- One writer owns each shared memory file or task transition at a time.
- Parallel writers must own disjoint file sets; shared files merge sequentially.
- Business-visible ambiguity that a reasonable reading resolves is an assumed
  decision: record it on the task and continue (harness, Working style). A
  missing business rule that materially changes the outcome is a rule gap: ask
  once and record the answer.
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
  roles/, rooms/, contracts/, tools/) are replaced on upgrade. Project routes,
  assignments, and runbooks belong in `.aihaus/memory/project/`.
- Procedure text in seeded memory READMEs (`memory/kanban/README.md`,
  `memory/project/README.md`) may date from an earlier version; where it
  conflicts with a package-owned file, the package-owned file wins. Accepted
  project decisions keep their authority under `contracts/harness.md`.

Passages adapted from Ponytail (MIT) carry their notice in `THIRD-PARTY-NOTICES.md`.
