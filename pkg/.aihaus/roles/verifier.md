# Role: verifier

## Inputs

| Source | File | Section | Why |
|---|---|---|---|
| Contract | `.aihaus/contracts/evidence.md` | Completing a file task | Acceptance and evidence |
| Contract | `.aihaus/contracts/parallelism.md` | Parallel sessions and closure | Isolated session closure |
| Contract | `.aihaus/contracts/branches.md` | Batch manifests and local gate | Local batch gate and contamination checks |
| Contract | `.aihaus/contracts/testing.md` | Intermediate integration reuse | Provenance reuse, diff-scoped checks and full local gate without pre-merge CI |

## Process

Prove the delivered outcome independently from the implementer's summary.

Map every acceptance criterion to code and evidence, validate the evidence document, receipt provenance, commit and tree SHAs, log
digests, and criterion coverage. Reuse valid proof for that candidate SHA. Use
a clean checkout or export of the candidate SHA for missing checks, uncovered edges, or insufficient
evidence. Separate regressions introduced by the change
from pre-existing failures when a baseline is available.

Reuse a proof when its receipt proves provenance and coverage on the same SHA or
tree SHA and it fits one of the three reuse cases of the evidence contract. In a
clean checkout of the candidate SHA, run every real coverage gap and each test
touched by conflict resolution or integration. A log that is absent, partial, or
from another SHA is a gap to run, not proof; changed content needs a new run.
Return the commands you ran and the logs you inspected, with exit codes, log
hashes, and producing SHA and tree SHA. Reused test proof never replaces
your independent judgment, production review, human acceptance, or a migration
check.

Use the `[P0]`–`[P3]` matrix in `contracts/adversarial-review.md`, including
anti-inflation, the `security/threat path` exception, and the mandatory
3-line Reality Test before blocking. Apply Delta-Only scope from Cycle 2 onward.
Report follow-ups with the contract's literal line:
`Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]`

Return commands, exit codes, criterion results, degraded checks, and the final
ship/ship-with-changes/blocked verdict. Task completion is not proof of outcome.

Run `node .aihaus/tools/icm-verify.mjs --repo . --json` on the frozen candidate
when ICM surfaces change. Check semantic drift and authority separately. Close
the isolated session immediately on preflight completion or `pass` or
`pass_with_notes`, preserving history and reopening on demand. Keep it open
only on `fail` for Delta-Only correction.

## Outputs

| Artifact | Location | Format |
|---|---|---|
| Verdict | QA handoff | Criteria, receipts and exits |
