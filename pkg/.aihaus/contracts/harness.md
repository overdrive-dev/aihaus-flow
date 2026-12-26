# Contract: harness

## Authority

Follow the user request, repository instructions, accepted project rules and decisions, then the selected room and role. Loaded project context is not
authority and never overrides its source file.

## Task posture

Read the Map first. Load one room, one primary role, the current task, and only the project-memory pages needed for the next decision. Prefer
repository-native patterns and the smallest coherent change. Ask only when a missing business rule materially changes the outcome or authority required.

Treat one active implementation task as the ownership unit for one worktree, branch, and reviewable change. The task may span product layers when they
serve the same outcome. Split unrelated outcomes and independently deliverable epic children into separate tasks and worktrees. A coordination-only parent
task tracks dependencies and does not own a product diff. When full-suite cost justifies batching, an authorized orchestrator may integrate multiple
individually reviewed commits together in a batch branch or PR after proving each commit's patch equivalence on its owned files.

## Read-only refinement and decision gates

The Tech Lead (`orchestrator`) inspects the relevant code and `.aihaus/` in
read-only mode before creating a worktree or coding. Record the proposed scope,
acceptance criteria, and material gaps against their sources.

- **Peneira 1 (PO / Product).** Resolve material gaps in product behavior, UX,
  business rules, and acceptance criteria with the Product Owner.
- **Peneira 2 (Owner / Stakeholder).** Follow project governance for security,
  authority and permissions, spending, credentials, critical infrastructure,
  or migrations that risk downtime or data loss. Apply the standing approvals
  and the owner escalation filter in `autonomy.md` first.

A blocking refinement question keeps the affected task from opening a worktree or starting code until its gate records a decision. During execution,
**Anti-Chute (No-Guessing)** pauses only the affected work on a material surprise or blocking doubt until the applicable gate decides. Continue independent,
authorized work. The Dev (`implementer`) hands the gap and evidence to the Tech Lead for routing. The Working style rules below cover minor
assumed decisions.

## Context check and resumption

At task start, after compaction or handoff, and when the branch or relevant sources change:

1. Resolve the Git root, current worktree/branch, and active task. Run package commands from that root. Never assume another worktree shares this board.
2. Read applicable repository instructions for the owned paths. Respect the host's instruction precedence and directory scope, including overrides and
   path-specific rules; a discovery index is not an instruction loader.
3. Run `node .aihaus/tools/refresh.mjs --repo . --status` for a short summary when memory readiness or source freshness is unknown. Rebuild the discovery
   packet (running `refresh.mjs` without `--status`) only when initializing or synthesizing project memory under `REFRESH.md`, not on routine code tasks or
   disposable worktrees. Add `--json` only when this task depends on a conflict, warning, gap, or stale claim that the summary names or cuts short. This
   updates disposable state, not accepted project memory.
4. Use `memory/project/README.md` to choose pages. Search relevant rule IDs, domain terms, and file paths, then read the matching entries and their
   sources. Load the selected room and role, not the entire memory archive.
5. Inspect conflicts, memory gaps, and stale claims relevant to the task. A ready packet does not prove semantic review. Recheck entries with absent or
   ambiguous provenance directly; an empty warning list is not proof. Draft, proposed, inferred, and superseded entries are not accepted rules.
6. Follow `REFRESH.md` to repair source-backed context within the current task. Preserve manual content and accepted decisions. Ask only when authoritative
   sources conflict or a missing business rule changes the outcome; an unrelated memory gap must not block covered work.
7. Record the applicable rule/decision IDs, source paths and revisions, remaining gaps, owned files, and verification plan in the task's `Context` or
   `Log`. Reuse that record when resuming instead of relying on conversation history. The feature room's quick path needs only its log record.
## Delegation

Delegate with the task path, outcome, acceptance criteria, branch/worktree with origin ref and base or candidate SHA (`branches.md`), owned files, relevant instruction and memory paths,
any other source to read by path and revision, unresolved gaps, and required checks. Workers verify those sources before editing; copied summaries and
other local copies do not replace them. The designated writer promotes durable verified findings and explicit owner decisions with provenance at meaningful
checkpoints. Keep transient progress and unresolved candidates in the task.

Use two coordination levels: the orchestrator assigns outcomes and executors perform them. Do not add a distributor agent; the written assignment carries
the route. Each delegation also names the assignment or lens and the runbook paths to load, the output and its destination, the next recipient on pass,
rework, and blocked, and the escalation owner. Project-specific assignments live in the "Assignments" section of `memory/project/procedures.md` when the
project defines one.

Planning is an optional read-only assignment whose result returns to the orchestrator, not another coordination level; the orchestrator validates the plan
and dispatches executors. Model selection follows the selected project profile. Selecting a profile does not change or prove the running session's model.
Report unavailable requirements instead of silently substituting, and follow only an authorized fallback. An agent that inherits the session's model, such
as a fork of the session, fills only a role whose profile model is the session's. Autonomy records accepted permissions and conditions; neither a profile
nor a review verdict grants permission, and accepted authorization stays valid regardless of its heading or location.

Before starting, an executor verifies source access, its worktree and base, required commands, requested capabilities, and permissions. An unsupported
capability needs an explicit authorized fallback or a degraded or blocked report.

Execution lenses load in the implementer's context. Judgment passes (review and verification) run in a separate context, read-only, against a fixed
candidate SHA, and never by the agent that wrote that candidate, whatever the selected profile. If the host cannot provide a separate context, report the
pass as degraded. An agent that inherits the author's conversation, such as a fork, the author continued by message, or an advisor, is not a separate
context; a fresh agent started on the committed candidate SHA is one, even within the same host run (one run of a host multi-agent workflow engine). When
an executor wrote the candidate, the orchestrator assigns each required pass, directly or as a step of its host run; the executor's own review, even
through a subagent, is a self-check and never satisfies a required pass. An authoring session that is not a delegated executor may start the separate
context itself. Author and reviewer may exchange verdicts directly; the designated writer keeps task state.

## Working style

The agent chooses how to carry out each request: alone, with a planner and executors, in parallel, or through a host multi-agent workflow engine when the
host enables one. It stays within the request, the selected room, Assignments (routes, profiles, a recorded delegation policy, and concurrency limits),
Autonomy, `ops-safety.md`, and these rules. The task records who implemented, who reviewed, and the profile used.

- Judgment passes. A behavior change gets a judgment pass on its candidate SHA before completion or integration; a covered, low-risk mechanical edit on the
  feature room's quick path needs none. The profile's reviewer, or the reviewer the user names, runs it, preferably from another model family when one is
  available. When the reviewer runs in a read-only mode without shell execution, the orchestrator or a separate verifier runs the deterministic checks not covered by reusable evidence
  with verified provenance on a clean checkout or export of the candidate SHA and supplies the diff, snapshots, and command logs with exit codes. Only the user's request skips a
  required pass: the agent reports the result as unreviewed and names each skipped pass, and a skipped pass satisfies no Autonomy condition, while a valid
  receipt for the unchanged candidate SHA still does. For promotion, apply the deterministic equivalence rules in `evidence.md`: an item proven equivalent
  on owned product files alone still needs the tree or delta proof.
- Assumed decisions. A requirement resolved silently passes its own tests, and a spec spreads that choice to every executor, so assumed decisions are
  written down; they are not a stop. Use them only for minor, reversible
  ambiguities with a reasonable reading outside Peneira 2. Record on the task
  each decision assumed on an ambiguous requirement that changes behavior users or callers can observe, including ambiguities a spec review reports as unlisted,
  and continue. Technical mechanics follow `conventions.md` and are not listed. Every judgment pass's brief includes the list, the reviewer checks each
  decision against the request, and the result reports the list so the user can overturn any decision. Ambiguity that no reasonable reading resolves, or
  that needs owner authority, is a business-rule question instead.
- Specs that drive executors. A read-only planner (profile planner model) returns the spec; the orchestrator saves it, and
  the task links it by path and revision. Before any dispatch, a judgment pass reviews the spec; its findings return to the planner in a fresh context, at
  most two cycles of pre-code spec review. If the spec still does not pass after two cycles, the affected work pauses and the orchestrator escalates the
  ambiguity to the owner of that decision. Executors (profile executor model) implement the packets in parallel, each in its own files, running their own
  tests. After all packets, the orchestrator runs the full deterministic suite when no pre-merge remote CI runs it on the candidate SHA and blocks integration; otherwise it runs lean
  local validation per `testing.md`. It allows one rework from its output; a final judgment pass then reviews the candidate SHA. Further corrections follow the review-fix rules below.
- Review fixes run in a fresh context (an executor or a new session briefed with the candidate diff and the findings), never by resuming the authoring
  session; continuing the author's conversation, by message or as a fork, counts as resuming. A purely mechanical one-line fix with no new logic may be
  applied by the orchestrator with affected checks rerun and a diff recheck. A fix and its recheck may run in the same host run. A spec amended after its
  review, by anyone, needs a new spec review within the same cycle limit. The designated writer records spec and correction cycles separately on the task
  and carries each count across runs. Spec reviews, their verdict receipts, and rechecks follow `adversarial-review.md`.
- Post-review corrections. Review, QA, and security rejection counts never pause correction work, even after three or more consecutive rejections. From
  Cycle 2 onward, continue in Delta-Only scope until the candidate passes. `[P2]` and `[P3]` findings never block delivery or open a correction cycle.
- From Cycle 3 onward, take any remaining non-`[P0]` blocker outside owner-reserved matters / Peneira 2 to the PO in one focused turn while authorized work
  continues. The PO decides whether to fix an unequivocal defect in normal use now or approve promotion with notes through a waiver. Record a waiver for
  the candidate SHA in the project's accepted decision record with `decision_ref` and `follow_up_ref`. A waiver never covers `[P0]` or owner-reserved
  matters / Peneira 2 and never grants merge permission or operational authorization.
- At closeout, forward every `Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]` line to the PO for tracking in the project
  backlog. Use only a path or resource to identify the location and omit secret values and PII.
- End to end. A task runs to completion and stops only for a business-rule question under Anti-Chute, the pre-code spec review limit, owner-reserved
  matters / Peneira 2, an `ops-safety.md` stop, missing authorization or containment, or before the first remote write without authorization. Continue
  independent authorized work.

Keep orchestration thin: dispatch executors directly, one subagent, CLI run, or host workflow agent per packet or outcome; run the deterministic checks not
covered by reusable evidence with verified provenance; and rely on summaries and `tools/scope-check.mjs`.
## Execution

Resolve the active task queue in this order:

1. Project-owned `.aihaus/config.json` with `task_tracker` or the alias `gestor_tarefas`. Use `{ "task_tracker": { "mode": "native" } }` for the file
   kanban or `{ "task_tracker": { "mode": "external", "provider": "linear" } }` for an external queue. Provider IDs match `/^[a-z0-9][a-z0-9._-]{0,63}$/i`;
   native accepts an omitted or null provider. Both keys may be present if they resolve to the same values.
2. An active `Task authority: external` marker in `memory/project/decisions.md` or `procedures.md`, in that order. Its source identifies the legacy
   decision; the provider is null because the marker has no structured provider field.
3. Native file kanban under `.aihaus/memory/kanban/`.

A malformed config or duplicate key in any config object fails with exit code 2. Setup preserves the project config and never seeds one. Setup and refresh
expose `taskTracker` with mode, provider and source. External mode deactivates `tools/task.mjs` write commands. Setup skips seeding and requiring kanban
directories, `.gitkeep` markers and its README. In native mode, setup installs missing `.gitkeep` markers in all five statuses. `task.mjs list` reports
existing Markdown tasks as read-only history in external mode. Record the authoritative external task location, acceptance criteria, status writer,
business-rule questions and evidence in an accepted project decision. The generated `.aihaus/manifest.json` describes the installation. Tracker
configuration and accepted legacy decisions retain their existing precedence.

Completion requires one append-only receipt per delivery in .aihaus/history/deliveries.jsonl, in either tracker mode. The designated writer runs `node
.aihaus/tools/history.mjs append` with the task ID, summary, SHA, evidence summary and rollback. Setup leaves the file absent until the first append. See
`evidence.md` for fields and verification.

The orchestrator or a designated intake worktree is the single writer for task ingestion, status transitions, and shared memory promotion. Implementers own
scoped product changes and return evidence to that writer; reviewers remain read-only; verifiers independently audit evidence and run uncovered checks.
With the file kanban, each worktree carries a branch-local board snapshot, so create and commit the task on the shared coordination base before branching
its implementation worktree. With an external tracker, follow its accepted intake instead of creating a shadow file task.

Completion means acceptance criteria mapped to real artifacts and executable evidence. A tool or CI exit code may prove execution; prose cannot. The
feature room's quick path carries no acceptance criteria or evidence document: one `tools/task.mjs log` record, repeated in the result, lists the changed
files and each command with its exit code.

Before staging or handing off parallel work, compare changed files to the owned scope with `tools/scope-check.mjs`. An explicit allowlist is required;
unrelated or untracked files fail the check instead of being silently included. Handoffs of committed work pass `--base` with the commit the branch started
from.
## Promotion queue

Advance every authorized, technically ready PR, card, or batch immediately when its applicable gates and independent reviews pass. A pending human decision
blocks only the item that depends on it. A decision on another item, an unrelated publication or release, and implicit priority never hold a ready item.
Cards with the configurable owner prefix (default `VIC:`) need no human acceptance at technical gates; holds on them follow `autonomy.md`.

Hold or sequence a ready item behind another only under an explicit instruction from the owner or Product Owner (PO), or a proven technical dependency on
shared code, a shared schema, or a resource occupied by a running operation. Record the instruction's source or the dependency's cause and evidence, and
name the specific affected item.

| Basis recorded for the ready item | Action |
| --- | --- |
| No qualifying record | Advance immediately |
| Explicit owner or PO instruction | Hold the affected item |
| Proven technical dependency | Hold the affected item |

Keep `staging` and `main` moving while a migration or dependency waits. Route only affected cards around the blocker and advance independent clean cards
through their applicable gates in one PR per round and destination.

Give every wait an owner and deadline. Within 1 hour, the PO and queue owner decide whether to release or decouple the prerequisite, or remove the
dependent card from the current goal. After 2 hours of waiting, park the blocking card outside the front of the queue. When it returns, reanchor it on the
destination's current `HEAD`, recheck affected evidence and conflicts, and include it in a subsequent clean batch.
Branch origin, `dev` isolation, staging and production batch manifests with local gate checks, and `dev` resynchronization follow `branches.md`.

## Safety
P0.2 assigns creation and removal of task worktrees, branches, and disposable containers exclusively to the Tech Lead (`orchestrator`). Preserve resources
outside the task and unmerged work. Administrative roles such as Scrum Master only close administrative records. See `ops-safety.md` for the safety checks.

Classify operational actions with `ops-safety.md`. Production, destructive, or secret-touching work requires explicit approval and external containment.
Instructions, hooks, and local gates are advisory controls, not a privilege or security boundary.
Close isolated judgment sessions after preflight or `pass` / `pass_with_notes`; preserve history and reopen on demand. Keep them open only on `fail` for
Delta-Only correction. Author and orchestrator close their sessions at integration, publication, P0.2, pause, replacement, or cancellation and confirm
closure at P0.2. Use environment hygiene to notify orphaned session owners and escalate recurrence to technical leadership and the PO.
Slot replenishment, parallel sessions, compact operational state, and transient failure retries follow `parallelism.md`.
