# Upgrade to AIHAUS Flow 1.21.0

Use a pinned 1.21.0 source checkout or, once published, its versioned release
package. Node.js 22+ and Git are required.

## Upgrade from 1.20.0

1. Pause writers and snapshot tracked and untracked project state. Record the
   old package ref, tracker mode, and provider. Keep config, local kanban,
   project memory, extensions, history, and filled execution documents.
2. From the consumer Git root, run
   `node <pinned-1.21.0-source>/pkg/setup.mjs --target . --check --json`.
   A release package provides the equivalent `aihaus init --target . --check --json`.
   Compare local files against both pinned versions before applying the upgrade.
3. Review preserved local content and resolve any collision before writing.
   Move conflicting content to a project-owned location and verify its bytes.
   Apply by repeating the preview without `--check`. Setup writes the generated
   manifests atomically before `.aihaus/VERSION` at completion.
4. Review AGENTS.md and the required root CLAUDE.md, which contains only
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
above for 1.21.0. Automated adoption of 1.21.0 through `flow-sync` requires
a future Factory change.

## Autonomy contract (unreleased)

This unreleased change keeps the package version at 1.21.0. It adds
`.aihaus/contracts/autonomy.md` with six permanent autonomy rules and updates
`contracts/harness.md`, `contracts/ops-safety.md`, `roles/orchestrator.md`, and
the three room contexts to route owner escalation through it. `dev` and
`staging` no longer need human approval except for a new cost, a new external
credential, or a proven production risk; isolation and external containment stay
mandatory. Production, destructive, and secret-touching actions keep explicit
human approval and external containment.

- Compatibility: `.aihaus/manifest.json` keeps the exact aihaus.installation.v1
  schema and `.aihaus/icm-manifest.json` keeps the exact aihaus.icm.v1 schema.
  The Factory v0.2 read paths for the map, refresh, feature room, roles,
  contracts, and tools are unchanged. The Factory v0.2 `flow-sync` limit above
  still applies; use the pinned setup procedure.
- Upgrade from 1.21.0: run the pinned preview and apply steps above. The managed
  history recognizes every file shipped in 1.21.0, so unchanged files are
  replaced without `Local edit` backups; real local edits are still preserved.
  Confirm `.aihaus/contracts/autonomy.md` exists, `icm-verify.mjs` passes, and a
  second preview reports `changesRequired: false`.

## Parallelism contract (unreleased)

This unreleased change also keeps the package version at 1.21.0. It adds
`.aihaus/contracts/parallelism.md`, which holds the configurable defaults for
slot replenishment, parallel sessions and their closure, compact operational
state, parallel release sessions, and the single automatic retry for transient
`dev` and `staging` failures. It adds a pointer to `contracts/harness.md` and
`contracts/ops-safety.md` and an input row to `roles/orchestrator.md`,
`roles/implementer.md`, `roles/reviewer.md`, and `roles/verifier.md`.

- Compatibility: no schema changes. Both manifests keep their exact schemas,
  and the Factory v0.2 read paths are unchanged. The Factory v0.2 `flow-sync`
  limit above still applies; use the pinned setup procedure.
- Upgrade from 1.21.0 or from an installation with the autonomy contract: run
  the pinned preview and apply steps above. The managed history recognizes the
  files of both, so unchanged files are replaced without `Local edit` backups.
  Confirm `.aihaus/contracts/parallelism.md` exists, `icm-verify.mjs` passes,
  and a second preview reports `changesRequired: false`.

### Roll back to 1.21.0

1. Pause writers and snapshot current data. Compare
   `.aihaus/contracts/autonomy.md`, `.aihaus/contracts/parallelism.md`,
   `.aihaus/contracts/harness.md`, `.aihaus/contracts/ops-safety.md`, the four
   `.aihaus/roles/` files `orchestrator.md`, `implementer.md`, `reviewer.md`, and
   `verifier.md`, and the three `.aihaus/rooms/*/CONTEXT.md` files to the
   reviewed candidate bytes. Move any project edit to a project-owned location.
2. Save those eleven files outside their active paths. The 1.21.0 installer does
   not know the candidate digests: it would back up the nine changed files as
   local edits and keep `autonomy.md` and `parallelism.md` as unknown content.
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
   1.21.0 was skipped, save `.aihaus/contracts/autonomy.md` and
   `.aihaus/contracts/parallelism.md` outside their active paths; 1.20.0 treats
   both as collisions. Compare the ICM
   manifest and changed or new tools to the reviewed 1.21.0 bytes. Save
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
