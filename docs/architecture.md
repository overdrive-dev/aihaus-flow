# aihaus architecture

## Product boundary

aihaus is a downloadable GitHub package for repository-local agent guidance,
durable project memory, deterministic checks, and a choice of task queue. It is
not a website or hosted control plane.

The repository has two boundaries:

- `pkg/`: the installable payload;
- repository tooling: tests, local lab, docs, and release workflows.

## Portable core

The portable core is instructions and data: a thin Map, task rooms, six general
roles, contracts, project-memory Markdown, and file-based tasks. It does not
promise that every host can enforce every contract.

Deterministic local tools validate evidence, path ownership, and recognized
online actions. A host adapter may call these tools from lifecycle hooks. When
a host cannot enforce them, the package must report that the gate is advisory.
Prompts and hooks are never a security sandbox.

## Information loading

`MAP.md` selects one room and the minimum contracts for a task. Roles describe
responsibility; rooms describe work. Tech Lead and Dev are aliases for
`roles/orchestrator.md` and `roles/implementer.md`. Specialist heuristics such as security,
migration, integration, complexity, and goal-backward verification are loaded
as review lenses instead of permanent agent identities.

Code-change discipline lives in `conventions.md`, which the Map loads whenever
files may change. It holds the reuse-first ladder adapted from Ponytail (MIT)
and the `shortcut:` comment convention, so the rules reach every role and host
without a plugin or hook; the complexity lens holds the matching review
checklist. Host plugins such as Ponytail remain optional and never decide tests
or verdicts.

The harness requires a context check at task start, resumption, handoff, and
relevant source changes. The agent resolves its worktree and task, reads native
instructions for owned paths, checks discovery status, and retrieves only
matching memory entries and their sources. The task records references, scope,
gaps, and verification requirements; workers reopen sources rather than treating
delegation summaries as authority.

## Host adapters

The portable initialization semantics live in `.aihaus/tools/refresh.mjs`,
`.aihaus/REFRESH.md`, and the project-bootstrap contract. Setup may add thin
repository-local discovery wrappers at `.claude/skills/aih-refresh/SKILL.md` and
`.agents/skills/aih-refresh/SKILL.md`. Claude Code exposes its wrapper as
`/aih-refresh`; Codex exposes its repository skill as `$aih-refresh` or through
`/skills`. The package does not emulate unsupported command syntax.

The managed AGENTS.md block holds the portable router. Claude Code v2.1.281 and
later reads AGENTS.md directly, but only when no CLAUDE.md, .claude/CLAUDE.md,
or CLAUDE.local.md exists in the working directory or above it. Setup therefore
writes a managed `@AGENTS.md` import in CLAUDE.md only when the repository has
one of those files, and removes a CLAUDE.md that holds nothing but that block
once it is no longer needed. Without a root CLAUDE.md, Claude also reads
subdirectory AGENTS.md files in their native scope. This follows Claude's
documented [AGENTS.md support](https://code.claude.com/docs/en/memory#agents-md).
Directory-specific instructions retain their native scope; discovery indexes
do not activate those instructions globally. Host-local automatic memory cannot
replace the versioned project record.

Codex can select a nonempty AGENTS.override.md instead of AGENTS.md within a
directory, subject to its instruction hierarchy and size limit. Setup preserves
a root override and reports `instructionWarnings`, independently of skill
availability. See the official [AGENTS.md guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md).
The installer cannot guarantee that a running host has reloaded its instructions.

Host skills contain an aihaus ownership marker. Setup refreshes only marked
files; a pre-existing unmarked file at either path is user-owned, preserved,
and reported as a conflict. No adapter changes user settings, installs a global
hook, enables network access, or owns the canonical project memory.

## Memory and state

Repository bootstrap follows the authoritative-memory boundary. The Node-only
init tool deterministically discovers safe local evidence and writes the
rebuildable .aihaus/state/bootstrap/discovery.json packet. The provider-neutral
routine in .aihaus/REFRESH.md guides an active coding agent through a reviewed
synthesis into canonical Markdown under .aihaus/memory/project/. Discovery
never promotes inference to an accepted rule and never replaces semantic
memory with generated state.

Discovery also evaluates evidence sufficiency. Generated aihaus routers and
skills are excluded as project sources. When no authoritative project evidence
exists, `readyForSynthesis` is false, canonical templates remain unchanged, and
status cannot report the repository as initialized.

The memory README is a small retrieval map; discovery.json catalogs safe sources,
hashes, revisions, and candidate targets. Neither is a semantic index or an
authority layer. Search existing Markdown by task domain, rule/decision IDs,
and paths, then inspect the matching entry and its source. No embedding service,
graph, or additional state store is needed for this flow.

Status checks memory content/provenance structure and reports incomplete pages
and stale claims. Review commits belong to individual claims; worktree/untracked
claims use source hashes. Ambiguous legacy citations require review instead of
using the newest page citation to validate older claims. These checks detect
known gaps, not semantic correctness, acceptance, or instruction compliance.
The designated writer preserves manual/history text while replacing superseded
rules in place, retiring expired one-off exceptions, and splitting overgrown
runbooks into topic pages under `.aihaus/memory/project/` indexed in
`README.md`. Conflicting business decisions stay unresolved until an
authoritative source or owner resolves them.

Project Markdown records accepted rules and decisions. `.aihaus/state/` contains
only rebuildable discovery and tool state. Project-owned `.aihaus/config.json`
can select the native file queue or a named external tracker through
`task_tracker` or its alias `gestor_tarefas`. Without an explicit selection,
the active legacy marker `Task authority: external` takes precedence over the
native default. Native status comes from the Markdown file's folder in
`.aihaus/memory/kanban/`. External status belongs to the external queue. Setup
preserves any legacy file tasks and `task.mjs list` exposes them as read-only
history.

Every completed delivery requires one technical receipt in
`.aihaus/history/deliveries.jsonl` via `node .aihaus/tools/history.mjs append`.
Its entries capture the task ID, summary, SHA, evidence, rollback, timestamp
and tracker context. The history is independent of both queues. Setup preserves
it with the other project-owned files and never creates an empty history. See the [v1.19.0 compatibility and rollback notes](v1.19.0-compatibility.md).

A transition to done requires a valid PASS evidence document inside the
repository that covers exactly the checked acceptance criteria and resolved
business-rule questions. Evidence validation rejects empty/blocked-only support;
an independent verifier must still inspect artifacts or rerun applicable checks.
Small, covered, low-risk mechanical edits use the feature room's quick path:
one kanban log record via `task.mjs log`, instead of acceptance criteria and an
evidence document. The record and result list checks with exit codes; an
accepted project rule can require a full task for every change.

## Delegation

Delegation has two coordination levels: orchestrators assign outcomes, and
executors perform them. Planning is optional and star-shaped: a read-only
planner returns its plan to the orchestrator, which dispatches executors and
receives their deliveries, so planning adds no coordination level. The
delegation rules are in `.aihaus/contracts/harness.md` (Context check and
resumption, Delegation, Execution); the start/resume loop is in
`roles/orchestrator.md`. The Tech Lead refines the relevant code and `.aihaus/`
in read-only mode before opening a worktree. Material product gaps go to
Peneira 1. Owner-controlled decisions go to Peneira 2. Anti-Chute pauses
only affected work until the applicable decision is settled.

Projects own their delegation data in project memory (`procedures.md`):
"Assignments" holds routes, named profiles, and the default role and profile
for the user-facing session; "Autonomy" holds accepted permissions. The package
names no profile and grants no permission. Because an installer cannot
guarantee that a running host reloaded its instructions, the orchestrator
explicitly rereads instructions, MAP, harness, and task context on resume.
Existing installs whose `procedures.md` lacks these sections keep their current
role selection: one room and one primary role per task. Setup never seeds
either section. Host watching and messaging are not package state.

`.aihaus/contracts/autonomy.md` fixes six permanent rules that bound owner
escalation: a one-time restricted deploy and migration path; safe additive
migrations approved by the PO, release manager, SRE, and infrastructure
auditor; low-risk, fully reversible operational permissions; autonomous `dev`
and `staging` inside isolation and external containment; an escalation filter
limited to money, real production data, customer communication, medium or high
security risk, and strategic priority; and owner-prefixed cards (default
`VIC:`) that pass technical gates without human acceptance. The orchestrator
loads it through its Inputs, rooms reach it only through that role, and
`ops-safety.md` keeps explicit human approval and external containment for
production, destructive, and secret-touching work.

`.aihaus/contracts/parallelism.md` keeps throughput high without lowering any
gate: a zero-token watcher replenishes fronts toward a configurable floor that
is never a cap; each card, front, and release environment runs in its own
isolated session, closed in the same turn as its outcome with its history kept;
the active operational state stays compact while delivery history and receipts
stay append-only; and an execution may retry once automatically only for a
transient `Test` or `Build` failure in `dev` or `staging`. All its defaults
live in one table. Harness and `ops-safety.md` point to it, and the
orchestrator, implementer, reviewer, and verifier load it through their Inputs.

`.aihaus/contracts/branches.md` keeps unapproved work out of releases: card
branches start from `origin/main` with their origin ref and base SHA recorded;
`dev` stays a preview that never flows into a card branch, `staging`, or
`main`; staging and production batches admit only the cards in their manifest,
under a local gate that also catches cherry-picked and squashed work; and `dev`
is resynchronized only by a normal merge of `main`. A project with only `main`
keeps branching from `origin/main`. The harness, `ops-safety.md`, and the
orchestrator, implementer, reviewer, and verifier Inputs point to it.

`.aihaus/contracts/testing.md` keeps local test runs lean without lowering any
gate: dev tests cover only what the diff adds or affects and stop at the first
failure; mutation testing runs only for the highest-risk delivery class on an
explicit request; and an intermediate integration with the same tree SHA and no
functional conflict reuses its passing test evidence. A project lacking
pre-merge remote CI keeps its full regression suite in the local gate. The
harness, evidence, adversarial review, bugfix and feature rooms, and the
orchestrator, implementer, reviewer, and verifier Inputs follow it.

The delivery contracts define clean reanchor verdict reuse separately from
test evidence reuse, and set admission rules for disjoint batches. Testing
covers automatic discovery through a recorded inventory comparison and a
shared queue with protected-environment precedence. Operational safety binds
worktree release to verified delivery at the current destination tip.

The agent chooses how to carry out each request: alone, with a planner and
executors, in parallel, or through a host workflow engine. Package rules fix
only what that choice must not lose. A behavior change gets a judgment pass in
a separate context, and only the user can skip it. Assumed decisions that
change observable behavior are limited to minor, reversible ambiguities with a
reasonable reading outside Peneira 2. They are recorded on the task, checked by the reviewer,
and reported with the result, without stopping the work, because a
requirement resolved silently passes its own tests. A spec that drives
executors is reviewed before dispatch, because a spec error reaches every
executor and every test derived from the spec. Review fixes run in a fresh
context, and a task stops only at its listed exits. The rules are under
Working style in the harness; v1.9.0 through v1.13.0 expressed them as
execution modes, which v1.14.0 removed.

## Evolution rule

Start with feature, bugfix, and research rooms. Add roles, rooms, adapters, or
state only after a reproducible local-lab scenario demonstrates a gap. The
portable core is the canonical fresh-install surface; host integrations remain
optional adapters around its deterministic tools.
