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
   Compare local files against both pinned versions before flow-sync or manual apply.
3. Review preserved local content and resolve any collision before writing.
   Move conflicting content to a project-owned location and verify its bytes.
   Apply by repeating the preview without `--check`. Setup writes the generated
   manifest and then `.aihaus/VERSION` at completion.
4. Review AGENTS.md and the one-line CLAUDE.md adapter if present. Migrated
   Claude fragments live in `.claude/aihaus-flow-legacy/`; track and review them
   together with AGENTS.md. The exact old root file is held in
   `.aihaus/backups/icm/CLAUDE.md`. Save that backup with the upgrade snapshot.
   Stop for manual migration when imports have ambiguous precedence.
5. Rerun the preview and require `changesRequired: false`. Run
   `node .aihaus/tools/icm-verify.mjs --repo . --json` and
   `node .aihaus/tools/refresh.mjs --repo . --status --json`. Verify tracker,
   memory, extensions, task listing, and the ledger if present before resuming.

With native authority, confirm the five kanban directories and markers.
With external authority, preserve the exact configuration or accepted legacy
marker. Existing native cards stay available for read-only lookup and external
task state stays in its tracker. The installation manifest describes these
surfaces and can be read with or without ICM metadata in 1.21.0.

## Roll back to 1.20.0

1. Pause writers and snapshot current data. In a disposable copy, compare
   installed package-owned paths to both pinned distributions. Verify that
   local files inside managed directories have a recoverable copy. The old
   installer may refuse an unexpected path or replace a whole managed directory.
2. Compare the active 1.21.0 manifest and both changed/new tools against their
   exact expected bytes from the reviewed installation and affected package.
   Move `.aihaus/manifest.json`, `.aihaus/tools/install-manifest.mjs`, and
   `.aihaus/tools/icm-verify.mjs` outside the active paths, keeping the originals
   in the snapshot. If present, also move the 1.21.0 reuse tool
   `.aihaus/tools/evidence-reuse.mjs`. The 1.20.0 reader requires the older
   manifest shape and setup refuses new or incompatible tool entries.
3. If CLAUDE.md was migrated, restore the exact old CLAUDE.md and its matching
   AGENTS.md from the snapshot after comparing any newer project edits. Archive
   the migration fragments only after preserving any project edits in them.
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
