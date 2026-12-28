# Contract: ops safety

Classify every operational action as read-only observation, local, CI,
staging/homolog, production, destructive, or secret-touching. Higher risk wins.

Before execution, record exact prechecks, commands, expected evidence, smoke
checks, rollback, stop conditions, credential scope, and containment boundary.
Read-only/local work may proceed when the repository contract covers it.
`dev` and `staging` actions require environment isolation and the appropriate
external containment, and no human approval unless they bring a new cost, a new
external credential, or a proven production risk (`autonomy.md`, Rule 4).
Production, destructive, or secret-touching actions require explicit human
approval and the appropriate external containment. The owner's standing
approvals in `autonomy.md` count only within their exact conditions.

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

## Migration and release

In `dev` and `staging` (`parallel_veto`), verify that a standard snapshot is
available, pause briefly, apply, then check health and the applicable digest.
If a check fails, follow the planned simple rollback or fix forward and
recheck health. The standard procedure omits long synthetic rehearsals and
extra encrypted volumes for artifacts without secrets or PII.

The infrastructure Auditor runs in parallel, with no intermediate or
start-of-execution GO. The Auditor issues an immediate `STOP` only for actual
data loss or corruption, actual secret or PII exposure, demonstrated impact on
production or a neighboring service, or an owner-reserved action without prior
approval. Record nonblocking findings in the final receipt. The Auditor's
`STOP` is an operational veto separate from the independent 3/3 gate (technical
review, QA and security). Required human approval and containment still apply.

In `production` (`single_go`), obtain explicit approval from the authority
holder, verify staging and have rollback ready before one consolidated GO.
Apply and perform one final check of health and the applicable digest. Follow
the approved rollback plan if the final check fails.

`autonomy.md` names the authority holder: the PO, RM, SRE, and infrastructure
auditor for a safe additive migration, and the owner for a destructive or
downtime migration. Ship packages and migration scripts through its permanent
restricted path, with the infrastructure Auditor checking each execution.

Consolidate the permission package and the steps to apply, verify, roll back,
and withdraw temporary access before execution. Use
`artifacts/CHECKLIST-EXECUCAO.md` and `artifacts/RECIBO-FINAL.md` as the two
documents for the whole intervention or batch. Keep filled copies outside
`.aihaus/artifacts/` because setup replaces managed directories wholesale.
Use the final receipt for evidence references, notes and P0.2 closeout.

Parallel release sessions and the automatic retry guardrail for transient
failures follow `parallelism.md`.

Card branch origins, migration number reservation and chaining with `dev`
first, the local batch gate without remote CI, and `dev` resynchronization
only by a normal merge of `main` follow `branches.md`. Resetting, force
pushing, or recreating `dev` is destructive and needs an explicit owner
decision.

## Calibrate operational findings

For the consolidated production gate, issue `NO-GO` (`blocked`) only for a new or irreparable critical risk or
for owner-reserved matters / Peneira 2 without the owner's approval. Critical
risks include data loss or corruption, actual exposure of secrets or PII,
a production outage without a ready rollback, or demonstrated impact on
production or neighboring services.

For pre-existing debt that the intervention neither introduced nor worsened,
issue `GO com ressalvas` and let the intervention proceed once the applicable
approval and containment requirements are met. In parallel mode, record the same
findings in the final receipt without waiting for a GO. Add one line per finding:

`Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]`

The literal markers `GO com ressalvas`, `NO-GO`, and
`Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]`
are intentionally retained in the Brazilian Portuguese adapter format for
compatibility. Identify the location using only a path or resource reference.
Keep secret values and PII out of the entire line.

Calibrate severity by environment. In `dev` and `staging`, verify isolation,
no exposure of secrets, no impact on production or critical shared resources,
and a documented rollback. Minor performance or resource differences without
concrete harm go to follow-up. Apply the strictest scrutiny to `production`
and to interventions that affect production or its shared resources.
Assess `staging` as a distinct environment from `dev`. Both keep isolation and
external containment while they settle their own temporary permissions,
rollback, and technical adjustments. Production, destructive, and
secret-touching actions still require explicit human approval and external
containment.

Apply **Delta-Only scope** after the first audit round. Verify closure of
earlier critical blockers and check the adjustment for new critical risk.
Do not open addenda for new noncritical findings on later rounds.

## Worktree release with verified delivery

The orchestrator releases only a clean worktree with no modified or untracked
files. Bind the execution record to the proven candidate SHA and the real
commit that delivered it at the destination. Require current HEAD to match the
proven candidate SHA. Use VCS
proof that the content delivered by that candidate remains present in the tree
of the current destination tip. This applies to a direct merge, squash,
cherry-pick, and temporary integration already delivered. If the tip advances,
revalidate at the current tip. Retain the folder whenever proof is missing or
inconclusive.

Retain the folder for a dirty worktree, divergent HEAD, a reverted cherry-pick
at the destination, the same path with different content, or a terminal record
that omits the candidate. File names and historical patch equivalence alone
do not prove delivery. For detached HEAD, require a local branch retaining the
commit. Retain the folder if there is pending batch membership.

Immediately before removal, recheck HEAD, branch, clean status, and ignored
content that belongs to the project or operator. Retain the folder if any
check changes or ignored content needs preservation. Release removes only the
worktree directory and preserves 100% of branches.
