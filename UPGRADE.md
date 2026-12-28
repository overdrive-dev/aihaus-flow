# Upgrade to AIHAUS Flow 1.25.0

Use a pinned 1.25.0 source checkout or, once published, its versioned release
package. Node.js 22+ and Git are required.

## Upgrade from 1.24.0, 1.23.0, 1.22.0, 1.21.0, or 1.20.0

1. Pause writers and snapshot tracked and untracked project state. Record the
   old package ref, tracker mode, and provider. Keep config, local kanban,
   project memory, extensions, history, and filled execution documents.
2. From the consumer Git root, run
   `node <pinned-1.25.0-source>/pkg/setup.mjs --target . --check --json`.
   A release package provides the equivalent `aihaus init --target . --check --json`.
   Compare local files against both pinned versions before applying the upgrade.
   From 1.21.0, 1.22.0, 1.23.0, or 1.24.0, the managed history recognizes every
   shipped file, so unchanged files are replaced without `Local edit` backups;
   real local edits are still preserved.
3. Review preserved local content and resolve any collision before writing.
   Move conflicting content to a project-owned location and verify its bytes.
   Apply by repeating the preview without `--check`. Setup writes the generated
   manifests atomically before `.aihaus/VERSION` at completion.
4. From 1.20.0, review AGENTS.md and the required root CLAUDE.md, which contains only
   `@AGENTS.md`. Setup converts the old import-only marked adapter to this line.
   For a root file with project rules, review the migrated fragments under
   `.claude/aihaus-flow-legacy/` together with AGENTS.md and save
   `.aihaus/backups/icm/CLAUDE.md` with the upgrade snapshot.
   Setup refuses ambiguous imports and untracked Claude rules excluded by Git.
   Migrate those rules manually while preserving their visibility, including
   the exclusions from .gitignore and .git/info/exclude.
5. Rerun the preview and require `changesRequired: false`. Run
   `node .aihaus/tools/icm-verify.mjs --repo . --json` and
   `node .aihaus/tools/refresh.mjs --repo . --status --json`. Verify tracker,
   memory, extensions, task listing, and the ledger if present before resuming.

With native authority, confirm the five kanban directories and markers.
With external authority, preserve the exact configuration or accepted legacy
marker. Existing native cards stay available for read-only lookup and external
task state stays in its tracker. The installation manifest describes these
surfaces and retains the exact aihaus.installation.v1 schema accepted by the
1.20.0 reader. The optional sibling .aihaus/icm-manifest.json records the ICM
guides and the two project-owned areas. New setup accepts installations whose
older version has no sibling manifest.

## Factory v0.2 compatibility

In Factory v0.2 (`1a4147ad`), `inspectFlow` can inspect its known paths with
the sibling `.aihaus/icm-manifest.json` present. Flow keeps the existing paths
for the map, refresh, feature room, roles, contracts, and tools.

Factory v0.2 `flow-sync` accepts the `1.19.0` and `1.20.0` markers. In an
installation marked `1.20.0`, it refuses before writing if the sibling ICM
manifest is present outside its inventory. Use the pinned setup procedure
above for 1.21.0 and 1.22.0. Automated adoption of either version through
`flow-sync` requires a future Factory change. The 1.22.0 read paths for the
map, refresh, feature room, roles, contracts, and tools are unchanged.
1.23.0 also uses the pinned setup procedure; its read paths are unchanged and
the new contract sits beside the others.
1.24.0 also uses the pinned setup procedure; its read paths are unchanged and the new testing contract sits beside the others.
1.25.0 also uses the pinned setup procedure; its read paths and contract inventory are unchanged.

## What 1.25.0 changes

1.25.0 updates five managed contracts and keeps the managed path inventory.
Both manifest schemas, the map, rooms, roles, and tool paths stay unchanged.

- Review and evidence define when verdicts carry over to a clean reanchor.
- Branch rules define admission to the highest-risk delivery class batch.
- Testing defines automatic discovery, inventory checks, and shared queue rules.
- Operational safety requires verified delivery for worktree release.

Managed history recognizes every shipped file from 1.24.0, including
`.aihaus/contracts/testing.md`. An unmodified 1.24.0 upgrade produces no
`Local edit` warnings or backups. Genuine edits to the five changed contracts
are backed up byte for byte under `.aihaus/backups/managed/<hash>/...` with a
`Local edit` warning before replacement. Retain the backups and move any needed
project rules to project-owned files. Do not use `--force` as a workaround or
copy a backup over a managed file. A divergent project-owned testing contract
in a 1.23.0 installation still causes `upgrade collision` (exit 2) before any
write, even with `--force`.

The new rules are normative. Setup does not operate branches, test registries,
test queues, or worktrees in the consumer project.

## What 1.24.0 changes

1.24.0 adds one contract for a lean local test pyramid and aligns the
contracts, rooms, and roles that describe test runs with it. Both manifests
keep their exact schemas, and the map is unchanged.

- Testing: `.aihaus/contracts/testing.md` holds three rules. Local dev tests
  cover only what the diff adds or affects, smallest first, and stop at the
  first failure, with at least one real integrated test on a critical flow.
  Mutation testing runs only for the highest-risk delivery class on an explicit
  request, and negative proof runs only on the new focused test. An
  intermediate integration with no functional conflict and the same tree SHA
  reuses the passing test evidence. A project lacking pre-merge remote CI that
  blocks integration keeps its full regression suite in the local gate.
- `contracts/harness.md`, `contracts/evidence.md`,
  `contracts/adversarial-review.md`, `rooms/bugfix/CONTEXT.md`, and
  `rooms/feature/CONTEXT.md` carry the same rules, and
  `roles/orchestrator.md`, `roles/implementer.md`, `roles/reviewer.md`, and
  `roles/verifier.md` load the contract through their Inputs. The 3/3 review
  on the same candidate SHA, acceptance tests, the verification gate, and
  cleanup are unchanged.
- The managed history now records the 1.23.0 digests, so an upgrade from 1.23.0
  replaces unchanged files without `Local edit` backups.
- Safe refusal: if `.aihaus/contracts/testing.md` already exists with project
  bytes, the preview stops with `upgrade collision` (exit 2) and writes
  nothing, even with `--force`. Move the file to a project-owned location,
  verify its bytes, and run the preview and apply steps again.
- Compatibility for a project that aligned managed files: when an installed
  managed file carries a local edit, the upgrade copies the edited bytes to
  `.aihaus/backups/managed/<hash>/...`, reports `Local edit`, and replaces
  the file with the package text. The three rules ship in the 1.24.0 package,
  so the replacement keeps them. Do not delete the backups, do not use
  `--force` as a workaround, and do not copy a backup back over the managed
  file. Move any remaining project rule to a project-owned location.
- After the upgrade, confirm the contract exists, `icm-verify.mjs` passes, and
  a second preview reports `changesRequired: false`.

## What 1.23.0 changes

1.23.0 adds one contract and points the existing contracts, conventions, and
roles to it. Both manifests keep their exact schemas, and the rooms and the map
are unchanged.

- Branch flow: `.aihaus/contracts/branches.md` holds eleven rules. Card
  branches start from `origin/main`, with two declared exceptions and never
  from `origin/dev`; `dev` stays a preview that never enters a card branch,
  `staging`, or `main`; staging and production batches admit only the cards in
  their manifest under a local gate; migrations are reserved, chained, and run
  in `dev` first; and `dev` is resynchronized only by a normal merge of `main`.
  `contracts/harness.md`, `contracts/ops-safety.md`, and `conventions.md` point
  to it, and `roles/orchestrator.md`, `roles/implementer.md`,
  `roles/reviewer.md`, and `roles/verifier.md` load it through their Inputs.
- The contract is normative only: setup creates no branch, changes no ref, and
  ships no executable batch gate. A project with only `main` keeps starting
  card branches from `origin/main`, and the `dev` and `staging` rules do not
  apply to it.
- Seeded kanban README: an upgrade keeps the existing
  `.aihaus/memory/kanban/README.md`. New native installations receive the
  branch-origin pointer there; existing projects get the rule through the
  managed files and may add the pointer to their own README.
- Safe refusal: if `.aihaus/contracts/branches.md` already exists with project
  bytes, the preview stops with `upgrade collision` (exit 2) and writes
  nothing, even with `--force`. Move the file to a project-owned location,
  verify its bytes, and run the preview and apply steps again.
- `.aihaus/contracts/harness.md` loses three orphaned truncation lines at its
  top. A real local edit to it is still preserved as a `Local edit` backup.
- After the upgrade, confirm the contract exists, `icm-verify.mjs` passes, and
  a second preview reports `changesRequired: false`.

## What 1.22.0 changes

1.22.0 adds two contracts and points the existing contracts, roles, and rooms
to them. Both manifests keep their exact schemas: `.aihaus/manifest.json` keeps
aihaus.installation.v1 and `.aihaus/icm-manifest.json` keeps aihaus.icm.v1.

- Autonomy: `.aihaus/contracts/autonomy.md` holds six permanent autonomy rules.
  `contracts/harness.md`, `contracts/ops-safety.md`, `roles/orchestrator.md`,
  and the three room contexts route owner escalation through it. `dev` and
  `staging` no longer need human approval except for a new cost, a new
  external credential, or a proven production risk; isolation and external
  containment stay mandatory. Production, destructive, and secret-touching
  actions keep explicit human approval and external containment.
- Parallelism: `.aihaus/contracts/parallelism.md` holds the configurable
  defaults for slot replenishment, parallel sessions and their closure, compact
  operational state, parallel release sessions, and the single automatic retry
  for transient `dev` and `staging` failures. `contracts/harness.md` and
  `contracts/ops-safety.md` point to it, and `roles/orchestrator.md`,
  `roles/implementer.md`, `roles/reviewer.md`, and `roles/verifier.md` load
  it through their Inputs.
- Intermediate installs: an installation made from a source checkout between
  1.21.0 and 1.22.0, with the autonomy change or with both changes, upgrades
  through the same pinned preview and apply steps. The managed history
  recognizes their files, so unchanged files are replaced without `Local edit`
  backups.
- Safe refusal: if such an intermediate install has a local edit to
  `.aihaus/contracts/autonomy.md` or `.aihaus/contracts/parallelism.md`, the
  preview stops with `upgrade collision` (exit 2) and writes nothing. Move the
  edited file to a project-owned location, verify its bytes, and run the preview
  and apply steps again.
- After the upgrade, confirm both contracts exist, `icm-verify.mjs` passes, and
  a second preview reports `changesRequired: false`.

## Roll back to 1.24.0

1. Pause writers and snapshot current state. Compare
   `.aihaus/contracts/adversarial-review.md`, `.aihaus/contracts/branches.md`,
   `.aihaus/contracts/evidence.md`, `.aihaus/contracts/ops-safety.md`, and
   `.aihaus/contracts/testing.md` to their official 1.25.0 bytes. Move
   project edits to a project-owned location.
2. Save all five contracts outside their active paths. If any remains, the
   1.24.0 installer rejects it with `upgrade collision` (exit 2) before writing.
   The two versions have the same managed path inventory.
3. Preview and apply the pinned 1.24.0 installer
   (`ff55ced7ee5f0ec56881a590d9c38c6e7cf37ae9`). It restores all five
   contracts from 1.24.0 and preserves both manifest schemas.
4. Verify `.aihaus/VERSION` is 1.24.0, both manifests, ICM verification, tracker
   mode, and a second preview with `changesRequired: false` before resuming.

## Roll back to 1.23.0

1. Pause writers and snapshot current data. Compare
   `.aihaus/contracts/adversarial-review.md`, `.aihaus/contracts/branches.md`,
   `.aihaus/contracts/evidence.md`, `.aihaus/contracts/ops-safety.md`, and
   `.aihaus/contracts/testing.md`, `.aihaus/contracts/harness.md`,
   `.aihaus/rooms/bugfix/CONTEXT.md`, `.aihaus/rooms/feature/CONTEXT.md`,
   `.aihaus/roles/orchestrator.md`, `.aihaus/roles/implementer.md`,
   `.aihaus/roles/reviewer.md`, and `.aihaus/roles/verifier.md` to the pinned
   1.25.0 bytes. Move any project edit to a project-owned location.
2. Save those twelve files outside their active paths. The 1.23.0 installer
   stops before writing with `upgrade collision` (exit 2) if any of the eleven
   changed files remains in place. It keeps a `testing.md` left in place as
   unknown content (`Unknown content preserved`), so move it too. When rolling back
   from 1.24.0, save ten files: the same list excluding `branches.md` and
   `ops-safety.md`, which still match 1.23.0.
3. Preview and apply the pinned 1.23.0 installer. It recreates the eleven
   1.23.0 files (nine from 1.24.0) and leaves no `.aihaus/contracts/testing.md`.
   Keep both manifests in place; their schemas do not change.
4. Verify `.aihaus/VERSION`, both manifests, ICM verification, tracker mode,
   and a second preview with `changesRequired: false` before resuming writers.

## Roll back to 1.22.0

1. Pause writers and snapshot current data. Compare
   `.aihaus/contracts/branches.md`, `.aihaus/contracts/testing.md`,
   `.aihaus/contracts/harness.md`, `.aihaus/contracts/ops-safety.md`,
   `.aihaus/contracts/evidence.md`, `.aihaus/contracts/adversarial-review.md`,
   `.aihaus/conventions.md`, `.aihaus/rooms/bugfix/CONTEXT.md`,
   `.aihaus/rooms/feature/CONTEXT.md`, and the four `.aihaus/roles/` files
   `orchestrator.md`, `implementer.md`, `reviewer.md`, and `verifier.md` to
   the pinned 1.25.0 bytes. Move any project edit to a project-owned location.
2. Save those thirteen files outside their active paths. The 1.22.0 installer
   does not know the 1.23.0 through 1.25.0 digests or versions: if any of the eleven
   changed files is still in place, its preview stops with `upgrade collision`
   (exit 2) and writes nothing. It does not back the files up for you, and it
   keeps a `testing.md` or `branches.md` left in place as unknown content, so
   move it too.
   From an installation still at 1.23.0, compare against the pinned 1.23.0
   bytes and save only the eight files that 1.23.0 changes or adds.
3. Preview and apply the pinned 1.22.0 installer. It recreates the eleven 1.22.0
   files and leaves no `.aihaus/contracts/branches.md` or
   `.aihaus/contracts/testing.md`. Keep both manifests in place; their schemas
   do not change.
4. Verify `.aihaus/VERSION`, both manifests, `icm-verify.mjs`, tracker mode, and
   a second preview with `changesRequired: false` before resuming writers.

To return to 1.21.0, complete the rollback to 1.22.0 first, then follow the
next section.

## Roll back to 1.21.0

1. Pause writers and snapshot current data. Compare
   `.aihaus/contracts/autonomy.md`, `.aihaus/contracts/parallelism.md`,
   `.aihaus/contracts/harness.md`, `.aihaus/contracts/ops-safety.md`, the four
   `.aihaus/roles/` files `orchestrator.md`, `implementer.md`, `reviewer.md`, and
   `verifier.md`, and the three `.aihaus/rooms/*/CONTEXT.md` files to the
   pinned 1.22.0 bytes. Move any project edit to a project-owned location.
2. Save those eleven files outside their active paths. The 1.21.0 installer does
   not know the 1.22.0 digests or the 1.22.0 version: if any of the nine changed
   files is still in place, its preview stops with `upgrade collision` (exit 2)
   and writes nothing. It does not back the files up for you, and it keeps
   `autonomy.md` or `parallelism.md` left in place as unknown content. If you
   skip the rollback to 1.22.0, compare against the pinned 1.25.0 bytes and also
   save `.aihaus/contracts/branches.md`, `.aihaus/contracts/testing.md`,
   `.aihaus/contracts/evidence.md`, `.aihaus/contracts/adversarial-review.md`,
   and `.aihaus/conventions.md`, sixteen files in total.
3. Preview and apply the pinned 1.21.0 installer. It recreates the nine 1.21.0
   files and leaves no `.aihaus/contracts/autonomy.md` or
   `.aihaus/contracts/parallelism.md`. Keep both manifests in place; their
   schemas do not change.
4. Verify `.aihaus/VERSION`, both manifests, `icm-verify.mjs`, tracker mode, and
   a second preview with `changesRequired: false` before resuming writers.

To return to 1.20.0, complete the rollback to 1.21.0 first, then follow the
next section.

## Roll back to 1.20.0

1. Pause writers and snapshot current data. In a disposable copy, compare
   installed package-owned paths to both pinned distributions. Verify that
   local files inside managed directories have a recoverable copy. The old
   installer may refuse an unexpected path or replace a whole managed directory.
2. Keep the compatible .aihaus/manifest.json in place. If the rollback to
   1.21.0 was skipped, save `.aihaus/contracts/autonomy.md`,
   `.aihaus/contracts/branches.md`, `.aihaus/contracts/parallelism.md`, and
   `.aihaus/contracts/testing.md` outside their active paths; 1.20.0 treats all
   four as collisions. Compare the ICM manifest and changed or new tools to the
   reviewed 1.21.0 bytes. Save
   .aihaus/icm-manifest.json, .aihaus/tools/install-manifest.mjs,
   .aihaus/tools/icm-verify.mjs, and .aihaus/tools/evidence-reuse.mjs, if present,
   outside their active paths. The older setup refuses incompatible tool entries.
3. If CLAUDE.md was migrated, restore the exact old CLAUDE.md and its matching
   AGENTS.md from the snapshot after comparing any newer project edits. Archive
   the migration fragments only after preserving any project edits in them.
   If 1.21.0 created the adapter, restore its previous absence from the snapshot.
   Keep project extension and memory paths intact.
4. Preview and apply the pinned 1.20.0 installer. It recreates the 1.20.0
   manifest and leaves the guides outside its managed directories. Verify
   version, queue authority, memory and extensions, card listing and history
   under the restored tools. In external mode also confirm writes to native
   task state are disabled. Repeat the rehearsed steps on the active repository.
5. If verification fails, keep writers paused and restore the snapshot before
   retrying. Compare current project bytes and ledger before resuming writes.

## Earlier releases

For 1.3.x through 1.19.x, capture the existing tracker authority and reconcile
old bootstrap tools, templates, and managed paths during preview. Preserve
unverified legacy artifacts until their ownership is established. Consult
the corresponding pinned release's upgrade instructions for its specific recuo.
