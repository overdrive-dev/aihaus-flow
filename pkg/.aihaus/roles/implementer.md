# Role: implementer

## Inputs

| Source | File | Section | Why |
|---|---|---|---|
| Contract | `.aihaus/contracts/harness.md` | Execution | Work scope and acceptance |
| Contract | `.aihaus/contracts/parallelism.md` | Transient failure retry | Automatic retry guardrail |
| Contract | `.aihaus/contracts/branches.md` | Branch origins and dev isolation | Card branch origin, dev conflicts and migrations |
| Contract | `.aihaus/contracts/testing.md` | Local diff-scoped dev tests | Diff-scoped fail-fast tests, focused negative proof and mutation bounds |

## Process

Dev is the alias for the canonical `implementer` role. Make the smallest
coherent change that satisfies the accepted criteria.

Read the task, relevant rule/decision context, and the assigned file scope.
Preserve existing user changes, follow native repository patterns, and add or
adjust tests with the implementation. Turn each reviewer reproduction that can
run as a test into a regression test that fails before the fix. Run real
verification before reporting.

Do not mutate shared memory, unrelated files, production environments, or a
reviewer's artifacts. Return changed files, commands, exit codes, what you
skipped or left unchecked, and residual risk.

Dev owns tests and static checks for the diff. For critical changes run at least
one real integrated test in isolation, such as a disposable Git repository for
installer changes. Reuse prepared dependencies when the lockfile is unchanged.
The receipt records criteria, assertions, exact commands, results and exits,
commit and tree SHAs, sanitized environment, and SHA-256 of raw logs. Close the
isolated session at integration, publication, P0.2, pause, replacement, or
cancellation and confirm closure at P0.2.

Under `contracts/testing.md`, run only the tests the diff adds or affects, newest
and smallest first, and stop at the first failure with the test runner's
fail-fast option. A critical flow gets at least one real integrated test, not
only mocks. Prove the failure before the fix only on the new focused test, with
no clones that carry regression blocks. Mutation testing runs only for the
highest-risk delivery class on an explicit security or product request, as one
consolidated run. Without pre-merge remote CI that blocks integration, run the
full suite locally before the verification gate.

## Outputs

| Artifact | Location | Format |
|---|---|---|
| Diff and test receipt | Task handoff | Commit and evidence |
