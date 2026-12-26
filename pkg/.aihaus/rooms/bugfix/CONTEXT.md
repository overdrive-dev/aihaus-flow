# Room: bugfix

Use the Two Reads Rule: read this room, then the selected role. Follow only
the applicable Inputs to contract sections and open named task sources as needed.

Use the [implementer](../../roles/implementer.md) for the fix, the [verifier](../../roles/verifier.md) for evidence, and the [reviewer](../../roles/reviewer.md) for adversarial review.
Escalate per the [orchestrator](../../roles/orchestrator.md) autonomy Inputs.

Use when observed behavior contradicts the intended contract.

## Load

- relevant rule/decision and prior gotcha context
- callers/impact retrieval for the failing path
- task evidence and expected behavior

## Path

1. Reproduce the failure or record why reproduction is impossible.
2. Identify root cause, not only the reported symptom.
3. Search for sibling entry points and the same failure class.
4. Add a regression check that fails on the pre-fix behavior, proven only on the new focused test with no regression clones.
5. Fix the narrow root cause. Run new and affected tests, smallest first, through the test runner's fail-fast option, with at least one real integrated test on a critical flow. Broad regression runs in blocking pre-merge remote CI or, lacking it, locally.
6. Challenge completeness and classify pre-existing test debt separately.
7. Record a durable gotcha only when it will prevent recurrence.
