# Contract: parallelism

## Scope and defaults

This contract keeps independent work flowing in parallel and keeps the active
operational state small. It adds triggers, watchers, and limits to the session
rules in `harness.md`, the operational classes in `ops-safety.md`, and the
standing approvals in `autonomy.md`. It never widens an approval, a gate, or a
containment rule, and it never replaces the independent review, QA, and
security passes.

Every default lives only in the table below. The other sections name a
setting instead of repeating its value.

| Setting | Default | Valid range |
| --- | --- | --- |
| Replenishment floor (active fronts) | `6 fronts` | 1 or more, with no upper bound |
| Below-floor wait | `3 min` | 1 minute or more |
| Replenishment cooldown | `10 min` | 1 minute or more |
| Replenishment backoff | `30 min after 3 identical triggers` | 10 minutes or more, after 2 or more identical triggers |
| Failed-stage cooldown | `20 min` | 5 minutes or more |
| Refinement pre-buffer | `2-3 cards` | 1 card or more |
| Post-delivery sweep | `5 min` | 1 minute or more |
| Idle concluded-session window | `1 h` | 15 minutes or more |
| Active operational state limit | `30 KB` | 30 to 50 KB |
| Automatic retry guardrail | `1 retry` per execution | fixed; not configurable |

Each default is configurable in the project's accepted decisions within its
valid range.

An override outside its valid range is refused and the default stays in force.
This covers an active operational state limit below 30 or above 50 KB, a
replenishment floor below 1, and any retry count above the retry guardrail,
which is fixed. No override creates a cap on agents or sessions.

## Slot replenishment

A zero-token watcher, a deterministic scheduled check that spends no tokens,
counts the active fronts. When the active fronts stay below the replenishment
floor for the below-floor wait and the queue has ready work, it notifies the
queue owner to start new fronts from that queue. The watcher does not trigger
without a queue: an empty queue, or a queue whose items all wait on a recorded
hold, raises nothing.

After a trigger, the watcher waits for the replenishment cooldown. Repeated
identical triggers switch it to the replenishment backoff until the count of
active fronts or the queue changes.

The floor is a target, not a limit. Replenishment never imposes a cap on
agents or sessions and never stops a front that is already running.

## Failed pipeline stage

When a pipeline stage reports `Failed`, the watcher notifies the owner of the
affected front to unblock it: diagnose the failure, apply the transient failure
retry when it qualifies, or route a fix. The watcher repeats its notice for the
same stage only after the failed-stage cooldown. It reads stage status through
the project's own tooling and holds no deploy or provider credentials.

## Refinement pre-buffer

Keep the refinement pre-buffer of refined, ready cards ahead of execution so
that a free slot starts work without waiting for refinement. The main
coordination session stays light: it triages, dispatches, and records.

Each card or front runs in its own isolated session, which covers its
read-only refinement, both decision gates (Peneira 1 and Peneira 2), and its
worktree. These sessions run in parallel with each other and with incident
work.

## Parallel sessions and closure

Open one isolated session per independent card, front, or incident. There is
no artificial session limit. The only limits are physical: one isolated
worktree per writing front, the shared lock for heavy test suites, and host
capacity.

Session closure follows the Safety rules in `harness.md`; this section adds
its triggers and watchers. End the session in the same turn as its outcome:
delivery, `pass`, `pass_with_notes`, completed preflight, publication, pause,
replacement, or technical cleanup. Closing keeps the full history, and rework
reopens the same session.

A judgment session stays open only on `fail`, for Delta-Only correction.

When a new dispatch opens, first sweep the dispatcher's own concluded sessions.
The watcher flags a session still open after the post-delivery sweep, and a
concluded session with no active run after the idle concluded-session window,
and notifies the session owner.

## Compact operational state

Keep the active operational state (working status, watcher records, and
periodic checkpoints) within the active operational state limit. When it grows
past the limit, move older entries under `archive/` in the ignored local state
directory, verify the moved copy, and only then prune them from the active
state.

Periodic keys, such as the last check, the current count, and the next trigger,
overwrite their previous value. The active operational state is never
append-only, never accumulates one entry per round, and never keeps an
unlimited history.

This compaction never applies to the delivery ledger in
`history/deliveries.jsonl` or to receipts; both stay append-only.

## Parallel release sessions

The main coordination session only triages release work. Run `staging` and
`production` in two parallel isolated sessions, one per environment, each with
its own credential scope, checks, and rollback. Neither environment's session
waits behind the other's; a real dependency between them follows the promotion
queue in `harness.md`. Each session still applies the approvals and containment
in `ops-safety.md`.

## Transient failure retry

An execution may retry automatically at most once, under the retry guardrail,
and only after a transient failure or flaky result in a `Test` or `Build` stage
of `dev` or `staging`, within Rules 3 and 4 of `autonomy.md`. Record the first
failure and the retry result.

Never retry a deploy, a migration, or any `production` stage automatically
without a diagnosis. A second failure ends retries and goes to diagnosis.
