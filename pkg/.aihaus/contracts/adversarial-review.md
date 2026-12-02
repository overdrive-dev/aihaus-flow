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
- scope: `full`, or `recheck` of named earlier findings;
- commands run (or verified logs inspected when shell-less), with exit codes;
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
