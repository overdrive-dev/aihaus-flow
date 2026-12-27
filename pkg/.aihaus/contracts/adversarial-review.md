# Contract: adversarial review

Default posture: not yet proven. Re-derive the result instead of trusting the
author's summary.

For every acceptance criterion:

1. map it to actual code or artifact evidence;
2. classify it as satisfied, partial, or not satisfied;
3. search for sibling callers and hidden entry points;
4. test invalid inputs, both sides of toggles, and integration wiring;
5. run real verification when the claim is executable, or inspect verified
   command logs and exit codes produced on the candidate SHA when the reviewer
   operates in a shell-less read-only mode;
6. reject vague/style-only findings without a reproduction or `path:line`.

Check each assumed decision recorded on the task against the request; report
one that contradicts the request, or that needs the owner, as a finding.

Use task-specific lenses when triggered: security/threat path, migration
reversibility and data loss, integration existence-versus-wiring, capacity
(worst-case input against time, memory, and token limits, including downstream
stages when volume rises), complexity (code that need not exist: dead code,
unused options, speculative features, a rewrite of a helper or platform feature
the repository already has, a new dependency for a few lines, an abstraction
with one implementation, near-copies that must change together; a `shortcut:`
comment that names its limit is a decision, not a finding, unless the expected
load crosses it), and goal-backward verification.

Output confirmed findings by severity, criterion results, commands actually run,
and one verdict: `ship`, `ship-with-changes`, or `blocked`.

Reused evidence informs the verdict and never replaces an independent reading of
the change. Apply these limits to it:

- A log that is missing, incomplete, or from another SHA is a coverage gap, not
  evidence.
- Different content gets fresh evidence before a verdict relies on it.
- Reused evidence covers test proof only; it never replaces review, production
  review, human acceptance, or a migration check.

A read-only reviewer only names each gap for the orchestrator or a verifier to
run. Mutation test requests follow `testing.md`: highest-risk delivery class only,
on explicit request, one consolidated run. The 3/3 approval on the same candidate
SHA, the `[P0]`–`[P3]` matrix, and Delta-Only scope stay unchanged.

## Finding severity

Use this matrix for review, QA, and security findings. A verdict with no
findings is `ship`.

| Severity | Finding | Verdict |
| --- | --- | --- |
| `[P0]` | Critical defect, security breach, or data loss or corruption. Never accepts a waiver. | `blocked` (`fail`) |
| `[P1]` | Real defect affecting a normal user or operator flow and caused by the new diff, or a confirmed security or data integrity finding introduced, exposed, or aggravated by the diff as defined below. | `blocked` (`fail`) |
| `[P2]` | Non-blocking edge case or pre-existing debt outside the diff. | `ship-with-changes` (`pass_with_notes`) |
| `[P3]` | Minor suggestion or nit, such as a style or clarity improvement. | `ship-with-changes` (`pass_with_notes`) |

**Anti-inflation.** Require real impact in a normal user or operator flow
caused by the new diff for `[P1]`, except for security and data integrity
findings introduced, exposed, or aggravated by the diff. An unlikely compound
accidental scenario, a typing or paste edge case, residual rounding, a minor UI
label, and pre-existing debt outside the diff are `[P2]`, never `[P1]`, unless
the security or data integrity exception applies.

**Security and data integrity exception.** A confirmed vulnerability involving
secrets, PII, cross-tenant leakage, auth bypass, RLS bypass, webhook bypass,
permission bypass, injection, SSRF, or deliberate exploitation (a
`security/threat path`), or any real data corruption, is always a blocking
`[P0]` or `[P1]` when introduced, exposed, or aggravated by the diff. Never
downgrade such a finding to `[P2]`.

Apply the **3-line Reality Test** before issuing any `blocked` verdict:

1. Give a concrete user or operator scenario or threat path showing what the
   diff introduces, exposes, or aggravates.
2. Describe the concrete failure or harm with reproduction steps or `path:line` evidence.
3. Explain why it cannot safely ship as a `[P2]` follow-up.

For a confirmed security or data integrity exception, identify the candidate
path that exposes the risk and document the diff's effect on that path. An
underlying weakness that predates the diff still blocks if the diff exposes it
through a new path, broadens its reach, or aggravates it.

For a pre-existing vulnerability or data integrity defect in untouched code
that the diff does not introduce, expose, or aggravate, emit the backlog line
below for priority follow-up. Let independent delivery proceed with
`ship-with-changes` (`pass_with_notes`) when no other finding blocks it.

For each `[P2]` or `[P3]` finding, let delivery proceed and emit one line:

`Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]`

This literal marker is intentionally in Brazilian Portuguese for adapter
compatibility. Identify the location using only a path or resource reference.
Keep secret values and PII out of the entire line.

## Delta-Only scope

From Cycle 2 onward, recheck closure of earlier `[P0]` and `[P1]` findings
and inspect the fix diff for newly introduced `[P0]` or `[P1]` findings.
Do not reopen `[P2]` or `[P3]` findings or raise new theoretical edge cases.
Bind each verdict to the candidate SHA and apply the recheck rules below.

## Spec review

When a spec drives executors, review it before dispatch against the request and the
code, not against tests derived from it: a wrong spec passes its own suite. For
each criterion, check the cited root cause, the exact behavior, the case table,
and the tests to add. Report every ambiguous requirement the spec resolves
without listing it under Assumed decisions, and check that packets own disjoint
files.

## Verdict receipt

Record each verdict as a receipt with:

- assignment or lens, and reviewer;
- requested model alias or ID, and the resolved model and settings when the
  host exposes them; otherwise record that resolution was unavailable, and
  never infer the resolved version;
- task reference;
- candidate SHA and comparison base; for a plan or spec review, the spec's path
  and revision (commit SHA or content hash) instead;
- scope: `full`, or `recheck` of named earlier findings. For Delta-Only scope,
  also identify the fix diff inspected for new blockers;
- commands run and logs inspected, with exit codes, log hashes, and the
  producing SHA and tree SHA;
- verdict (`ship`, `ship-with-changes`, or `blocked`) and recipient.

A verdict applies only to its candidate SHA or spec revision, or to a
rebased/cherry-picked commit proven equivalent on owned product files (`git
range-diff`, `git patch-id --stable`, or empty pathspec `git diff`) when only
authorized mechanical release files changed. Any code conflict or adaptation
invalidates equivalence; any later product or spec change needs a new pass. A
recheck covers only the named findings and
cannot approve unrelated changes; its assignment lists every earlier finding
fixed on this task, across all rounds, and the recheck reruns their
reproductions. A finding is dismissed as not applicable only when its recheck
receipt records a command or `path:line` showing the candidate cannot reach the
state it requires; absence from current data suffices only for a historical
state the candidate cannot recreate. Approval is not operational authorization:
merge permission comes only from the user or an explicit project rule, and
`ops-safety.md` still applies.

## Clean reanchor review reuse

For every clean reanchor onto an advanced base, this section takes precedence
over Verdict receipt, including rebases and cherry-picks with equivalent
patch-id or range-diff results. If the base changes another line in the same
functional file, reject reuse and require a new 3/3 even for an identical patch.

Carry forward three valid independent approvals from the same source candidate
SHA only with line-by-line identity of the functional diff and no functional
conflict or manual conflict resolution. Prove orthogonality in both directions:
compare the files changed by the base advance with the delivery’s functional
files, and verify on the reanchored side that those files were untouched by the
base advance. The guard fails closed if either comparison is inconclusive.
Exclude only a pure mechanical version bump or a controlled test registration
change proven to have no functional effect and no loss of test coverage.

For batch reuse require a complete batch manifest, disjoint functional files,
no adaptation commits, and all three independent approvals for each member
from that member’s same source candidate SHA. A direct or applicable fail or
blocked verdict takes precedence over any prior approval. Missing proof, mixed
source candidates, changed behavior, conflict, overlap, or adaptation rejects
reuse and requires a new 3/3.

Bind the verified 3/3 to the candidate SHA and retain the verification gate.
This carries verdicts. The three closed cases for test evidence reuse in
`evidence.md` carry test proof only.
