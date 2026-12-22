# Room: feature

Use the Two Reads Rule: read this room, then the selected role. Follow only
the applicable Inputs to contract sections and open named task sources as needed.

Start with the [implementer](../../roles/implementer.md).
Escalate per the [orchestrator](../../roles/orchestrator.md) autonomy Inputs.

## Load

- `memory/project/business-rules.md`
- task acceptance criteria and relevant decisions
- [verifier](../../roles/verifier.md) for evidence and [reviewer](../../roles/reviewer.md) for adversarial review before completion (skip both on the quick path)

## Path

1. State the outcome and Given/When/Then criteria.
2. Record business-rule gaps in the task or accepted external tracker.
3. Identify affected callers, tests, and owned files.
4. Establish a failing acceptance check and verify the smallest fix.
5. Seek independent review for consequential changes.
6. Promote durable rules and reusable knowledge.

Quick path: for a covered, low-risk, mechanical edit, make the change without
acceptance criteria, an evidence document, status moves, or planning artifacts,
unless an accepted project rule requires a full task for every change. Run the
checks that cover the edit, then log it with one call:
`node .aihaus/tools/task.mjs log --title <what changed> --text <changed files; each command with its exit code; assumed decisions; what was skipped>`.
Report the same in the result. A delegated executor returns that text to the
task writer instead of logging it. With an accepted external tracker, log it where that decision says. An edit that turns out not to be covered, low-risk, and
mechanical leaves the quick path: create the task and follow the Path. Auth,
payments, destructive actions, schema migrations, secrets, and production work
never qualify as quick.
