# Contract: ops safety

Classify every operational action as read-only observation, local, CI,
staging/homolog, production, destructive, or secret-touching. Higher risk wins.

Before execution, record exact prechecks, commands, expected evidence, smoke
checks, rollback, stop conditions, credential scope, and containment boundary.
Read-only/local work may proceed when the repository contract covers it.
Staging, production, destructive, or secret-touching actions require explicit
human approval and the appropriate external containment.

P0.2 gives exclusive responsibility to the Tech Lead (`orchestrator`) for
creating and removing task worktrees, branches, and disposable containers. Keep
resources outside the task and unmerged work intact. Check task ownership and
integration before deleting resources, and apply the approval rules above.
Administrative roles such as Scrum Master only close administrative records.

`tools/online-action-gate.mjs` blocks recognized promotion commands (including
`git push` and `gh pr merge`) outside a fresh active flow when a host adapter
invokes it. The orchestrator or designated writer creates
`.aihaus/state/active-flow` with a non-empty flow identifier only after the
required human approval and removes it when the flow ends; empty or stale
(`> 12h`) sentinels are rejected so an uncleaned file does not leave the gate
open indefinitely. It records intent, not approval, so the gate stays advisory.
This tool, hooks, and instruction files are not a sandbox or privilege boundary.
Least-privilege credentials, environment isolation, and provider controls remain
mandatory.
