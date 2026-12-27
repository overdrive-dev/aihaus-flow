# Contract: evidence

Completion claims use `aihaus.evidence.v1` and are validated by
`tools/evidence-validate.mjs`.

The feature room's quick path makes no evidence document: its log record and
result list each command and exit code.

Each acceptance criterion records:

- `criterion`: stable human-readable requirement;
- `status`: `satisfied`, `partial`, or `not_satisfied`;
- `executable`: whether a command can prove it;
- `evidence`: one or more rungs.

Rungs are `written`, `ran`, `verified`, or `blocked`. A passing executable
criterion requires a `ran` or `verified` rung with `source` `tool` or `ci`, a
non-empty `command`, and integer `exit_code: 0`. Self-reported execution is only
`written`, even when it uses stronger language.

A document carries `schema`, `verdict` (`PASS`, `BLOCKED`, or `FAIL`), and the
`acceptance` criteria. Minimal passing example:

```json
{
  "schema": "aihaus.evidence.v1",
  "verdict": "PASS",
  "acceptance": [
    {
      "criterion": "contract tests pass",
      "status": "satisfied",
      "executable": true,
      "evidence": [
        { "rung": "ran", "source": "tool", "command": "node --test", "exit_code": 0 }
      ]
    }
  ]
}
```

A PASS document cannot contain partial/not-satisfied criteria. Missing tooling
must be reported as degraded or blocked, never silently counted as passing.

Every criterion needs at least one evidence entry. A non-executable PASS needs
support that is not `blocked`, with a non-empty `artifact` reference or `detail`
describing the actual review. For example:
`{ "rung": "written", "artifact": "review/approved.png" }`.
Validators check the document contract; source labels and exit codes are not
cryptographic proof. The verifier inspects execution provenance, artifacts, hashes, and coverage,
reusing proven results on the same frozen candidate and rerunning what
reusable evidence does not cover: missing, edge, or insufficient checks.
Reruns use a clean checkout or export of the candidate SHA, not the executor's
working copy; a check that passes only with files outside the commit (beyond
documented setup) or environment another test left behind is a defect to
report, not a degraded check.

A required judgment pass (review or verification) may be an acceptance criterion
whose evidence names its verdict receipt, as an artifact or in `detail`. An
optional `commit` field on the document or a rung is unvalidated metadata: it
does not prove the evidence applies to that commit.

For interventions and batches, use one execution checklist and one final receipt
as described in `ops-safety.md`. Reference all applicable checks, including
independent verdicts and the P0.2 outcome, in the final receipt. Put filled
copies outside `.aihaus/artifacts/` and retain the technical ledger below.

## Test receipts and promotion reuse

The implementer owns the affected tests and static checks, including at least
one real integrated check in isolation for a critical path. For each criterion
record assertions, the exact command, result and exit code, candidate commit
and tree SHAs, sanitized runtime and OS, and SHA-256 of raw logs. Capture
provenance from the actual execution environment. Log hash agreement alone
establishes integrity of bytes and cannot establish provenance or coverage.

Before carrying a proof to a promotion candidate, verify the successful original
execution and its criterion coverage, then prove one of these with Git objects:

- Identical complete tree SHA.
- A mechanical bump restricted to authorized version fields and exact old/new
  values, with every other path, mode and byte unchanged.
- Disjoint deltas from a common base, each parent approved 3/3 at its frozen
  SHA, and a promotion tree equal to their clean union including file modes
  and removals.

Overlap, manual resolution, functional changes, or missing proof require a
focused test of the affected delta. For AIHAUS Flow, `.github/workflows/package-release.yml`
runs the full contract regression at release.

Local dev test scope, mutation bounds, and intermediate integration reuse follow
`testing.md`. A project lacking pre-merge remote CI, AIHAUS Flow included, keeps
its full regression suite in the local gate. That reuse adds no case to the three
above. Log reuse also obeys these limits:

- A missing, incomplete, or other-SHA log is a coverage gap, never evidence.
- Changed content needs new evidence; an older log no longer covers it.
- The receipt lists commands run and logs inspected: exit codes, log hashes, and
  producing SHA and tree SHA.
- Reused evidence covers test proof only. It never replaces judgment, production
  review, human acceptance, or a migration check.

Test evidence reuse stays within the three cases above. Verdict reuse after a
clean reanchor follows `adversarial-review.md` instead.

## Technical delivery history

Every completed delivery requires one receipt in the project-owned, versionable
.aihaus/history/deliveries.jsonl in either tracker mode. The designated writer
appends the receipt before closing the delivery. Setup preserves this file and
leaves it absent until the first append. Each
append-only line uses `aihaus.delivery-history.v1` and includes `recorded_at`
(ISO-8601), `task_id`, `summary`, `sha` (7–40 hex characters), `evidence`
(references to actual checks or artifacts), `rollback`, `tracker_mode`, and
`provider` (null for native or when the external provider comes from an
unstructured legacy marker). Text fields are non-empty single lines without
control or bidirectional characters. The task ID accepts up to 128 characters.
Summary, evidence and rollback accept up to 2,000 characters each. The JSONL
file must be UTF-8, with up to 32 KiB per line and 16 MiB total. Append validates
existing records before adding a new one. Fix validation errors before retrying.

```sh
node .aihaus/tools/history.mjs append --task-id TASK-42 --summary "Validate intake" --sha 0123456 --evidence "node --test (exit 0)" --rollback "Revert 0123456"
node .aihaus/tools/history.mjs list --task-id TASK-42 --json
node .aihaus/tools/history.mjs validate --json
```

Append uses the repository tracker by default. Pass `--tracker-mode` and
`--provider` to describe a delivery recorded under a different tracker.
`validate --file <repo-relative-path>` checks an alternate JSONL file.
If an append is interrupted or reports a lock cleanup warning, verify that no
writer is running and validate the ledger before removing a stale
`deliveries.jsonl.lock`. Recover any incomplete final record while preserving
earlier records. Before retrying, run
`node .aihaus/tools/history.mjs list --task-id <id> --json` and check whether
the intended receipt is already present. Retry only if it is absent.
Acceptance, reviewer receipts and proof follow the evidence contract above.
Keep credential values out of the record.

## Completing a file task

Use checked, unique `- [x] criterion text` items in `## Acceptance`. In
`## Evidence`, include `Artifact: evidence/task-result.json`, relative to the
Git root. The JSON must use `aihaus.evidence.v1`, pass the validator, declare
`PASS`, and cover exactly those criterion texts without extras or duplicates.
Resolve questions and draft-rule gaps before moving to `done`.

`review` may contain blocked or failed results for discussion; `done` cannot.
An existing task must acquire valid evidence before its next move to `done`;
the tool does not rewrite historical task files automatically.
