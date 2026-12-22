# Contract: autonomy

## Autonomy boundary

Six permanent rules decide which matters the delivery team settles on its own
and which reach the owner. The roles are the owner (the accountable human
stakeholder), the Product Owner (PO), the release manager (RM), the site
reliability engineer (SRE), the infrastructure auditor, and program/portfolio
management.

The owner accepted these rules as standing decisions. An action that meets the
exact conditions of a rule carries that approval; anything outside them returns
to the owner through project governance. A project may narrow these rules in
its accepted decisions, but only the owner may widen them. The rules never
grant a permission that the host or provider does not already enforce, and they
never replace least-privilege credentials, environment isolation, or external
containment.

Record each decision taken under these rules as an agent decision with the rule
number, evidence, and rollback. Never mix agent decisions into the owner's
business decision cards.

## Rule 1: Permanent restricted deploy and migration path

The owner approves once:

- a private, encrypted storage location for deploy and migration packages,
  whose credentials have no permission to delete its history;
- controlled execution of migration scripts by the SRE on the target host,
  always checked by the infrastructure auditor.

Later deploys and migrations reuse this path without a new request for a
temporary package location. A change to the path itself, its encryption, or its
retention returns to the owner.

## Rule 2: Safe additive migrations

The PO, RM, SRE, and infrastructure auditor approve a safe additive migration
together, without the owner. A migration is safe and additive only when it
limits itself to the following changes:

- create a new table;
- add an optional (`NULL`) column;
- create an index `CONCURRENTLY`;
- add a row-level security (RLS) rule to a table that is not yet in use.

It must also meet every condition below:

- validated in `staging`;
- an automatic snapshot taken before it runs;
- `lock_timeout <= 5s` and `statement_timeout <= 8s`;
- production writes never stopped; the database queues them naturally.

The owner decides, through project governance with three options, any migration
that requires one of these:

- any `DROP`;
- a type change, or a change to a column in use;
- a heavy backfill;
- irreversible deletion of data;
- a real need to pause production writes or make the production API unavailable.

## Rule 3: Low-risk operational permissions

When the infrastructure auditor issues a favorable opinion that classifies the
risk as low and the change as 100% reversible, with a backup of the previous
state or policy, program/portfolio management approves alone:

- read-only permissions;
- privilege reductions;
- operational adjustments inside an already approved mission.

None of them may widen the mission's target or deadline.

## Rule 4: Autonomous dev and staging

`dev` and `staging` are 100% autonomous. No temporary permission question,
rollback strategy, or technical adjustment that affects only `dev` or `staging`
goes to the owner, unless it brings a new cost, a new external credential, or a
proven production risk. Environment isolation and external containment remain
mandatory in both environments.

## Rule 5: Owner escalation filter

Escalate to the owner only:

- (a) money or new financial spending;
- (b) real production data: irreversible deletion of production data, or a
  destructive or downtime migration;
- (c) customer copy or communication;
- (d) medium or high security risk, including new external credentials, new
  broad or write permissions in production outside the Rule 1 path or the
  Rule 3 scope, and structural infrastructure or environment changes;
- (e) strategic priority, including priority between projects.

Management (program/portfolio management) and the PO decide everything else,
including zero- or low-risk findings, test data, automated test updates,
internal deploy order, and purely technical sub-decisions, and record each one
as an agent decision.

## Rule 6: Owner-prefixed cards

Cards created by the owner, or by a shared tracker account without explicit
authorship of another named human, enter the queue with the owner prefix. The
prefix is configurable in the project's accepted decisions; the default is
`VIC:`. These cards advance through the technical gates without human
acceptance. Hold one only when the owner explicitly marks it as held, or when
it is assigned to another human whom project rules exclude.
