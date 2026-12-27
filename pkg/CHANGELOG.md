# Changelog

## 1.25.0 - Delivery and test flow

- Define when three independent verdicts carry over to a clean reanchor or a
  disjoint batch, with fresh review whenever proof is incomplete.
- Admit manifest-backed batches of three to five deliveries of the highest-risk
  delivery class and isolate migrations and explicitly isolated deliveries.
- Document automatic test discovery, protected queue precedence, starvation
  prevention, and cancellation of queued jobs for a superseded SHA.
- Require verified delivery at the current destination tip before a worktree
  is released and preserve all branches.
- Record all managed digests from 1.24.0 for clean upgrades. The release
  updates five existing contracts and adds no managed paths.

## 1.24.0 - Lean local tests

- Add `.aihaus/contracts/testing.md` with three rules for a lean local test
  pyramid: local dev tests cover only what the diff adds or affects, newest and
  smallest first, stop at the first failure through the test runner's fail-fast
  option, and include at least one real integrated test on a critical flow;
  mutation testing runs only for the highest-risk delivery class on an explicit
  request, as one consolidated run, and negative proof runs only on the new
  focused test; an intermediate integration with no functional conflict and
  the same tree SHA reuses the passing test evidence. A project lacking
  pre-merge remote CI that blocks integration keeps its full regression suite
  in the local verification gate.
- The contract only adds restrictions; where two rules differ, the stricter
  rule prevails. The 3/3 review on the same candidate SHA, acceptance tests,
  the verification gate, and cleanup are unchanged.
- Harness runs only the deterministic checks that reusable evidence does not
  cover and keeps the full suite after all packets when no pre-merge remote CI
  blocks integration. Evidence and adversarial review treat a missing,
  incomplete, or other-SHA log as a coverage gap and record the logs they
  inspect. The bugfix and feature rooms carry the same test order, and the
  orchestrator, implementer, reviewer, and verifier load the contract through
  their Inputs.
- The managed history now records the 1.23.0 digests, so an upgrade from 1.23.0
  replaces unchanged files without `Local edit` backups.
- Compatibility for a project that aligned managed files: a local edit is kept
  in `.aihaus/backups/managed/<hash>/...` with a `Local edit` warning and the
  file is replaced by the package text, which already carries the three rules.
  A local `.aihaus/contracts/testing.md` stops the upgrade with
  `upgrade collision` (exit 2) before any write, even with `--force`.
- Rollback to 1.23.0 moves ten files aside first: the new contract and the nine
  changed contracts, rooms, and roles listed in `UPGRADE.md`.

## 1.23.0 - Branch flow

- Add `.aihaus/contracts/branches.md` with eleven rules for the branch flow:
  every card branch starts from `origin/main`, with two declared exceptions (a
  dependent card starts from the branch of the card it depends on, and a fix to
  a staging batch starts from `origin/staging`) and never from `origin/dev`;
  `dev` stays a preview that never enters a card branch, `staging`, or `main`
  by merge, rebase, or "Update branch"; conflicts with `dev` are resolved on a
  temporary integration branch; staging and production batches admit only the
  cards in their manifest; a local batch gate fails on commits or content
  outside the manifest, including cherry-picked and squashed work, and never
  runs as remote CI; migration numbers are reserved and chained against
  `main`, `staging`, and `dev`, and a card with a migration runs in `dev`
  first; `dev` runs lean checks while the full suite and the independent 3/3
  review stay on the staging batch; `dev` is resynchronized only by a normal
  merge of `main`, and resetting, force pushing, or recreating it needs an
  explicit owner decision; another human contributor's work stays untouched
  until an authorized staging batch; and work in progress is not redone.
- The contract is normative only. The package ships no executable batch gate
  and does not change how task worktrees are created.
- Harness and ops-safety point to the contract, `conventions.md` and the seeded
  kanban README record the branch origin, and the orchestrator, implementer,
  reviewer, and verifier load it through their Inputs. Gates, approvals, and
  containment are unchanged.
- Remove three orphaned truncation lines from the top of
  `.aihaus/contracts/harness.md`; the contract now starts with its title.
- Migration: both manifest schemas are unchanged. Projects with only `main`
  keep starting card branches from `origin/main`. Upgrades do not rewrite the
  seeded `.aihaus/memory/kanban/README.md`; existing projects receive the rule
  through the managed files. A local `.aihaus/contracts/branches.md` stops the
  upgrade with a safe `upgrade collision` (exit 2, nothing written): move it
  aside and run the upgrade again. To roll back to 1.22.0, first move the eight
  files that 1.23.0 changes or adds; a changed file left in place makes the
  1.22.0 installer stop with the same safe collision. See the
  [upgrade and rollback guide](https://github.com/overdrive-dev/aihaus-flow/blob/main/UPGRADE.md).

## 1.22.0 - Autonomy and parallelism

- Add `.aihaus/contracts/autonomy.md` with six permanent autonomy rules: a
  one-time restricted deploy and migration path checked by the infrastructure
  auditor; safe additive migrations (new table, optional column, concurrent
  index, RLS on an unused table) approved by the PO, RM, SRE, and
  infrastructure auditor with a staging run, a prior snapshot,
  `lock_timeout <= 5s` and `statement_timeout <= 8s`; low-risk, fully
  reversible operational permissions; autonomous `dev` and `staging`; an owner
  escalation filter limited to money, real production data, customer
  communication, medium or high security risk, and strategic priority; and
  owner-prefixed cards (configurable, default `VIC:`) that pass technical gates
  without human acceptance.
- The orchestrator loads the contract through its Inputs; harness, ops-safety,
  and the rooms point to it. `dev` and `staging` keep isolation and external
  containment. Production, destructive, and secret-touching actions keep
  explicit human approval and external containment.
- Add `.aihaus/contracts/parallelism.md`: a zero-token slot replenishment
  watcher with a configurable floor and no cap on agents or sessions; a failed
  pipeline stage notifies the owner of its front; a refinement pre-buffer of
  isolated sessions; no artificial session limit, with each isolated session
  closed in the same turn as its outcome while keeping its history; a compact
  active operational state whose periodic keys overwrite earlier values, while
  delivery history and receipts stay append-only; `staging` and `production`
  release sessions in parallel; and at most one automatic retry for a transient
  `Test` or `Build` failure in `dev` or `staging`, never for a deploy, a
  migration, or `production` without a diagnosis. All defaults live in one
  table and are configurable within their valid ranges.
- Harness and ops-safety point to the contract, and the orchestrator,
  implementer, reviewer, and verifier load it through their Inputs. Gates,
  approvals, and containment are unchanged.
- Migration: both manifest schemas are unchanged. The managed history records
  the 1.21.0 files and the files of the autonomy and parallelism changes, so
  upgrading 1.21.0 or an intermediate install of either change creates no false
  `Local edit` backups. An intermediate install with a local edit to
  `.aihaus/contracts/autonomy.md` or `.aihaus/contracts/parallelism.md` stops
  with a safe `upgrade collision` (exit 2, nothing written): move the edited
  file aside and run the upgrade again. To roll back to 1.21.0, first move the
  eleven files that 1.22.0 changes or adds; a changed file left in place makes
  the 1.21.0 installer stop with the same safe collision. See the
  [upgrade and rollback guide](https://github.com/overdrive-dev/aihaus-flow/blob/main/UPGRADE.md).

## 1.21.0 - ICM integrity

- Ship four ICM guides and validate layer budgets, role contracts, and the reference graph.
- Preserve project-owned extensions, memory, unknown files, and third-party skills.
- Migrate the Claude entry point with a reversible backup and bind reusable proofs to Git trees.

## 1.20.0 - 2026-12-20

- Scale infrastructure checks by environment. `dev` and `staging` use standard
  snapshots and a parallel Auditor veto for concrete risks. Production uses
  verified staging, ready rollback, one consolidated GO and one final check.
- Keep one execution checklist and one final receipt per intervention. Store
  completed copies outside the managed directory and retain the delivery ledger.
- Generate a deterministic installation manifest and install the five queue
  markers in native mode. External mode preserves historical local records.
- Advance clean cards independently in one PR per destination and round. Park
  blockers after two hours and reanchor returning cards on the destination HEAD.
- Migration: retain severity calibration, the independent 3/3 gate, Delta-Only
  reviews, eligible Cycle 3+ waivers, P0.2 ownership and `Backlog sugerido`.
  Preflight managed-path collisions and see the
  [upgrade and rollback guide](https://github.com/overdrive-dev/aihaus-flow/blob/main/UPGRADE.md).

## 1.19.0 - 2026-12-14

- Select the native or external task queue in project-owned `.aihaus/config.json`
  using `task_tracker` or its alias `gestor_tarefas`. An explicit selection
  takes precedence over the legacy `Task authority: external` marker. Without
  either, the native file kanban is the default. In external mode, existing
  Markdown tasks remain available for read-only lookup.
- Record append-only technical deliveries with `history.mjs` in
  `.aihaus/history/deliveries.jsonl` in either mode.
- Refine tasks in read-only mode before opening a worktree. The two decision
  gates (2 Peneiras) send blocking product decisions to Product and blocking
  risk or authority decisions to the Owner. Anti-Chute pauses the affected
  work and routes unexpected material questions back to the applicable gate.
- Tech Lead and Dev are aliases for `orchestrator` and `implementer`.
  P0.2 reserves task resource creation and cleanup for the Tech Lead.
- Task tools deliberately reject cards with more than one hard link
  (decision `dec-20261214-aihaus-flow-v8-hardlinks-po`). Commands including
  `question` and `answer` exit with code 2 before reading or changing the
  card. Single-link cards continue to work.
- See the [v1.19.0 compatibility and rollback notes](https://github.com/overdrive-dev/aihaus-flow/blob/main/docs/v1.19.0-compatibility.md)
  for upgrades from 1.17.x or 1.18.x, rollback to v1.18.0, and the
  six-environment compatibility matrix.

## 1.18.0 - 2026-12-02

Field-scale speed, Windows/worktree resilience, and external-tracker enforcement.

- `refresh.mjs` caches directory containment checks, reads candidate files in
  bounded parallel batches, and resolves provenance commits through a single
  `git cat-file --batch-check` call instead of per-token Git spawns.
- `refresh.mjs --status` includes the cited `(source)` on each `stale claim:`
  line, scopes inline review commits to their own claim blocks instead of
  turning sibling page-level claims ambiguous, ignores glob wildcards in cited
  paths, excludes `.p8` key files, and keeps `.env.example`/`.sample`/`.template`
  plus application code files naming `token` or `password` discoverable.
- The harness context check no longer rebuilds `discovery.json` during routine
  code tasks or disposable worktrees; rebuild it only when initializing or
  synthesizing project memory under `REFRESH.md`.
- `setup.mjs` compares UTF-8 package surfaces across CRLF/LF checkouts without
  false `wouldRefresh`/`would-update` diffs, preserves host-file line endings
  when updating managed blocks, and warns in `instructionWarnings` when Git
  ignore rules exclude an installed host skill from clones and worktrees.
- Recording `Task authority: external` in `memory/project/decisions.md` or
  `procedures.md` stops `setup.mjs` from recreating or requiring empty
  `memory/kanban/*` directories and makes `task.mjs` reject write commands so
  agents cannot create shadow file tasks.
- `online-action-gate.mjs` classifies `gh pr merge` as an online promotion and
  rejects empty or stale (`> 12h`) `.aihaus/state/active-flow` sentinels.
- Contracts and conventions cover read-only shell-less reviewers backed by
  verified candidate logs, receipt validity across patch-equivalent rebases or
  cherry-pick batches with mechanical release commits, one-line mechanical
  post-review fixes, and memory compaction/topic-page hygiene.
- Migration: `refresh.mjs --status` stale-claim lines now include `(source)`
  when present; `online-action-gate.mjs` rejects `.aihaus/state/active-flow`
  files older than 12 hours or empty, and blocks `gh pr merge` outside a fresh
  active flow; `Task authority: external` disables `task.mjs` write commands
  (omit that line to keep file-kanban writes active).
- Project memory templates are unchanged.

## 1.17.0 - 2026-11-12

Less to read at task start.

- `refresh.mjs --status` lists conflicts and warnings before memory gaps and
  stale claims, at most five of each with a remaining-item count. Conflict
  lines name the sources and values that disagree. The harness requests JSON
  only when this task depends on an item the summary names or cuts short.
- Migration: the text of `--status` without `--json` gained conflict and warning
  lines; `--status --json` is unchanged. Apply and dry-run output is unchanged.
- Project memory templates are unchanged.

## 1.16.0 - 2026-11-11

Less setup before a small code change.

- The feature room's quick path leaves one log record in `memory/kanban/done/`
  via `task.mjs log` for covered, low-risk mechanical edits, without acceptance
  criteria, evidence documents, status moves, or planning artifacts. The log
  record and result list changed files, commands and exit codes, assumed
  decisions, and skipped work. With an accepted external tracker, log it where
  that decision says. The context check still applies; existing tasks keep
  their completion gates.
  Auth, payments, destructive actions, schema migrations, secrets, and
  production work never qualify. Edits that stop qualifying create a task and
  follow the full Path; behavior changes still need a judgment pass.
- `refresh.mjs --status` prints packet and memory readiness, source/conflict/
  warning counts, and bounded lists of memory gaps and stale claims. The
  harness and router start with this summary and request JSON details when
  relevant. Apply and dry-run text output is unchanged.
- `scope-check.mjs`, `task.mjs`, `evidence-validate.mjs`, and
  `online-action-gate.mjs` accept `--help` or `-h` as the only argument and
  include usage in argument errors.
- `task.mjs` and `evidence-validate.mjs` now reject unknown options and extra
  arguments they previously ignored.
- Ponytail's full MIT notice moves from `conventions.md` into the installed,
  package-owned `THIRD-PARTY-NOTICES.md`, preserving both adaptations' attribution.
- Migration: the quick path uses one `task.mjs log` record in
  `memory/kanban/done/` instead of a full task with acceptance criteria,
  status moves, and evidence JSON. To keep full tasks, record an accepted
  project rule requiring a full task for every change. The text of `--status`
  without `--json` changed; `--status --json` is unchanged.
- Project memory templates are unchanged.

## 1.15.0 - 2026-11-04

Assumed decisions are written down, not a stop.

- The agent no longer stops to confirm its assumed decisions. It records on
  the task each decision assumed on an ambiguous requirement that changes
  behavior users or callers can observe, including ambiguities a spec review
  reports as unlisted, and continues. Technical mechanics are not listed.
- Every judgment pass's brief includes the list. The reviewer checks each
  decision against the request and reports one that contradicts it, or that
  needs the owner, as a finding (`adversarial-review.md`).
- The result reports the list so the user can overturn any decision.
- Ambiguity that no reasonable reading resolves, or that needs owner
  authority, is still a business-rule question, and the task stops for it.
  `conventions.md` now separates the two cases.
- The end-to-end stop list loses "an unconfirmed assumed decision".
- README, architecture, and provenance follow.
- Migration: `Assumed decisions: accept.` is no longer needed and has no
  effect. To review the assumptions before any code is written, ask for that
  in the request.
- Project memory templates are unchanged.

## 1.14.0 - 2026-11-04

No execution modes: the agent chooses how to work, and the guarantees stay.

- The harness drops Execution modes (`pure`, `normal`, `workflow`, `auto`)
  and `Default mode:`. A Working style section lets the agent choose how to
  carry out each request: alone, with a planner and executors, in parallel, or
  through a host workflow engine. It stays within the request, the room,
  Assignments (including a recorded `Delegation:` policy and concurrency
  limits), Autonomy, and `ops-safety.md`.
- These rules apply to every request:
  - A behavior change gets a judgment pass in a separate context; a covered,
    low-risk mechanical edit on the quick path needs none. Only the user's
    request skips a required pass, and the result is reported as unreviewed.
  - Decisions assumed on ambiguous requirements that change behavior users or
    callers can observe are listed and confirmed before implementation or
    dispatch. Technical mechanics are not listed. `Assumed decisions: accept.`
    still works for one request.
  - A spec that drives executors is reviewed before dispatch (at most two
    cycles), the full suite runs after the packets (one rework), and a final
    judgment pass reviews the candidate.
  - Review fixes run in a fresh context, and cycles count across runs.
  - A task runs end to end and stops only at the listed exits.
- Dropped: the host-run choreography (when to use a host workflow engine, one
  host run per mode sequence) and the README ultracode notes. The agent decides
  how to use host options.
- MAP, router, orchestrator and planner roles, adversarial review, README,
  architecture, and provenance follow.
- Migration: `Default mode:` lines in Assignments no longer have an effect;
  delete them. `Default mode: delegation.` becomes the recorded `Delegation:`
  policy, which still applies. A `Mode: ...` line in a request reads as a plain
  instruction: `Mode: pure.` means work alone without review, reported as
  unreviewed. To fix how work runs for a project, record a `Delegation:` policy
  in Assignments; for one request, say it in the request.
- Project memory templates are unchanged.

## 1.13.0 - 2026-11-04

Claude Code reads AGENTS.md directly; four more rules adapted from Ponytail.

- Setup no longer writes CLAUDE.md by default. Claude Code v2.1.281 and later
  reads AGENTS.md itself when the repository has no CLAUDE.md,
  .claude/CLAUDE.md, or CLAUDE.local.md; `adapters["CLAUDE.md"]` reports
  `not-needed`.
- When the repository has one of those files, Claude reads it instead of
  AGENTS.md, so setup keeps or creates the managed `@AGENTS.md` import in
  CLAUDE.md, as before.
- Without a root CLAUDE.md, Claude also reads subdirectory AGENTS.md files in
  their native scope.
- `conventions.md` adds four rules adapted from Ponytail: a vague request gets
  the smallest version that does its core job; between options of equal size,
  pick the one correct on edge cases; no wrapper or type conversion, and values
  stay in the form the platform returns; comments explain only the why that the
  code cannot show.
- README states the Claude Code v2.1.281 requirement and the CLAUDE.md rule in
  What setup changes, and adds a troubleshooting entry for Claude ignoring the
  router.
- Migration: on update, a CLAUDE.md that holds only the aihaus block is removed
  (`--check` reports `would-remove`), and Claude reads AGENTS.md directly. A
  CLAUDE.md with your own text keeps its import. Sessions that cannot read
  AGENTS.md (Claude Code before v2.1.281, or the built-in AGENTS.md plugin
  turned off) need a CLAUDE.md with your own `@AGENTS.md` line; setup keeps it.
- Project memory templates are unchanged.

## 1.12.0 - 2026-11-03

Reuse-first change ladder, adapted from Ponytail.

- `conventions.md` gives code changes a ladder: skip what nobody asked for and
  name it; reuse what the repository has; then the standard library or
  platform; then an installed dependency, never a new one for a few lines; only
  then the least new code that stays readable. Changes finish every caller,
  test, fixture, and export they reach, add no speculative abstraction or
  option, and never trade away validation at trust boundaries, error handling
  that prevents data loss, security, accessibility, calibration that physical
  hardware needs, or anything requested.
- A shortcut with a known limit carries a `shortcut: <the limit>, <when to
  upgrade>` comment; the review complexity lens treats it as a decision unless
  the expected load crosses it.
- The adversarial-review complexity lens lists what it looks for: dead code,
  unused options, speculative features, rewrites of existing helpers or
  platform features, new dependencies for a few lines, one-implementation
  abstractions, and near-copies.
- Implementer reports name what was skipped or left unchecked.
- README credits Ponytail (MIT); aihaus does not install it, and
  `/ponytail-review` does not replace the verdict receipt.
- `pkg/LICENSE` and the installed `conventions.md` carry Ponytail's full MIT
  notice.
- Migration: package-owned conventions, roles, and contracts are replaced on
  update, so the ladder applies to every code change. To keep a different
  rule, state it in repository instructions or an accepted project rule, which
  rank above package guidance.
- Project memory templates are unchanged.

## 1.11.0 - 2026-10-23

One run per task under host workflow engines.

- Confirmation stops only for a non-empty assumed-decisions list; the README
  now matches the harness. Include ambiguities the spec review reports as
  unlisted. Only the user's answer to the list confirms it; a general go-ahead
  does not.
- A request may accept assumed decisions in advance with
  `Assumed decisions: accept.` for that request only, never as a recorded
  default or by inference. Record the decisions on the task, include them in
  the final judgment pass's brief, and report them with the result.
- A standing host opt-in counts as asking for a host run. A host run never
  selects or changes the mode; its script carries the orchestrator's written
  assignment and the mode's sequence, gates, and limits within project
  concurrency limits. When a host run is used, run a mode's consecutive steps
  in one host run; in `normal`, it starts after the session's own
  implementation and covers the judgment pass, review fixes, and rechecks.
  Without a host engine, follow the same sequence directly. End a host run
  early only for an unconfirmed assumed decision, a business-rule question, a
  reached limit, a pause under `roles/orchestrator.md` step 8 or
  `ops-safety.md`, a step that outlasts the host's agent limits, or before the
  first remote write.
- In `normal`, the session writes the change in its own turns, even under a
  standing host opt-in; read-only helpers, the judgment pass, and review fixes
  may run in fresh agents. In `pure`, it uses no host run, fork, or subagent;
  if a request also asks for one, it names the conflict and follows the mode.
- Agents that inherit the author's conversation are not a separate context;
  a fresh agent on the committed candidate SHA is, even in the same host run.
  An agent that inherits the session's model fills only roles whose profile
  model is the session's.
- Continuing the author by message or fork counts as resuming; review fixes
  need a fresh context. A fix and its recheck may run in one host run. A spec
  amended after its review, by anyone, needs a new spec review within the same
  cycle limit. Spec and fix cycles count across runs against their limits;
  the session passes them into each run, the designated writer records each
  new cycle, and past a limit the affected work pauses until the user directs
  otherwise.
- The router says delegated agents retain their assigned roles and select no
  mode.
- README documents CLI executor and reviewer hosting: process-written exit
  codes, no verdict from a stopped or timed-out call, bounded polling,
  background-shell results for longer steps, and the hosting agent's commit
  handoff for Windows linked worktrees. Host notes cover standing opt-ins,
  inherited conversation and model, disabling forks, and per-prompt runs.
- Migration: Under a standing host opt-in, `normal` no longer delegates
  implementation to host-run agents; request `Mode: workflow.` to delegate.
  A standing host opt-in now counts as asking for a host run; to keep host
  runs per request, turn the opt-in off and ask per prompt.
- Project memory templates are unchanged.

## 1.10.0 - 2026-10-14

Automatic execution mode: `auto` is the default.

- Without a requested or recorded mode, `auto` applies instead of the
  delegation policy. Before starting, the agent selects the mode and states it
  with its reason in one line, then proceeds; the user may switch it, and the
  task records the reason. A request that changes no repository file needs no
  mode; one coherent outcome selects `normal`; two or more independent
  outcomes with disjoint files select `workflow`; when unsure, `normal`.
  `auto` never selects `pure`.
- `Default mode: delegation.` keeps the project's delegation policy. Projects
  that record a `Delegation:` policy and no `Default mode:` move to `auto` on
  update unless they record it.
- A profile named alone in a request keeps the default mode. Once the mode is
  set, the agent never switches modes on its own.
- The router, orchestrator role, architecture doc, and README follow. The
  README session defaults use `Default mode: auto.`, the modes table gains an
  `auto` row, and an example shows the one-line announcement.
- Project memory templates are unchanged.

## 1.9.0 - 2026-10-13

Execution modes: choose per request how a task is executed.

- The harness gains Execution modes: `pure`, `normal`, and `workflow`. A
  request may name its mode, optionally with a profile; otherwise the default
  mode recorded in Assignments applies, and without either the delegation
  policy applies unchanged. The agent never switches modes on its own, may
  recommend one in a single line, and records the mode and profile on the task.
- `pure`: the user-facing session works alone and reports the result as
  unreviewed, naming each required pass it skipped; evidence, Autonomy, and
  ops-safety still apply, and a skipped pass satisfies no Autonomy condition.
  `normal`: the session implements, then the profile's reviewer (or one the
  user names) runs the judgment pass, preferably from another model family.
  `workflow`: a judgment pass reviews the planner's spec before dispatch (at
  most two cycles), executors implement its packets in parallel, and the full
  suite (one rework) precedes the final judgment pass.
- In `normal` and `workflow`, the user confirms the decisions assumed on
  ambiguous requirements that change behavior before implementation. Review
  fixes run in a fresh context, never by resuming the authoring session.
  Executors are dispatched directly; a host multi-agent workflow engine runs
  only when the user asks.
- The read-only planner returns the `workflow` spec, and the orchestrator
  saves it. The spec splits work into packets with disjoint owned files and
  gives, per criterion, the root cause at `path:line`, the exact behavior, a
  case table for rules over open inputs, and the tests to add, plus an
  "Assumed decisions" list.
- Adversarial review gains a Spec review section; a plan or spec verdict
  receipt binds to the spec's path and revision (commit SHA or content hash).
- The router, MAP, orchestrator role, and architecture doc point to the modes.
- README documents the modes with request examples. The session defaults add
  `Default mode: normal.` and keep only concurrency limits, since a default
  mode replaces the delegation line. A `luna` profile pairs an Opus planner, a
  Codex Sol reviewer, and Codex Luna executors at max, with the Codex Windows
  sandbox note (`spawn EPERM`). Executor rows dispatch directly instead of
  through a multi-agent workflow.
- Project memory templates are unchanged.

## 1.8.0 - 2026-10-09

Review integrity and delegation fixes from field feedback.

- Judgment passes: when an executor wrote the candidate, the orchestrator
  assigns each required pass, and the executor's own review, even through a
  subagent, is a self-check that never satisfies a required pass; an authoring
  session that is not a delegated executor may start the separate context
  itself. The recheck assignment lists every earlier finding fixed on the task,
  across all rounds, and the recheck reruns their reproductions. A finding is
  dismissed as not applicable only with a recorded command or `path:line`
  showing the candidate cannot reach the required state; absence from current
  data suffices only for a historical state the candidate cannot recreate.
  Reviews gain a capacity lens (worst-case input against time, memory, and
  token limits, including downstream stages when volume rises).
- Evidence: reruns use a clean checkout or export of the candidate SHA; a check
  that passes only with files outside the commit (beyond documented setup) or
  leftover environment is a defect, not a degraded check. The verifier role
  runs its checks the same way.
- Delegation briefs carry the base or candidate SHA and any other source by path
  and revision; other local copies do not replace them. For rules over open
  inputs, the brief gives a decision rule and case table, not example lists.
- Orchestrator: a failed status read is unknown and never triggers action; a
  fix that opens a new case in the same logic counts toward the retry limit,
  then the affected work pauses; for a rule over open inputs the last allowed
  cycle runs from a brief rewritten as a decision rule and case table, not
  another patch.
- Implementers turn reviewer reproductions that can run as tests into
  regression tests that fail before the fix.
- README's Autonomy example notes per-permission conditions such as an
  integration window when merging deploys.
- Project memory templates are unchanged.

## 1.7.0 - 2026-10-09

Replace pasted orchestrator prompts with package guidance plus project data.

- The router adopts a default role and profile for the user-facing session when
  accepted project Assignments define them; without them, each task still gets
  one room and one primary role. Orchestration starts and resumes through the
  orchestrator role.
- The orchestrator role carries the start/resume loop: reread context and
  reconcile integrated work, group by outcome, brief and monitor executors,
  review each delivery, integrate only under explicit authorization (otherwise
  stop before the first remote write), pause on blockers, and promote verified
  findings.
- Planning is an optional read-only assignment that returns to the
  orchestrator, not another coordination level.
- The harness gains a Delegation section with executor preflight and
  profile-based model selection; unavailable requirements are reported, never
  silently substituted.
- MAP points to project Assignments (profiles, default session role) and
  Autonomy, checked before any integration, including solo work.
- Verdict receipts record the requested model and, when the host exposes it,
  the resolved model and settings.
- README documents illustrative profiles, the default-session setting, Autonomy,
  model naming, and a fallback resume prompt. Project memory templates are
  unchanged; installs without these sections retain per-task role selection
  without acquiring session defaults or integration permissions.

## 1.6.1 - 2026-10-09

Fixes from an independent audit of 1.6.0.

- Setup refuses to rewrite AGENTS.md, CLAUDE.md, or .gitignore when the file is
  not UTF-8 text instead of silently corrupting it, writes `.aihaus/VERSION`
  last, and reports a missing `--target` as a normal error.
- evidence-validate, scope-check, and online-action-gate no longer exit 0 without
  checking when invoked through a symlinked or junctioned path.
- `scope-check --base <ref>` also checks committed changes, so committed
  out-of-scope files fail the handoff check.
- task.mjs keeps titles on one line, reads identity fields only from
  frontmatter, files questions under the real `## Business-rule gaps` heading,
  tolerates status folders lost in a clone, accepts BOM-prefixed evidence and
  non-ASCII titles, and replaces task files atomically through a private temp
  file (never writing through a hard link). The discovery packet is replaced
  the same way.
- evidence.md documents the required evidence JSON, including the rung `source`.
- online-action-gate recognizes newline, subshell, git global-option, and
  `flyctl` forms; the host-specific `.claude/_state` sentinel is gone, and
  ops-safety.md defines `.aihaus/state/active-flow`. Vendor deploy families of
  the retired hook list are recorded as intentionally dropped.
- Package-owned files take precedence over procedure text in memory READMEs
  seeded by earlier versions.
- Removed the deprecated `aihaus setup` alias and `.aihaus/tools/init.mjs`
  stub announced in 1.4.0; use `aihaus init` and `.aihaus/tools/refresh.mjs`.
- Discovery no longer reads a Maven parent as the project identity or reports
  aihaus host-skill folders as project layout.

## 1.6.0 - 2026-10-08

- Define two coordination levels: orchestrators assign outcomes and executors
  perform them; the written assignment carries the route, next recipients on
  pass/rework/blocked, and the escalation owner. No distributor agent.
- Keep project-specific assignments in project memory (`procedures.md`,
  "Assignments"); package-owned files stay replaceable on upgrade.
- Bind judgment passes to a candidate SHA, run them in a separate context,
  and record verdict receipts; a recheck never approves unrelated changes.
- Let an accepted decision name an external tracker as task authority; the
  file kanban is then inactive even though setup recreates its folders.
- Add an upgrade runbook for customized installs covering `wouldRefresh`,
  `wouldRemove`, and `.aihaus/INIT.md` removal.
- The root router now sends project-specific detail to `.aihaus/memory/project/`
  instead of rooms, which upgrades replace.

## 1.5.0 - 2026-09-05

- Require a context check before substantive work and on resumption, with
  scoped memory retrieval, source verification, and durable task references.
- Track memory review provenance per claim, including worktree content hashes;
  recognize root and dot-prefixed sources and flag missing/ambiguous reviews.
- Keep blank/unresolved-only memory, line-ending changes, missing application
  files, and escaping paths from creating false readiness.
- Share AGENTS.md instructions through Claude's native import and report Codex
  root instruction overrides separately from refresh-skill availability.
- Preflight installation conflicts and required directories before writes;
  reject malformed/duplicate managed markers while preserving user content.
- Require complete PASS evidence for done tasks, reject vacuous evidence, handle
  CRLF task answers, and include rename origins/type changes in scope checks.

## 1.4.0 - 2026-07-29

- Renamed the installer command from `aihaus setup` to `aihaus init`;
  `aihaus setup` remains a deprecated alias for one release window.
- Renamed the memory bootstrap surface: `.aihaus/tools/init.mjs` became
  `.aihaus/tools/refresh.mjs`, `.aihaus/INIT.md` became `.aihaus/REFRESH.md`,
  and the host skills `aih-init` became `aih-refresh` (`/aih-refresh`,
  `$aih-refresh`). A deprecated `init.mjs` forwarding stub is kept for one
  release window.
- Upgrades retire the old `.aihaus/INIT.md` and aihaus-marked `aih-init` host
  skills; unmarked user-owned skills are preserved. (Correction: `.aihaus/INIT.md`
  is removed whenever it exists, customized or not.)
- Status mode now reports advisory `memoryGaps` (template memory pages with
  cataloged candidate sources) and `staleClaims` (cited sources changed or
  missing since the page's newest cited review commit); both are read-only and
  only inform an agent-proposed refresh.
- When synthesis is blocked in a fresh repository, REFRESH.md now offers a
  scope interview whose owner answers are written to a root PROJECT-BRIEF.md
  as the authoritative source, then discovery is rerun.
- The router now suggests checking refresh status before substantive work and
  proposing a memory refresh when gaps or stale claims are reported.

## 1.3.0 - 2026-07-22

- Removed the retired graph runtime, Ollama/embedding support, release
  workflows, wrappers, installers, and tests.
- Made setup remove known repository-local graph binaries and generated SQLite
  artifacts during upgrades while preserving Markdown memory and file kanban.
- Added optional external task identifiers with case-insensitive deduplication
  across every kanban status.
- Defined one-task-per-worktree ownership and branch-local kanban snapshots.
- Rejected forward task transitions with placeholder acceptance, missing scope,
  or missing review evidence, without rewriting existing tasks.
- Made scope checks preserve Unicode paths and include deleted files reported
  by Git.

## 1.2.0 - 2026-07-15

- Added thin repository-local `aih-init` skills for Claude Code and Codex while
  keeping the Node bootstrap as the provider-neutral source of truth.
- Added structured host-capability and collision reporting. Updates refresh
  only aihaus-marked host skills and preserve user-owned files at the same path.
- Added evidence-readiness gates so empty repositories keep their memory
  templates and cannot be reported initialized from aihaus-generated adapters.
- Made `aihaus setup` content-aware: unchanged reruns are no-ops, `--check`
  previews changes without writing, and `--force` repairs package-owned files
  while still preserving project memory and user-owned adapter collisions.
- Rejected hard-linked managed files so setup cannot mutate an inode shared
  with a path outside the repository.

## 1.1.0 - 2026-07-15

- Added an offline, provider-neutral project bootstrap with deterministic
  discovery, dry-run and status modes, source provenance, secret-path
  exclusion, conflict reporting, and an agent-driven synthesis contract for
  canonical project memory.

## 1.0.0 - 2026-07-15

Breaking refactor from the Claude-specific workflow harness to a portable,
repository-local package.

- Added a thin OKF-style Map, three rooms, six roles, and four contracts.
- Added typed Markdown project memory and a folder-authoritative file kanban.
- Added a local-only idempotent Node installer that preserves project content.
- Added structured preflight, source provenance, package ownership,
  preservation, verification, warning, and cleanup reporting to the installer.
- Added an agent-install lab scenario and hardened guidance against host skill
  installers, global clones, silent unpinned installs, and vague overwrite
  claims.
- Added the `aihaus setup` CLI, npm-compatible GitHub Release tarball,
  release provenance manifest and checksum, and an end-to-end release-package
  smoke test with no visible source clone.
- Added deterministic evidence, path, online-action, and task tools.
- Removed the archived plugin/marketplace preview, specialist prompt swarm,
  global Claude hooks/settings pipeline, SQLite kanban, Notion core,
  manifest/status bureaucracy, and their migration fixtures.
