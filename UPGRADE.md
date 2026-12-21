# Upgrade to AIHAUS Flow 1.20.0

Use a pinned 1.20.0 source checkout or, after publication, its release package.
The repository keeps its effective queue and its own config, memory, cards and
append-only `.aihaus/history/deliveries.jsonl`. Node.js 22+ and Git are required.

| Installed version | What to verify |
|---|---|
| 1.3.x | Use `.aihaus/REFRESH.md`. Setup retires `INIT.md`, the legacy init tool and marked host wrappers. |
| 1.4.x–1.17.x | Review the router and managed directories against the pinned versions. Setup fills missing memory templates and adds five native markers. |
| 1.18.x | Preserve the active `Task authority: external` marker. Verify that local cards remain available for read-only lookup. |
| 1.19.x | Preserve `.aihaus/config.json`. Native mode gains five `.gitkeep` markers. External mode declares `queue: null` and preserves local history. |

## Preflight and apply

1. Record the installed version and effective tracker, and capture a
   recoverable snapshot of managed paths and project state. Pause task and
   history writers during the switch.
2. Run `node <pinned-1.20.0-source>/pkg/setup.mjs --target . --check --json`
   from the consumer repository root. For a release package, use its
   `aihaus init --target . --check --json` command. Review the proposed changes.
3. Resolve managed-path collisions before applying. Run the same command
   without `--check`. Setup writes the manifest by rename and marks completion
   by writing `.aihaus/VERSION` last.
4. Run the preview again and require `changesRequired: false` and verification
   success. Run `node .aihaus/tools/refresh.mjs --repo . --status --json`
   and check the manifest status and effective tracker. Check task listing
   and validate the ledger if present before resuming writers.

### Managed-path collisions and flow-sync

Setup replaces whole managed directories when they differ or with `--force`.
On version changes it refuses unknown entries inside managed directories
(except the retired package tools `init.mjs` and `graph.mjs`) and locally edited content
occupying a new managed destination, such as a template under `artifacts/`
or `tools/install-manifest.mjs`. It refuses an invalid or foreign manifest
before writing, including with `--force`. Move work you own to a project-owned
location, verify the copy, and preview again. Keep filled checklists and
receipts outside the managed directory.

Before any write, `flow-sync` must compare affected managed paths with the
pinned installed and incoming packages, including local tracked and untracked
files. A clean setup preview can still contain a local edit at a shipped path.
If preservation of extensions or local edits cannot be verified, refuse the
sync before writing and surface the conflict. Use the same review for manual
upgrades. Never use `--force` to resolve a collision.

## Roll back to 1.19.0

1. Pause writers. Save current config, memory, cards, history and filled
   execution documents in a recoverable snapshot. Confirm the effective
   tracker mode from config or legacy authority.
2. Preview and run the pinned 1.19.0 installer against the repository root
   after reviewing managed-path changes. It leaves the 1.20.0
   `.aihaus/manifest.json` and `.aihaus/artifacts/` in place.
3. After `.aihaus/VERSION` reports `1.19.0`, move the generated 1.20.0
   manifest out of the active path so consumers see no stale declaration.
   Keep or archive the obsolete templates after verifying that any filled
   documents are preserved. Native markers can stay.
4. Run the restored refresh and task list before resuming writers. Verify the
   same effective queue in both modes, unchanged config, memory and cards,
   and validate `.aihaus/history/deliveries.jsonl` when present. In external
   mode, confirm that historical file cards remain read-only.
5. If verification fails, keep writers paused and recover from the snapshot,
   retaining the latest project state and history.
