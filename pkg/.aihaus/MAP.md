# aihaus Map

Choose a room and one primary role. Use its Inputs to open the applicable
sections of `contracts/harness.md` and other contracts. Load ledgers on demand.

The four guides cover [ICM](guides/icm.md), [greenfield](guides/greenfield.md),
[brownfield](guides/brownfield.md), and [integrity](guides/integrity.md).

| Intent | Load |
|---|---|
| initialize or refresh project memory | REFRESH.md, contracts/project-bootstrap.md, and the research room |
| deliver a behavior change | [`rooms/feature/CONTEXT.md`](rooms/feature/CONTEXT.md) |
| diagnose and fix a defect | [`rooms/bugfix/CONTEXT.md`](rooms/bugfix/CONTEXT.md) |
| gather evidence before deciding | [`rooms/research/CONTEXT.md`](rooms/research/CONTEXT.md) |
| small mechanical change | feature room, use its quick path (one log record, no evidence document) |
| deploy, release, rollback, secrets | `contracts/ops-safety.md`, `artifacts/`, and the active room |
| review or completion claim | `contracts/adversarial-review.md` and `contracts/evidence.md` |

Load `conventions.md` whenever files or durable memory may change. Select one
primary role from `roles/`: [orchestrator](roles/orchestrator.md), [planner](roles/planner.md),
[implementer](roles/implementer.md), [researcher](roles/researcher.md),
[reviewer](roles/reviewer.md), or [verifier](roles/verifier.md). `Tech Lead` names `orchestrator`; `Dev` names `implementer`.
Roles describe responsibility; rooms describe the work.

Follow the harness context check before substantive work and on resumption.
`memory/project/README.md` maps questions to memory pages; retrieve only relevant
entries and verify their cited sources. The current task carries scope,
rule/decision references, gaps, and evidence. Resolve its queue using
`.aihaus/config.json` (`task_tracker` or `gestor_tarefas`), then the legacy
`Task authority: external` marker, then the native `memory/kanban/` default.
In external mode, the task lives in the external tracker.
See the harness for config and promotion queue rules, `.aihaus/manifest.json`
for installed surfaces, and `contracts/evidence.md` for the
append-only delivery history in `.aihaus/history/deliveries.jsonl`.

Project routes, assignments, profiles, and permissions live in project memory,
not in package-owned files (see conventions.md). When the project defines them,
`memory/project/procedures.md` holds Assignments (routes, profiles, the default
role and profile for the user-facing session, and concurrency limits) and
Autonomy (accepted integration permissions); the harness Working style says how
work runs. Load Assignments before delegating or adopting the default session
role. Check Autonomy before any integration, including solo work; without
applicable authorization, stop before the first remote write.

If no row fits, use the smallest existing room and record the missing case in
the task. A new room requires repeated lab evidence, not a one-off request.
