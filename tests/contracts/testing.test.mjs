import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const contract = "contracts/testing.md";
const roles = ["orchestrator", "implementer", "reviewer", "verifier"].map((role) => `roles/${role}.md`);
const changedRooms = ["rooms/bugfix/CONTEXT.md", "rooms/feature/CONTEXT.md"];
const changed = ["contracts/harness.md", "contracts/evidence.md", "contracts/adversarial-review.md", ...changedRooms, ...roles];
const managed = [contract, ...changed];
const headings = [
  "Applicability and scope",
  "Local diff-scoped dev tests",
  "Mutation testing and focused negative proof",
  "Intermediate integration reuse",
  "Automatic test discovery",
  "Shared test queue, starvation prevention, and superseded SHA",
];

// Neutrality: no runner, flag, host, person, tracker id, local path, or URL in the managed text.
const neutrality = /verify-gate|candidate_sha|--maxfail|--bail|--fail-fast|(^|[\s\x60(])-x\b|\bpytest\b|\bjest\b|\bvitest\b|\bmocha\b|\bplaywright\b|\bcypress\b|\bphpunit\b|\bkarma\b|\brspec\b|Tier 3|\bFaixa\b|sqlite|\b(OpenBot|Nora|Factory|Victor|Gustavo|rowid)\b|PM Global|§13|13\.13|aihaus-test-queue|check_aihaus_|queue\.db|\b(dec|run)-\d{8}|\bPT-\d|\bagent-[0-9a-f]|[A-Za-z]:[\\/]|https?:\/\//i;
const permissiveGate = /(skip|waive|replace)s?\b[^.]{0,40}(3\/3|acceptance tests|verification gate|P0\.2)/i;

function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, heading);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

function includesAll(text, anchors, label) {
  for (const anchor of anchors) assert.ok(text.includes(anchor), label + ": " + anchor);
}

test("T-01 testing contract has a frozen outline within the L3 budget", async () => {
  const text = await read(contract);
  assert.match(text, /^# Contract: testing\n/);
  assert.equal(text.match(/^# /gm).length, 1);
  assert.deepEqual(text.match(/^## .+$/gm), headings.map((heading) => "## " + heading));
  assert.ok(markdownLines(text).length <= 200, "L3 contract line limit");
});

test("T-02 rule (a) keeps dev tests diff-scoped, fail-fast and integrated on critical flows", async () => {
  const rule = flat(section(await read(contract), "Local diff-scoped dev tests"));
  includesAll(rule, [
    "The implementer runs only the tests that the diff adds or affects, newest and smallest first, and stops at the first failure through the test runner's fail-fast option.",
    "This diff scope binds only the implementer's local loop.",
    "It never limits reruns by a reviewer or verifier, the full suite of a staging batch under `branches.md`, or release checks.",
    "A change to a critical flow (persistence, permissions, or business rules) runs at least one real integrated test against an isolated database, API, or equivalent, not only mocks.",
    "With pre-merge remote CI, the implementer does not run regression blocks of untouched modules locally.",
    "records each command with its exit code, the log hash, and the producing SHA and tree SHA",
  ], "rule (a)");
});

test("T-03 a project lacking pre-merge remote CI keeps its full local regression", async () => {
  const text = await read(contract);
  const scope = flat(section(text, "Applicability and scope"));
  includesAll(scope, [
    "Pre-merge remote CI means a remote pipeline that runs the full regression suite on the candidate SHA before that SHA is integrated and blocks integration until it passes.",
    "A pipeline that does not block integration, or that runs only after merge or on a release tag, is not pre-merge remote CI.",
    "A project lacking pre-merge remote CI keeps the full regression suite in its local verification gate.",
    "AIHAUS Flow is such a project: its release workflow runs only on version tags after merge, so its full contract suite stays in the local gate.",
  ], "scope");
  assert.ok(flat(section(text, "Local diff-scoped dev tests")).includes(
    "A project lacking pre-merge remote CI runs its full regression suite locally before the verification gate."));
  assert.doesNotMatch(flat(text), /release (?:workflow|tag)[^.]*\bis (?:a )?pre-merge/i);
});

test("T-04 rule (b) bounds mutation testing and negative proof", async () => {
  const rule = flat(section(await read(contract), "Mutation testing and focused negative proof"));
  includesAll(rule, [
    "Mutation testing applies only to the highest-risk delivery class, a class the project names in its accepted rules (for example, class 3).",
    "It runs only on an explicit request from the security reviewer or the product owner, as one consolidated run per delivery, outside the default path.",
    "If a project does not define classes, mutation testing runs only when explicitly requested by the security reviewer or product owner.",
    "Negative proof, a failing run before the fix, runs only on the new focused test.",
    "Extra clones that carry regression blocks are forbidden.",
  ], "rule (b)");
});

test("T-05 delivery classes use the neutral vocabulary", async () => {
  assert.ok((await read(contract)).includes("highest-risk delivery class"));
  for (const file of managed) assert.doesNotMatch(await read(file), /Faixa/i, file);
});

test("T-06 rule (c) reuses evidence within the three closed cases", async () => {
  const rule = flat(section(await read(contract), "Intermediate integration reuse"));
  includesAll(rule, [
    "An intermediate integration with no functional conflict that keeps the already validated tree SHA reuses the implementer's passing test evidence.",
    "Locally it runs only the tests that the conflict resolution or integration touched.",
    "The full regression runs in pre-merge remote CI when the project has it, and in the local verification gate otherwise.",
    "Reuse follows only the three closed cases in `evidence.md` and adds no case.",
    "It keeps the checks of execution provenance and criterion coverage, and the 3/3 approval on the candidate SHA.",
    "A missing, incomplete, or other-SHA log is a coverage gap that the verifier runs as a new check.",
  ], "rule (c)");
  assert.doesNotMatch(rule, /fourth case|new case|another case/i);
});

test("T-07 testing contract keeps every gate and uses no permissive verb", async () => {
  const text = await read(contract);
  const prose = flat(text);
  includesAll(prose, [
    "These rules keep intact the 3/3 independent reviews on the same candidate SHA, the acceptance tests, the verification gate, and P0.2 cleanup.",
    "Each of them still runs in full.",
    "It only adds restrictions to `harness.md`, `evidence.md`, `adversarial-review.md`, `branches.md`, and `parallelism.md`; where two rules differ, the stricter rule prevails.",
  ], "preservation");
  assert.doesNotMatch(prose, permissiveGate);
  assert.doesNotMatch(prose, /\b(may|can|unless|should|skip|skips|waive|waives|except|replace|replaces|without)\b/i);
});

test("T-08 testing contract is neutral", async () => {
  const text = await read(contract);
  assert.doesNotMatch(text, neutrality);
  assert.doesNotMatch(text, /\bopenbot\.|sqlite/i);
  assert.doesNotMatch(text, /GitHub Actions?|CodePipeline|\bAWS\b|max_workers|min_free_ram|start_task|close_task|send_message/i);
});

test("T-09 every changed managed file stays neutral", async () => {
  for (const file of managed) {
    const text = await read(file);
    assert.doesNotMatch(text, neutrality, file);
    assert.doesNotMatch(text, /\bopenbot\.|sqlite/i, file);
  }
});

test("T-10 peers are cited by bare filename only", async () => {
  const text = await read(contract);
  const cited = [...new Set([...text.matchAll(/`([^`\s]+\.md)`/g)].map((match) => match[1]))].sort();
  assert.deepEqual(cited, ["adversarial-review.md", "branches.md", "evidence.md", "harness.md", "parallelism.md"]);
  for (const file of ["contracts/evidence.md", "contracts/adversarial-review.md", "contracts/harness.md"]) {
    const peer = await read(file);
    assert.ok(peer.includes("`testing.md`"), file);
    assert.doesNotMatch(peer, /[\/#]testing\.md|testing\.md#/, file);
  }
});

test("T-11 line budgets hold", async () => {
  const lines = async (file) => markdownLines(await read(file)).length;
  assert.ok(await lines(contract) <= 200, "testing");
  assert.ok(await lines("contracts/evidence.md") <= 200, "evidence");
  assert.ok(await lines("contracts/adversarial-review.md") <= 200, "adversarial-review");
  assert.ok(await lines("roles/orchestrator.md") <= 50, "orchestrator");
  assert.ok(await lines("contracts/harness.md") <= 196, "harness");
});

test("T-12 each role reads one testing section right after its branches row", async () => {
  const rows = {
    "roles/orchestrator.md": "| Contract | `.aihaus/contracts/testing.md` | Intermediate integration reuse | Lean local test pyramid, mutation scope and intermediate reuse |",
    "roles/implementer.md": "| Contract | `.aihaus/contracts/testing.md` | Local diff-scoped dev tests | Diff-scoped fail-fast tests, focused negative proof and mutation bounds |",
    "roles/reviewer.md": "| Contract | `.aihaus/contracts/testing.md` | Mutation testing and focused negative proof | Mutation request bounds and diff-scoped test discipline |",
    "roles/verifier.md": "| Contract | `.aihaus/contracts/testing.md` | Intermediate integration reuse | Provenance reuse, diff-scoped checks and full local gate without pre-merge CI |",
  };
  for (const [file, row] of Object.entries(rows)) {
    const lines = (await read(file)).split("\n");
    assert.equal(lines.filter((line) => line === row).length, 1, file);
    const index = lines.indexOf(row);
    assert.match(lines[index - 1], /^\| Contract \| `\.aihaus\/contracts\/branches\.md` \|/, file);
    assert.ok(headings.includes(row.split(" | ")[2]), file);
    const text = lines.join("\n");
    assert.equal(count(text, "branches.md"), 1, file);
    assert.equal(count(text, "parallelism.md"), 1, file);
  }
});

test("T-13 role pointer counts hold", async () => {
  const implementer = await read("roles/implementer.md");
  assert.equal(count(implementer, "testing.md"), 2);
  assert.equal(count(implementer, "`contracts/testing.md`"), 1);
  for (const file of ["roles/orchestrator.md", "roles/reviewer.md", "roles/verifier.md"]) {
    assert.equal(count(await read(file), "testing.md"), 1, file);
  }
  for (const file of roles) {
    assert.doesNotMatch(await read(file), /\b\d+ ?(?:min|minutes?)\b|\bKB\b|\b\d+ fronts\b/, file);
  }
});

test("T-14 untouched surfaces carry no testing pointer and rooms stay L1", async () => {
  for (const file of [
    "MAP.md", "rooms/research/CONTEXT.md", "contracts/branches.md", "contracts/ops-safety.md", "contracts/autonomy.md",
    "contracts/parallelism.md", "contracts/project-bootstrap.md", "conventions.md", "memory/kanban/README.md",
  ]) {
    assert.doesNotMatch(await read(file), /testing\.md/, file);
  }
  for (const room of ["feature", "bugfix", "research"]) {
    const file = `rooms/${room}/CONTEXT.md`;
    const text = await read(file);
    assert.doesNotMatch(text, /testing\.md|contracts\/|autonomy\.md|branches|parallelism/, file);
    assert.ok(Math.ceil(text.length / 4) <= 450, file + " tokens");
    assert.ok(text.length <= 1800, file + " chars");
    assert.ok(markdownLines(text).length <= 80, file + " lines");
  }
});

test("T-15 the package ICM graph verifies with the testing contract", async () => {
  const result = await verifyIcm(root, { packageLayout: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.ok(result.checked.includes("pkg/.aihaus/contracts/testing.md"));
});

test("T-16 setup and runner register the contract and its test", async () => {
  const setup = await readRoot("pkg/setup.mjs");
  assert.equal(count(setup, '  ".aihaus/contracts/branches.md",\n  ".aihaus/contracts/testing.md",\n'), 1);
  assert.ok(setup.includes('  ".aihaus/contracts/parallelism.md",\n  ".aihaus/contracts/branches.md",\n'));
  assert.equal(count(setup, ".aihaus/contracts/testing.md"), 1);
  assert.ok((await readdir(path.join(packageRoot, "contracts"))).includes("testing.md"));
  const runner = await readRoot("tools/run-contract-tests.mjs");
  assert.equal(count(runner, 'branches.test.mjs",\n  "tests/contracts/testing.test.mjs",\n'), 1);
  assert.equal(count(runner, "testing.test.mjs"), 1);
  assert.doesNotMatch(runner, /upgrade-v1240/);
});

test("T-17 version, changelog, README pin and upgrade guide name 1.25.0", async () => {
  assert.equal(await readRoot("pkg/VERSION"), "1.25.0\n");
  assert.equal(JSON.parse(await readRoot("pkg/package.json")).version, "1.25.0");
  const changelog = await readRoot("pkg/CHANGELOG.md");
  assert.match(changelog, /^## 1\.24\.0 - /m);
  assert.match(changelog.match(/^## .+$/m)[0], /^## 1\.25\.0 - /);
  assert.ok(flat(section(changelog, changelog.match(/^## (1\.24\.0 - .+)$/m)[1])).includes("`.aihaus/contracts/testing.md`"));
  const readme = await readRoot("README.md");
  assert.ok(readme.includes("Release install pin for `v1.25.0` (available once published):"));
  assert.ok(readme.includes("releases/download/v1.25.0/aihaus-flow-v1.25.0.tgz"));
  assert.ok((await readRoot("docs/architecture.md")).includes("`.aihaus/contracts/testing.md` keeps local test runs lean"));
  const upgrade = await readRoot("UPGRADE.md");
  assert.match(upgrade, /^# Upgrade to AIHAUS Flow 1\.25\.0\n/);
  for (const heading of ["What 1.25.0 changes", "What 1.24.0 changes", "Roll back to 1.24.0", "Roll back to 1.23.0", "Roll back to 1.22.0", "What 1.23.0 changes"]) {
    assert.ok(upgrade.includes(`\n## ${heading}\n`), heading);
  }
  const rollback = section(upgrade, "Roll back to 1.23.0");
  for (const file of [contract, ...changed, "contracts/branches.md", "contracts/ops-safety.md"]) assert.ok(rollback.includes("`.aihaus/" + file + "`"), file);
  assert.equal(new Set([...rollback.matchAll(/`\.aihaus\/(?:contracts|rooms|roles)\/[^`]+`/g)].map((match) => match[0])).size, 12);
  assert.ok(flat(rollback).includes("Save those twelve files outside their active paths."));
  assert.ok(flat(rollback).includes("from 1.24.0, save ten files"));
  assert.ok(flat(rollback).includes("`testing.md` left in place as unknown content (`Unknown content preserved`), so move it too."));
});

test("T-18 managed history only grows", async () => {
  const history = JSON.parse(await readRoot("pkg/adapters/managed-history.json"));
  assert.equal(history.commits.length, 13);
  assert.equal(history.commits.at(-1), "ff55ced7ee5f0ec56881a590d9c38c6e7cf37ae9");
  assert.equal(new Set(history.commits).size, 13);
  assert.deepEqual(Object.fromEntries(Object.entries(history.versions).map(([key, value]) => [key, value.length])), {
    "1.3.0": 23, "1.4.0": 24, "1.10.0": 23, "1.17.0": 24, "1.18.0": 24, "1.19.0": 26,
    "1.20.0": 29, "1.21.0": 35, "1.22.0": 37, "1.23.0": 38, "1.24.0": 39, "1.25.0": 39,
  });
  const testing = ".aihaus/contracts/testing.md";
  assert.ok(!history.versions["1.23.0"].includes(testing));
  assert.deepEqual(history.versions["1.24.0"], [...history.versions["1.23.0"], testing].sort());
  assert.equal(history.versions["1.24.0"].indexOf(testing), 13);
  assert.deepEqual(history.versions["1.25.0"], history.versions["1.24.0"]);
  // Digest counts in 1.23.0 before the additions in the two later releases.
  const base = {
    ".aihaus/INIT.md": 1, ".aihaus/MAP.md": 7, ".aihaus/REFRESH.md": 4, ".aihaus/THIRD-PARTY-NOTICES.md": 1,
    ".aihaus/artifacts/CHECKLIST-EXECUCAO.md": 1, ".aihaus/artifacts/RECIBO-FINAL.md": 1,
    ".aihaus/contracts/adversarial-review.md": 5, ".aihaus/contracts/autonomy.md": 1, ".aihaus/contracts/evidence.md": 6,
    ".aihaus/contracts/harness.md": 9, ".aihaus/contracts/ops-safety.md": 7, ".aihaus/contracts/parallelism.md": 1,
    ".aihaus/contracts/project-bootstrap.md": 4, ".aihaus/conventions.md": 6, ".aihaus/guides/brownfield.md": 1,
    ".aihaus/guides/greenfield.md": 1, ".aihaus/guides/icm.md": 1, ".aihaus/guides/integrity.md": 1,
    ".aihaus/roles/implementer.md": 6, ".aihaus/roles/orchestrator.md": 8, ".aihaus/roles/planner.md": 4,
    ".aihaus/roles/researcher.md": 2, ".aihaus/roles/reviewer.md": 5, ".aihaus/roles/verifier.md": 5,
    ".aihaus/rooms/bugfix/CONTEXT.md": 3, ".aihaus/rooms/feature/CONTEXT.md": 6, ".aihaus/rooms/research/CONTEXT.md": 3,
    ".aihaus/tools/evidence-reuse.mjs": 1, ".aihaus/tools/evidence-validate.mjs": 3, ".aihaus/tools/history.mjs": 1,
    ".aihaus/tools/icm-verify.mjs": 1, ".aihaus/tools/init.mjs": 2, ".aihaus/tools/install-manifest.mjs": 2,
    ".aihaus/tools/online-action-gate.mjs": 4, ".aihaus/tools/path-safety.mjs": 5, ".aihaus/tools/refresh.mjs": 7,
    ".aihaus/tools/scope-check.mjs": 3, ".aihaus/tools/task.mjs": 5, ".aihaus/tools/tracker-config.mjs": 1,
  };
  const grown = [
    ".aihaus/contracts/branches.md", ".aihaus/contracts/harness.md", ".aihaus/contracts/ops-safety.md", ".aihaus/conventions.md",
    ".aihaus/roles/implementer.md", ".aihaus/roles/orchestrator.md", ".aihaus/roles/reviewer.md", ".aihaus/roles/verifier.md",
  ];
  assert.equal(Object.keys(history.files).length, 41);
  const addedIn125 = [
    ".aihaus/contracts/adversarial-review.md",
    ".aihaus/contracts/evidence.md",
    ".aihaus/contracts/harness.md",
    ".aihaus/contracts/testing.md",
    ".aihaus/roles/implementer.md",
    ".aihaus/roles/orchestrator.md",
    ".aihaus/roles/reviewer.md",
    ".aihaus/roles/verifier.md",
    ".aihaus/rooms/bugfix/CONTEXT.md",
    ".aihaus/rooms/feature/CONTEXT.md",
  ];
  assert.equal(history.files[testing].length, 1);
  for (const [file, digests] of Object.entries(history.files)) {
    assert.equal(digests.length, (base[file] ?? 0) + (grown.includes(file) ? 1 : 0) + (addedIn125.includes(file) ? 1 : 0), file);
    assert.deepEqual(digests, [...new Set(digests)].sort(), file);
  }
});

test("T-19 history keeps the 1.23.0 digests and excludes current 1.25.0 changes", async () => {
  const history = JSON.parse(await readRoot("pkg/adapters/managed-history.json"));
  for (const [file, digest] of Object.entries({
    ".aihaus/contracts/branches.md": "20b2db5ee24ce3f0ba3b6f1a5fde65f3bd054c7e8f7d686d14923a2f3eb027bb",
    ".aihaus/contracts/harness.md": "ac9bf23f7332835d7d388c29b831b384b139d93b046a27023713845f57c8420f",
    ".aihaus/contracts/ops-safety.md": "eafcde12be1d695f215775ce69c35be559ad9a2118dbfdd09c551cc71cf249c8",
    ".aihaus/conventions.md": "304421e1dfdf9680952461a12713fc5d1dc71cbdde4cc6d6ff015b9e38d76eba",
    ".aihaus/roles/implementer.md": "128fe7db7cbc1ac9ac22d87719bfc7ac1cdb82269bf91d3794137b82d4c73a7d",
    ".aihaus/roles/orchestrator.md": "7ce7372cb0d6d71e7e47295dfd9d5e2687974198c4c73c90c8c8fbca61d7ba10",
    ".aihaus/roles/reviewer.md": "cd4aeae32e12ed7549f3c3af7f0cbac199eaddc1be6df5eca7c4651466dc8312",
    ".aihaus/roles/verifier.md": "08b68611335792a9bcd1ab5ec5104bea0dcbc1567065cbe174e6a32b7c80d3ff",
  })) {
    assert.ok(history.files[file].includes(digest), file);
  }
  const updated = new Set([
    "contracts/adversarial-review.md",
    "contracts/branches.md",
    "contracts/evidence.md",
    "contracts/ops-safety.md",
    "contracts/testing.md",
  ]);
  for (const file of [...new Set([...managed, ...updated])]) {
    assert.equal(history.files[".aihaus/" + file].includes(sha256(await read(file))), !updated.has(file), file);
  }
});

test("T-20 harness rewrites three spots and keeps its anchors", async () => {
  const harness = await read("contracts/harness.md");
  const prose = flat(harness);
  includesAll(prose, [
    "When the reviewer runs in a read-only mode without shell execution, the orchestrator or a separate verifier runs the deterministic checks not covered by reusable evidence with verified provenance on a clean checkout or export of the candidate SHA and supplies the diff, snapshots, and command logs with exit codes.",
    "Only the user's request skips a required pass",
    "each in its own files, running their own tests",
    "It allows one rework from its output; a final judgment pass then reviews the candidate SHA.",
    "Keep orchestration thin: dispatch executors directly, one subagent, CLI run, or host workflow agent per packet or outcome; run the deterministic checks not covered by reusable evidence with verified provenance; and rely on summaries and `tools/scope-check.mjs`.",
  ], "harness");
  assert.equal(count(harness, "testing.md"), 1);
  assert.equal(count(harness, "`testing.md`"), 1);
  assert.ok(harness.split("\n").slice(0, 187).every((line) => !line.includes("P0.2")), "no earlier P0.2");
  assert.ok(markdownLines(harness).length <= 196);
});

test("T-21 harness runs the full suite unless a blocking pre-merge CI covers it", async () => {
  assert.ok(flat(await read("contracts/harness.md")).includes(
    "After all packets, the orchestrator runs the full deterministic suite when no pre-merge remote CI runs it on the candidate SHA and blocks integration; otherwise it runs lean local validation per `testing.md`."));
});

test("T-22 bugfix room aligns steps 4 and 5 only", async () => {
  const text = await read("rooms/bugfix/CONTEXT.md");
  const lines = text.split("\n");
  for (const line of [
    "Use the Two Reads Rule: read this room, then the selected role. Follow only",
    "1. Reproduce the failure or record why reproduction is impossible.",
    "2. Identify root cause, not only the reported symptom.",
    "3. Search for sibling entry points and the same failure class.",
    "4. Add a regression check that fails on the pre-fix behavior, proven only on the new focused test with no regression clones.",
    "5. Fix the narrow root cause. Run new and affected tests, smallest first, through the test runner's fail-fast option, with at least one real integrated test on a critical flow. Broad regression runs in blocking pre-merge remote CI or, lacking it, locally.",
    "6. Challenge completeness and classify pre-existing test debt separately.",
    "7. Record a durable gotcha only when it will prevent recurrence.",
  ]) {
    assert.ok(lines.includes(line), line);
  }
  assert.ok(Math.ceil(text.length / 4) <= 450);
});

test("T-23 feature room keeps its quick path within the budget", async () => {
  const text = await read("rooms/feature/CONTEXT.md");
  const prose = flat(text);
  includesAll(prose, [
    "Two Reads Rule",
    "Start with the [implementer](../../roles/implementer.md).",
    "Escalate per the [orchestrator](../../roles/orchestrator.md) autonomy Inputs.",
    "3. Establish a failing acceptance check on a new focused check; fix minimally.",
    "4. Run new/affected tests smallest first via the test runner's fail-fast option; broader checks run locally only without blocking pre-merge remote CI.",
    "Seek independent review for consequential changes.",
    "external tracker",
    "Quick path: for a covered, low-risk, mechanical edit",
    "without acceptance criteria, an evidence document, status moves, or planning artifacts",
    "unless an accepted project rule requires a full task for every change",
    "Run the checks that cover the edit, then log it with one call",
    "`node .aihaus/tools/task.mjs log --title <what changed> --text <changed files; each command with its exit code; assumed decisions; what was skipped>`",
    "Report the same in the result",
    "A delegated executor returns that text to the task writer instead of logging it",
    "[verifier](../../roles/verifier.md) for evidence and [reviewer](../../roles/reviewer.md) for adversarial review before completion (skip both on the quick path)",
    "With an accepted external tracker, log it where that decision says",
    "An edit that turns out not to be covered, low-risk, and mechanical leaves the quick path: create the task and follow the Path",
    "Auth, payments, destructive actions, schema migrations, secrets, and production work never qualify as quick",
  ], "feature");
  assert.ok(Math.ceil(text.length / 4) <= 450);
  assert.ok(text.length <= 1800);
  assert.ok(markdownLines(text).length <= 80);
});

test("T-24 no normative paragraph repeats across the aligned files", async () => {
  const seen = new Map();
  for (const file of [contract, ...changedRooms, "roles/implementer.md", "roles/verifier.md", "contracts/evidence.md", "contracts/adversarial-review.md"]) {
    for (const block of (await read(file)).split(/\n\s*\n|\n(?=- |\d+\. )/)) {
      const normalized = flat(block).trim().replace(/^(?:- |\d+\. )/, "");
      if (normalized.length < 120 || normalized.split(" ").length < 16) continue;
      assert.equal(seen.get(normalized), undefined, file + " repeats " + seen.get(normalized));
      seen.set(normalized, file);
    }
  }
});

test("T-25 implementer carries rules (a) and (b) in its process", async () => {
  const process = flat(section(await read("roles/implementer.md"), "Process"));
  includesAll(process, [
    "Under `contracts/testing.md`, run only the tests the diff adds or affects, newest and smallest first, and stop at the first failure with the test runner's fail-fast option.",
    "A critical flow gets at least one real integrated test, not only mocks.",
    "Prove the failure before the fix only on the new focused test, with no clones that carry regression blocks.",
    "Mutation testing runs only for the highest-risk delivery class on an explicit security or product request, as one consolidated run.",
    "Without pre-merge remote CI that blocks integration, run the full suite locally before the verification gate.",
  ], "implementer");
});

test("T-26 verifier reuses proven evidence and runs real gaps", async () => {
  const text = await read("roles/verifier.md");
  const prose = flat(text);
  includesAll(prose, [
    "Prove the delivered outcome independently",
    "Separate regressions introduced by the change",
    "clean checkout or export of the candidate SHA",
    "Reuse a proof when its receipt proves provenance and coverage on the same SHA or tree SHA and it fits one of the three reuse cases of the evidence contract.",
    "In a clean checkout of the candidate SHA, run every real coverage gap and each test touched by conflict resolution or integration.",
    "A log that is absent, partial, or from another SHA is a gap to run, not proof; changed content needs a new run.",
    "Return the commands you ran and the logs you inspected, with exit codes, log hashes, and producing SHA and tree SHA.",
    "Reused test proof never replaces your independent judgment, production review, human acceptance, or a migration check.",
    "Close the isolated session immediately on preflight completion or `pass` or `pass_with_notes`",
    "Keep it open only on `fail` for Delta-Only correction",
  ], "verifier");
  assert.equal(count(text, "testing.md"), 1);
});

test("T-27 adversarial review records inspected logs and keeps judgment independent", async () => {
  const text = await read("contracts/adversarial-review.md");
  const prose = flat(text);
  includesAll(prose, [
    "Re-derive the result instead of trusting",
    "run real verification when the claim is executable",
    "Reused evidence informs the verdict and never replaces an independent reading of the change.",
    "A log that is missing, incomplete, or from another SHA is a coverage gap, not evidence.",
    "Different content gets fresh evidence before a verdict relies on it.",
    "Reused evidence covers test proof only; it never replaces review, production review, human acceptance, or a migration check.",
    "A read-only reviewer only names each gap for the orchestrator or a verifier to run.",
    "Mutation test requests follow `testing.md`: highest-risk delivery class only, on explicit request, one consolidated run.",
    "The 3/3 approval on the same candidate SHA, the `[P0]`–`[P3]` matrix, and Delta-Only scope stay unchanged.",
    "commands run and logs inspected, with exit codes, log hashes, and the producing SHA and tree SHA;",
  ], "adversarial-review");
  assert.equal(count(text, "testing.md"), 1);
});

test("T-28 evidence keeps the three reuse cases and adds the log limits", async () => {
  const text = await read("contracts/evidence.md");
  assert.ok(text.includes([
    "Before carrying a proof to a promotion candidate, verify the successful original",
    "execution and its criterion coverage, then prove one of these with Git objects:",
    "",
    "- Identical complete tree SHA.",
    "- A mechanical bump restricted to authorized version fields and exact old/new",
    "  values, with every other path, mode and byte unchanged.",
    "- Disjoint deltas from a common base, each parent approved 3/3 at its frozen",
    "  SHA, and a promotion tree equal to their clean union including file modes",
    "  and removals.",
    "",
    "Overlap, manual resolution, functional changes, or missing proof require a",
    "focused test of the affected delta. For AIHAUS Flow, `.github/workflows/package-release.yml`",
    "runs the full contract regression at release.",
  ].join("\n")));
  const prose = flat(text);
  includesAll(prose, [
    "clean checkout or export",
    "not a degraded check",
    "rerunning what reusable evidence does not cover: missing, edge, or insufficient checks.",
    "Local dev test scope, mutation bounds, and intermediate integration reuse follow `testing.md`.",
    "A project lacking pre-merge remote CI, AIHAUS Flow included, keeps its full regression suite in the local gate.",
    "That reuse adds no case to the three above.",
    "A missing, incomplete, or other-SHA log is a coverage gap, never evidence.",
    "Changed content needs new evidence; an older log no longer covers it.",
    "The receipt lists commands run and logs inspected: exit codes, log hashes, and producing SHA and tree SHA.",
    "Reused evidence covers test proof only. It never replaces judgment, production review, human acceptance, or a migration check.",
  ], "evidence");
  assert.equal(count(text, "testing.md"), 1);
  for (const file of ["roles/verifier.md", "roles/reviewer.md", "contracts/evidence.md", "contracts/adversarial-review.md"]) {
    assert.doesNotMatch(flat(await read(file)), /\b(?:do not|never|must not)\s+(?:re-?run|repeat)\b/i, file);
  }
});

test("T-29 testing contract uses the canonical vocabulary", async () => {
  const prose = flat(await read(contract));
  includesAll(prose, [
    "3/3", "candidate SHA", "acceptance tests", "verification gate", "P0.2", "only adds restrictions",
    "stricter rule prevails", "the test runner's fail-fast option", "highest-risk delivery class",
    "If a project does not define classes",
  ], "vocabulary");
  assert.doesNotMatch(prose, /verify-gate|candidate_sha|--maxfail|--bail|(^|[\s\x60(])-x\b|\bpytest\b|\bjest\b|Tier 3|\bFaixa\b/i);
});
