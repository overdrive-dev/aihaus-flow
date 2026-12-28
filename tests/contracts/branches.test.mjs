import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { markdownLines, verifyIcm } from "../../pkg/.aihaus/tools/icm-verify.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const packageRoot = path.join(root, "pkg", ".aihaus");
const read = async (relative) => (await readFile(path.join(packageRoot, relative), "utf8")).replace(/\r\n/g, "\n");
const readRoot = async (relative) => (await readFile(path.join(root, relative), "utf8")).replace(/\r\n/g, "\n");
const flat = (text) => text.replace(/\s+/g, " ");
const count = (text, literal) => text.split(literal).length - 1;
const contract = "contracts/branches.md";
const roles = ["orchestrator", "implementer", "reviewer", "verifier"].map((role) => `roles/${role}.md`);
const rooms = ["feature", "bugfix", "research"].map((room) => `rooms/${room}/CONTEXT.md`);
const pointers = ["contracts/harness.md", "contracts/ops-safety.md", "conventions.md", "memory/kanban/README.md", ...roles];
const headings = [
  "Applicability and scope",
  "Branch origins and dev isolation",
  "Batch manifests and local gate",
  "Migrations and lean dev checks",
  "Resynchronizing dev",
  "Human contributors and transition",
];

function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, heading);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

// The text of one rule: from its bold marker to the next rule marker or section.
function rule(text, number) {
  const start = text.indexOf(`**Rule ${number}: `);
  assert.notEqual(start, -1, `Rule ${number}`);
  const ends = [text.indexOf("\n**Rule ", start + 1), text.indexOf("\n## ", start + 1)].filter((index) => index !== -1);
  return flat(text.slice(start, ends.length ? Math.min(...ends) : undefined));
}

function includesAll(text, anchors, label) {
  for (const anchor of anchors) assert.ok(text.includes(anchor), label + ": " + anchor);
}

// Same guard as the ops-safety contract test: no sentence exempts dev or staging
// from isolation or containment, or production work from approval or containment.
const exempt = String.raw`(?:\bwithout\b|\b(?:waive|skip|bypass)\b|\b(?:does|do) not require\b)`;
const optional = String.raw`\b(?:optional|not required)\b`;
const guard = (scope, control) => new RegExp(
  String.raw`\b(?:${scope})\b[^.!?;]*${exempt}[^.!?;]*\b(?:${control})\b|\b(?:${scope})\b[^.!?;]*\b(?:${control})\b[^.!?;]*${optional}`, "i");
const containmentExemption = guard("dev|staging", "isolation|external containment");
const productionExemption = guard("production|destructive|secret-touching", "human approval|external containment");

test("B-01 branches contract has a frozen outline within the L3 budget", async () => {
  const text = await read(contract);
  assert.match(text, /^# Contract: branches\n/);
  assert.deepEqual(text.match(/^## .+$/gm), headings.map((heading) => "## " + heading));
  assert.equal(text.match(/^# /gm).length, 1);
  assert.ok(markdownLines(text).length <= 200, "L3 contract line limit");
});

test("B-13 applicability covers main-only projects and widens nothing", async () => {
  const scope = flat(section(await read(contract), "Applicability and scope"));
  includesAll(scope, [
    "A project without a `dev` or `staging` lane starts every card branch from `origin/main`.",
    "In that project the rules about `dev`, staging batches, and `dev` resynchronization do not apply",
    "This contract grants no new approval, relaxes no containment requirement, and keeps the independent 3/3 review",
    "It never covers resetting, force pushing, or recreating `dev`.",
    "Those actions are destructive under `ops-safety.md` and need an explicit owner decision.",
  ], "applicability");
});

test("B-02 Rule 1 starts card branches from origin/main with declared exceptions", async () => {
  const text = section(await read(contract), "Branch origins and dev isolation");
  const one = rule(text, 1);
  includesAll(one, [
    "Every card branch starts from `origin/main`.",
    "each one is declared in the task record with its origin ref and base SHA",
    "a card that depends on another card not yet in `main` starts from that card's branch",
    "a fix for a staging batch starts from `origin/staging`",
    "No card branch ever starts from `origin/dev`.",
  ], "Rule 1");
});

test("B-03 Rule 2 keeps dev a preview that never flows back", async () => {
  const two = rule(section(await read(contract), "Branch origins and dev isolation"), 2);
  includesAll(two, [
    "`dev` serves only as a preview and a light integration branch.",
    "A card branch enters `dev`; `dev` never enters a card branch, `staging`, or `main`",
    "by merge, by rebase, or by the hosting service's \"Update branch\" action",
  ], "Rule 2");
});

test("B-04 Rule 3 resolves dev conflicts on a temporary integration branch", async () => {
  const three = rule(section(await read(contract), "Branch origins and dev isolation"), 3);
  includesAll(three, [
    "Resolve a conflict between a card and `dev` on a temporary integration branch created only for that purpose.",
    "Never bring `dev` into the card branch to resolve the conflict.",
  ], "Rule 3");
});

test("B-05/B-06 Rules 4 and 5 admit only manifest cards on the right base", async () => {
  const batches = section(await read(contract), "Batch manifests and local gate");
  includesAll(rule(batches, 4), [
    "A staging batch uses `origin/staging` as its base.",
    "It admits only the branches or commits of the cards listed in its manifest.",
    "The full suite and the independent 3/3 review run here, on the batch SHA.",
  ], "Rule 4");
  includesAll(rule(batches, 5), [
    "A production batch uses `origin/main` as its base.",
    "It admits only cards that passed in staging.",
  ], "Rule 5");
});

test("B-07 Rule 6 local gate rejects foreign commits and content, including reapplied work", async () => {
  const batches = section(await read(contract), "Batch manifests and local gate");
  const six = rule(batches, 6);
  includesAll(six, [
    "The batch gate fails when it finds a commit or content that does not belong to a card in the manifest.",
    "It also catches work reapplied under another SHA, whether by cherry-pick or by squash.",
    "The gate runs locally; never create remote CI for it.",
    "Patch equivalence proves that a reapplied commit belongs to a listed card. It never opens an exception to the manifest",
  ], "Rule 6");
  assert.doesNotMatch(batches, /GitHub|Jenkins|GitLab|CircleCI|Travis|Buildkite|workflow file/i);
});

test("B-08/B-09 Rules 7 and 8 reserve migrations and keep dev lean without weakening gates", async () => {
  const text = await read(contract);
  const migrations = section(text, "Migrations and lean dev checks");
  includesAll(rule(migrations, 7), [
    "Reserve the migration number before creating the migration file.",
    "Check the migration chain against `main`, `staging`, and `dev`.",
    "A card that carries a migration runs in `dev` before it goes to staging.",
  ], "Rule 7");
  includesAll(rule(migrations, 8), [
    "In `dev`, run the tests for the changed scope, the security and migration checks, and the publication health check.",
    "The full suite runs in the staging batch.",
    "Lightening the `dev` lane never weakens the gates, isolation, or containment of staging and production.",
  ], "Rule 8");
  const whole = flat(text);
  assert.doesNotMatch(whole, containmentExemption);
  assert.doesNotMatch(whole, productionExemption);
  for (const [sentence, pattern] of [
    ["In `dev`, checks run without isolation.", containmentExemption],
    ["Staging isolation is optional.", containmentExemption],
    ["Destructive actions do not require human approval.", productionExemption],
  ]) {
    assert.match(sentence, pattern, sentence);
  }
});

test("B-10 Rule 9 resynchronizes dev only by a normal merge of main", async () => {
  const nine = rule(section(await read(contract), "Resynchronizing dev"), 9);
  includesAll(nine, [
    "Resynchronize `dev` only through a normal merge of `main` into `dev`.",
    "Resetting, force pushing, or recreating `dev` is forbidden",
    "parallel work of human contributors",
    "Such an action needs an explicit owner decision before anyone starts it.",
  ], "Rule 9");
});

test("B-11 Rule 10 protects another human contributor in generic terms", async () => {
  const humans = section(await read(contract), "Human contributors and transition");
  includesAll(rule(humans, 10), [
    "When another human contributor works in the same repository",
    "until an authorized staging batch includes it",
    "agents do not change, rebase, close, merge, or publish that contributor's cards, pull requests, branches, or deploys",
    "Branches the contributor already opened are not redone; these rules apply to the contributor's new work.",
    "Guidance for the contributor's AI agent stays short and clear.",
    "Agents never write to the contributor on the owner's behalf.",
  ], "Rule 10");
  assert.doesNotMatch(await read(contract), /Gustavo|Victor|Bundle STAGING|aihaus-worktree|verify-gate|186[23]|rowid/i);
});

test("B-12 Rule 11 keeps work in progress and gates branches born from dev", async () => {
  const eleven = rule(section(await read(contract), "Human contributors and transition"), 11);
  includesAll(eleven, [
    "Work in progress is not redone.",
    "These rules apply to new branches and new batches.",
    "A branch that already started from `dev` enters a batch only after it passes the local batch gate",
  ], "Rule 11");
});

test("B-14 the eleven rules appear once each and no wording reverses them", async () => {
  const text = await read(contract);
  for (let number = 1; number <= 11; number += 1) {
    assert.equal(text.match(new RegExp(`\\bRule ${number}\\b`, "g"))?.length, 1, `Rule ${number}`);
  }
  assert.equal(text.match(/\bRule \d+\b/g).length, 11);
  const sections = { 1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 6: 2, 7: 3, 8: 3, 9: 4, 10: 5, 11: 5 };
  for (const [number, index] of Object.entries(sections)) {
    assert.ok(section(text, headings[index]).includes(`**Rule ${number}: `), `Rule ${number} in ${headings[index]}`);
  }
  assert.doesNotMatch(text, /merge `?dev`? into `?(?:main|staging)/i);
  assert.doesNotMatch(text, /may (?:reset|force push)/i);
  assert.doesNotMatch(text, /\b(?:may|can|unless|should)\b/i);
});

test("B-15 the contract stays neutral", async () => {
  assert.doesNotMatch(await read(contract),
    /\b(Gustavo|Victor|OpenBot|Nora|Factory|rowid|AWS)\b|GitHub Actions?|\bagent-|\b(dec|run)-\d{8}|[A-Za-z]:\\|https?:\/\/|start_task|close_task|send_message|Tech Lead|P0\.2/i);
});

test("B-16 pointers stay neutral", async () => {
  const coupling = /\b(?:OpenBot|Nora|AWS|S3|EC2|Victor|Gustavo|Paulo|Marco|Claude|Codex|Anthropic|OpenAI|Gemini|SQLite|rowid)\b|\bagent-[0-9a-f]|\b(?:dec|run)-\d{8}|C:\\Users|portfolio_decisoes|start_task|send_message|codepipeline|RetryStageExecution/i;
  for (const file of pointers) {
    const text = await read(file);
    assert.doesNotMatch(text, /\b(?:Gustavo|Victor|OpenBot|Nora|Factory|rowid)\b/i, file);
    assert.doesNotMatch(text, coupling, file);
  }
});

test("B-17 peers are cited by bare filename only", async () => {
  const text = await read(contract);
  const spans = [...text.matchAll(/`([^`]+\.md[^`]*)`/g)].map(([, span]) => span);
  assert.deepEqual([...new Set(spans)].sort(), ["autonomy.md", "evidence.md", "harness.md", "ops-safety.md", "parallelism.md"]);
  assert.doesNotMatch(text, /\b(?:roles|rooms|guides|contracts)\/|MAP\.md|\.aihaus/);
  for (const file of ["contracts/harness.md", "contracts/ops-safety.md"]) {
    const pointer = await read(file);
    assert.ok(pointer.includes("`branches.md`"), file);
    assert.doesNotMatch(pointer, /[/#]branches\.md|branches\.md#/, file);
  }
});

test("B-18 four roles load the contract through their Inputs", async () => {
  const rows = {
    "roles/orchestrator.md": "| Contract | `.aihaus/contracts/branches.md` | Branch origins and dev isolation | Card branches, staging/production batches and local gates |",
    "roles/implementer.md": "| Contract | `.aihaus/contracts/branches.md` | Branch origins and dev isolation | Card branch origin, dev conflicts and migrations |",
    "roles/reviewer.md": "| Contract | `.aihaus/contracts/branches.md` | Batch manifests and local gate | Unlisted commits and branch isolation review |",
    "roles/verifier.md": "| Contract | `.aihaus/contracts/branches.md` | Batch manifests and local gate | Local batch gate and contamination checks |",
  };
  const titles = (await read(contract)).match(/^## .+$/gm);
  for (const [file, row] of Object.entries(rows)) {
    const text = await read(file);
    const lines = text.split("\n");
    assert.equal(lines.filter((line) => line === row).length, 1, file);
    assert.equal(titles.filter((title) => title === "## " + row.split(" | ")[2]).length, 1, file);
    assert.equal(count(text, "branches.md"), 1, file);
    // The branches row sits right after the parallelism row.
    assert.match(lines[lines.indexOf(row) - 1], /^\| Contract \| `\.aihaus\/contracts\/parallelism\.md` \|/, file);
  }
  const implementer = (await read("roles/implementer.md")).split("\n");
  const execution = implementer.findIndex((line) => line.includes("`.aihaus/contracts/harness.md` | Execution |"));
  assert.notEqual(execution, -1);
  assert.match(implementer[execution + 1], /parallelism\.md/);
  assert.equal(implementer[execution + 2], rows["roles/implementer.md"]);
});

test("B-19 the map and rooms stay untouched by the contract", async () => {
  assert.doesNotMatch(await read("MAP.md"), /branches/);
  for (const file of rooms) {
    const text = await read(file);
    assert.doesNotMatch(text, /branches/, file);
    assert.ok(Math.ceil(text.length / 4) <= 450, file);
  }
});

test("B-20 the package ICM graph verifies with the new contract", async () => {
  const result = await verifyIcm(root, { packageLayout: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.ok(result.checked.includes("pkg/.aihaus/contracts/branches.md"));
});

test("B-21 line budgets hold", async () => {
  const lines = async (file) => markdownLines(await read(file)).length;
  assert.ok(await lines("contracts/harness.md") <= 199, "harness");
  assert.ok(await lines("contracts/ops-safety.md") <= 200, "ops-safety");
  assert.ok(await lines("roles/orchestrator.md") <= 50, "orchestrator");
  assert.ok(await lines(contract) <= 200, "branches");
});

test("B-22 harness keeps its content, starts with its title and points to the contract", async () => {
  const harness = await read("contracts/harness.md");
  assert.equal(harness.split("\n")[0], "# Contract: harness");
  assert.doesNotMatch(harness, /truncated output|Total output lines/);
  assert.ok(flat(section(harness, "Delegation")).includes(
    "branch/worktree with origin ref and base or candidate SHA (`branches.md`)"));
  assert.ok(flat(section(harness, "Promotion queue")).includes(
    "Branch origin, `dev` isolation, staging and production batch manifests with local gate checks, and `dev` resynchronization follow `branches.md`."));
  assert.equal(count(harness, "branches.md"), 2);
  assert.match(harness, /Model selection follows the selected project profile\./);
  assert.equal(count(harness, "Task authority: external"), 1);
  const ops = flat(await read("contracts/ops-safety.md"));
  includesAll(ops, [
    "separate from the independent 3/3 gate (technical review, QA and security)",
    "Production, destructive, or secret-touching actions require explicit human approval and the appropriate external containment.",
    "the automatic retry guardrail for transient failures follow `parallelism.md`",
    "follow `branches.md`.",
    "Resetting, force pushing, or recreating `dev` is destructive and needs an explicit owner decision.",
  ], "ops-safety");
  assert.equal(count(ops, "branches.md"), 1);
  assert.doesNotMatch(ops, containmentExemption);
  assert.doesNotMatch(ops, productionExemption);
});

test("B-23 pointers avoid the excluded batching vocabulary", async () => {
  for (const file of ["contracts/harness.md", "contracts/ops-safety.md", ...roles, contract]) {
    const text = await read(file);
    // The harness already uses "superseded" for memory entries, so only the marker is case-sensitive.
    assert.doesNotMatch(text, /SUPERSEDED/, file);
    assert.doesNotMatch(text, /dev batch|batch(?:ed)? (?:to|in) dev|\blote\b/i, file);
  }
  assert.doesNotMatch(await read(contract), /superseded/i);
});

test("B-24 setup and runner register the contract and its test", async () => {
  const setup = await readRoot("pkg/setup.mjs");
  assert.ok(setup.includes('  ".aihaus/contracts/parallelism.md",\n  ".aihaus/contracts/branches.md",\n'));
  assert.ok(setup.includes('  ".aihaus/contracts/autonomy.md",\n  ".aihaus/contracts/parallelism.md",\n'));
  assert.equal(count(setup, ".aihaus/contracts/branches.md"), 1);
  assert.ok((await readdir(path.join(packageRoot, "contracts"))).includes("branches.md"));
  const runner = await readRoot("tools/run-contract-tests.mjs");
  assert.ok(runner.includes('parallelism.test.mjs",\n  "tests/contracts/branches.test.mjs",\n'));
  assert.equal(count(runner, "branches.test.mjs"), 1);
  assert.doesNotMatch(runner, /upgrade-v1230/);
});

test("B-25 version is 1.25.0", async () => {
  assert.equal(await readRoot("pkg/VERSION"), "1.25.0\n");
  assert.equal(JSON.parse(await readRoot("pkg/package.json")).version, "1.25.0");
});

test("B-26 managed history only grows", async () => {
  const history = JSON.parse(await readRoot("pkg/adapters/managed-history.json"));
  assert.deepEqual(history.commits, [
    "13ff69ed21433baa41e1adbfdd26ec4779cdc888", "db8c56ed871d420a41466a7db29950b8b4a7c3c6",
    "826c3b861c245f19b32825cab5c99b55ed261e40", "ecf7cb340de69edb451cc9b7aa15a0f69b4a30dc",
    "fcdfdfcc4004514e4f5188a71575d8ee29786059", "9e1dff81956126a71d3d61d270773df98db6aba5",
    "d9efdb1eea1f577d6c7530dae925060c6ced9fa0", "06eda798c9d154d40ebd0021eb7d62ec9388cab1",
    "50849563129fea99de6d3ae7e358a7d5a17c69f0", "b87d4bd77cbee598d98711180c82c46596751f34",
    "e8ad2d5c113d301e09e59e7c5da1e6566c9213c6", "1e3212da1d509dbcb13ad26efb6186a58902e34a",
    "ff55ced7ee5f0ec56881a590d9c38c6e7cf37ae9",
  ]);
  assert.deepEqual(Object.keys(history.versions).sort(),
    ["1.10.0", "1.17.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.3.0", "1.4.0"]);
  const previous = history.versions["1.22.0"];
  assert.equal(previous.length, 37);
  assert.ok(!previous.includes(".aihaus/contracts/branches.md"));
  const current = history.versions["1.23.0"];
  assert.deepEqual(current, [...previous, ".aihaus/contracts/branches.md"].sort());
  assert.equal(current.length, 38);
  assert.equal(new Set(current).size, 38);
  assert.equal(current.indexOf(".aihaus/contracts/branches.md"), 7);
  assert.equal(Object.keys(history.files).length, 41);
  // 1.24.0 records the 1.23.0 digest of the branches contract.
  assert.deepEqual(history.files[".aihaus/contracts/branches.md"], ["20b2db5ee24ce3f0ba3b6f1a5fde65f3bd054c7e8f7d686d14923a2f3eb027bb"]);
  // LF digests of the seven 1.22.0 files that 1.23.0 changes.
  for (const [file, digest] of Object.entries({
    ".aihaus/contracts/harness.md": "0fba1216470ef599d5e8a72174aba54b11c34a15aedbb996e63f5d99e3240732",
    ".aihaus/contracts/ops-safety.md": "dc42a6d6b607dc3b50f1cf3dedb0125a9e847697d5772cd8565f4e82ceef538a",
    ".aihaus/conventions.md": "1dd1df8ebcc5ec46e8866735473ecdbca7a025cacb6cc3fdd5fc35298fe13fcd",
    ".aihaus/roles/orchestrator.md": "65537066343fff04707b6d7b0a4c2666dcafc362884777a700de98d740ef0740",
    ".aihaus/roles/implementer.md": "aa395261f4fd15123e148e2461ac1c35c8ebc0f703ae41e0f3b2e9c3ada7758e",
    ".aihaus/roles/reviewer.md": "427d8d55233a97e0582ab3086898d44fb58faad7bd80a8983d033c13402bf905",
    ".aihaus/roles/verifier.md": "9acd4f79db6f633ecb8bc06f5450dbb32a9e56d72117847400c62a19adb0b78a",
  })) {
    assert.ok(history.files[file].includes(digest), file);
  }
  for (const [file, digests] of Object.entries(history.files)) {
    assert.deepEqual(digests, [...new Set(digests)].sort(), file);
  }
});

test("B-27 seeded kanban README and conventions point to the contract", async () => {
  const kanban = await read("memory/kanban/README.md");
  assert.equal(count(kanban, "`contracts/branches.md`"), 2);
  includesAll(flat(kanban), [
    "Each card branch starts from the origin that `contracts/branches.md` sets, and the task records that origin ref and base SHA.",
    "Record the branch/worktree, its origin ref, and its base SHA in `Context` or `Log`",
    "external tracker",
  ], "kanban README");
  const history = JSON.parse(await readRoot("pkg/adapters/managed-history.json"));
  assert.ok(!Object.hasOwn(history.files, ".aihaus/memory/kanban/README.md"));
  for (const files of Object.values(history.versions)) assert.ok(!files.includes(".aihaus/memory/kanban/README.md"));
  const conventions = flat(await read("conventions.md"));
  assert.equal(count(conventions, "`contracts/branches.md`"), 1);
  includesAll(conventions, [
    "batch PR after proving patch equivalence.",
    "Card branches follow `contracts/branches.md`: they start from `origin/main`, never from `dev`, and `dev` never enters a card branch, `staging`, or `main`.",
    "Patch equivalence proves that a batched commit belongs to its card; it opens no exception to the batch manifest.",
  ], "conventions");
});
