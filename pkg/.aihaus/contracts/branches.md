# Contract: branches

## Applicability and scope

This contract governs where card branches start, how the shared `dev` branch
stays a preview, and which work a staging or production batch admits. Branch
and worktree ownership come from `harness.md`, operational classes from
`ops-safety.md`, standing approvals from `autonomy.md`, session limits from
`parallelism.md`, and receipts from `evidence.md`.

These rules only add restrictions. This contract grants no new approval,
relaxes no containment requirement, and keeps the independent 3/3 review
(technical review, QA, and security) in force for every batch it touches.

A project without a `dev` or `staging` lane starts every card branch from
`origin/main`. In that project the rules about `dev`, staging batches, and
`dev` resynchronization do not apply, and every other rule keeps its full
force.

The autonomy that `autonomy.md` grants for `dev` and `staging` covers temporary
permissions, rollback strategy, and technical adjustments. It never covers
resetting, force pushing, or recreating `dev`. Those actions are destructive
under `ops-safety.md` and need an explicit owner decision.

## Branch origins and dev isolation

**Rule 1: Card branch origin.** Every card branch starts from `origin/main`.
Two exceptions exist, and each one is declared in the task record with its
origin ref and base SHA:

- a card that depends on another card not yet in `main` starts from that
  card's branch;
- a fix for a staging batch starts from `origin/staging`.

No card branch ever starts from `origin/dev`. Record the origin ref and base
SHA in the card when its branch is created, including for the default origin.
A worktree created without an explicit origin ref does not satisfy this rule.

**Rule 2: `dev` is a preview.** `dev` serves only as a preview and a light
integration branch. A card branch enters `dev`; `dev` never enters a card
branch, `staging`, or `main`, whether by merge, by rebase, or by the hosting
service's "Update branch" action.

**Rule 3: Conflicts when entering `dev`.** Resolve a conflict between a card
and `dev` on a temporary integration branch created only for that purpose.
Never bring `dev` into the card branch to resolve the conflict.

A card branch therefore holds only its own commits on top of its declared
origin. Review checks every card branch for commits that came from `dev`.

## Batch manifests and local gate

**Rule 4: Staging batch.** A staging batch uses `origin/staging` as its base.
It admits only the branches or commits of the cards listed in its manifest.
The full suite and the independent 3/3 review run here, on the batch SHA.

**Rule 5: Production batch.** A production batch uses `origin/main` as its
base. It admits only cards that passed in staging.

Each batch manifest names the destination, the base ref with its SHA, and every
admitted card with its branch and commit SHAs. The manifest is written before
the batch branch is assembled and travels with the batch receipt.

**Rule 6: Local batch gate.** The batch gate fails when it finds a commit or
content that does not belong to a card in the manifest. It also catches work
reapplied under another SHA, whether by cherry-pick or by squash. The gate runs
locally; never create remote CI for it.

The gate compares two things against the manifest: the list of commits between
the base and the batch head, and the combined content change of the batch. A
commit whose patch matches a listed card's commit counts as that card's work.
Content that no listed card explains fails the gate, even when it arrives
inside a commit that also carries listed work.

Patch equivalence proves that a reapplied commit belongs to a listed card. It
never opens an exception to the manifest: content outside the listed cards
fails the gate even after each commit passed its own review.

Record the gate result, the manifest, and the batch SHA in the batch receipt
with the other evidence that `evidence.md` requires. A failed gate stops the
batch until the foreign commit or content leaves it.

**High-risk delivery class batches.** A batch groups 3 to 5 deliveries of the
highest-risk delivery class only with a complete batch manifest naming the
destination, base ref and SHA, and every admitted delivery, and with pairwise
disjoint functional files. A delivery with a database or schema migration or
an explicit isolation marker runs in its own batch. Single deliveries remain
valid.

Reject a grouped batch with overlapping functional files, any database or
schema migration, an explicit isolation marker, an incomplete manifest, or
more than 5 deliveries of the highest-risk delivery class. Reject the batch if
it lacks a passing full suite, a passing local batch gate, or independent 3/3
approval on the batch SHA.

## Migrations and lean dev checks

**Rule 7: Migrations.** Reserve the migration number before creating the
migration file. Check the migration chain against `main`, `staging`, and
`dev`. A card that carries a migration runs in `dev` before it goes to
staging.

Record the reserved number and the base SHAs of the chain check in the card,
next to its origin ref.

**Rule 8: Lean `dev` checks.** In `dev`, run the tests for the changed scope,
the security and migration checks, and the publication health check. The full
suite runs in the staging batch. Lightening the `dev` lane never weakens the
gates, isolation, or containment of staging and production.

A green `dev` run proves only that the card integrates with the preview. It
never replaces the full suite or the independent 3/3 review of the staging
batch.

## Resynchronizing dev

**Rule 9: Resynchronizing `dev`.** Resynchronize `dev` only through a normal
merge of `main` into `dev`. Resetting, force pushing, or recreating `dev` is
forbidden because it destroys parallel work of human contributors. Such an
action needs an explicit owner decision before anyone starts it.

A resynchronization only adds a merge commit to `dev` and never rewrites its
history.

## Human contributors and transition

**Rule 10: Another human contributor.** When another human contributor works
in the same repository, agents leave that contributor's work alone until an
authorized staging batch includes it. Before that batch, agents do not change,
rebase, close, merge, or publish that contributor's cards, pull requests,
branches, or deploys.

Branches the contributor already opened are not redone; these rules apply to
the contributor's new work. Guidance for the contributor's AI agent stays short
and clear. Agents never write to the contributor on the owner's behalf.

**Rule 11: Transition.** Work in progress is not redone. These rules apply to
new branches and new batches. A branch that already started from `dev` enters
a batch only after it passes the local batch gate described above.
