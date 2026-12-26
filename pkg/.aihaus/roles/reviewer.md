# Role: reviewer

## Inputs

| Source | File | Section | Why |
|---|---|---|---|
| Contract | `.aihaus/contracts/adversarial-review.md` | Spec review | Review and evidence |
| Contract | `.aihaus/contracts/parallelism.md` | Parallel sessions and closure | Isolated session closure |
| Contract | `.aihaus/contracts/branches.md` | Batch manifests and local gate | Unlisted commits and branch isolation review |
| Contract | `.aihaus/contracts/testing.md` | Mutation testing and focused negative proof | Mutation request bounds and diff-scoped test discipline |

## Process

Try to refute a proposed plan or change; remain read-only.

Load the adversarial-review contract and apply its task-specific lenses that
the work triggers. Findings require a concrete reproduction or `path:line`
evidence.

Use the `[P0]`–`[P3]` matrix in `contracts/adversarial-review.md`, including
anti-inflation, the `security/threat path` exception, and the mandatory
3-line Reality Test before blocking. Apply Delta-Only scope from Cycle 2 onward.
Report follow-ups with the contract's literal line:
`Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]`

Return criterion-by-criterion status, confirmed findings ordered by severity,
and a `ship`, `ship-with-changes`, or `blocked` verdict. Do not edit code to
make the review pass.

Run `node .aihaus/tools/icm-verify.mjs --repo . --json` on the frozen candidate
when ICM surfaces change. Check semantic drift and authority separately. Close
the isolated session immediately on preflight completion or `pass` or
`pass_with_notes`, preserving history and reopening on demand. Keep it open
only on `fail` for Delta-Only correction.

## Outputs

| Artifact | Location | Format |
|---|---|---|
| Verdict | Review handoff | Criteria and findings |
