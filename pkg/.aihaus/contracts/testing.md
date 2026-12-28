# Contract: testing

This contract sets a lean local test pyramid. It only adds restrictions to `harness.md`,
`evidence.md`, `adversarial-review.md`, `branches.md`, and `parallelism.md`; where two rules
differ, the stricter rule prevails.

## Applicability and scope

Pre-merge remote CI means a remote pipeline that runs the full regression suite on the
candidate SHA before that SHA is integrated and blocks integration until it passes. A pipeline
that does not block integration, or that runs only after merge or on a release tag, is not
pre-merge remote CI.

A project with pre-merge remote CI keeps local runs lean, and the full regression of untouched
modules runs in that pipeline. A project lacking pre-merge remote CI keeps the full regression
suite in its local verification gate. AIHAUS Flow is such a project: its release workflow runs
only on version tags after merge, so its full contract suite stays in the local gate.

These rules keep intact the 3/3 independent reviews on the same candidate SHA, the acceptance
tests, the verification gate, and P0.2 cleanup. Each of them still runs in full.

## Local diff-scoped dev tests

The implementer runs only the tests that the diff adds or affects, newest and smallest first,
and stops at the first failure through the test runner's fail-fast option. This diff scope binds
only the implementer's local loop. It never limits reruns by a reviewer or verifier, the full suite
of a staging batch under `branches.md`, or release checks.

A change to a critical flow (persistence, permissions, or business rules) runs at least one real
integrated test against an isolated database, API, or equivalent, not only mocks.

With pre-merge remote CI, the implementer does not run regression blocks of untouched modules
locally. A project lacking pre-merge remote CI runs its full regression suite locally before the
verification gate.

The implementer records each command with its exit code, the log hash, and the producing SHA and
tree SHA, so the reuse rules in `evidence.md` apply to that run.

## Mutation testing and focused negative proof

Mutation testing applies only to the highest-risk delivery class, a class the project names in
its accepted rules (for example, class 3). It runs only on an explicit request from the security
reviewer or the product owner, as one consolidated run per delivery, outside the default path.
If a project does not define classes, mutation testing runs only when explicitly requested by the
security reviewer or product owner.

Negative proof, a failing run before the fix, runs only on the new focused test. Extra clones
that carry regression blocks are forbidden.

## Intermediate integration reuse

An intermediate integration with no functional conflict that keeps the already validated tree SHA
reuses the implementer's passing test evidence. Locally it runs only the tests that the conflict
resolution or integration touched. The full regression runs in pre-merge remote CI when the project
has it, and in the local verification gate otherwise.

Reuse follows only the three closed cases in `evidence.md` and adds no case. It keeps the checks of
execution provenance and criterion coverage, and the 3/3 approval on the candidate SHA. A missing,
incomplete, or other-SHA log is a coverage gap that the verifier runs as a new check.

## Automatic test discovery

Projects with manual test registries are encouraged to adopt automatic test
discovery under a recorded project decision to avoid mechanical batch conflicts.
Require a verifiable before-and-after comparison of the blocking test inventory.
Reject the transition if the comparison is missing or any blocking test is
silently removed. A reduction requires an explicit product owner decision and
a record of the affected tests and justification.

## Shared test queue, starvation prevention, and superseded SHA

Protected environments such as production and staging take unconditional
precedence over development and individual delivery jobs. For every other
delivery class, define configurable quotas and maximum wait times in the
accepted policy for starvation prevention.

When enqueuing a new candidate SHA, atomically cancel only jobs still queued
in the same execution context (the same task or run, or the same worktree
directory) whose SHA the new candidate supersedes. A superseded SHA never
causes cancellation or interruption of running jobs. Preserve parallel jobs
for the same SHA and all jobs in other contexts.
