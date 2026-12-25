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
const contract = "contracts/parallelism.md";
const roles = ["orchestrator", "implementer", "reviewer", "verifier"].map((role) => `roles/${role}.md`);
const rooms = ["feature", "bugfix", "research"].map((room) => `rooms/${room}/CONTEXT.md`);
const neighbors = ["contracts/harness.md", "contracts/ops-safety.md", ...roles];

function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, heading);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

function includesAll(text, anchors, label) {
  for (const anchor of anchors) assert.ok(text.includes(anchor), label + ": " + anchor);
}

// Each default appears once, in the contract table, as an exact code span.
const defaults = {
  "Replenishment floor (active fronts)": ["`6 fronts`", "1 or more, with no upper bound"],
  "Below-floor wait": ["`3 min`", "1 minute or more"],
  "Replenishment cooldown": ["`10 min`", "1 minute or more"],
  "Replenishment backoff": ["`30 min after 3 identical triggers`", "10 minutes or more, after 2 or more identical triggers"],
  "Failed-stage cooldown": ["`20 min`", "5 minutes or more"],
  "Refinement pre-buffer": ["`2-3 cards`", "1 card or more"],
  "Post-delivery sweep": ["`5 min`", "1 minute or more"],
  "Idle concluded-session window": ["`1 h`", "15 minutes or more"],
  "Active operational state limit": ["`30 KB`", "30 to 50 KB"],
  "Automatic retry guardrail": ["`1 retry` per execution", "fixed; not configurable"],
};

test("PAR-01 parallelism contract has a frozen outline within the L3 budget", async () => {
  const text = await read(contract);
  assert.match(text, /^# Contract: parallelism\n/);
  assert.deepEqual(text.match(/^## .+$/gm), [
    "## Scope and defaults",
    "## Slot replenishment",
    "## Failed pipeline stage",
    "## Refinement pre-buffer",
    "## Parallel sessions and closure",
    "## Compact operational state",
    "## Parallel release sessions",
    "## Transient failure retry",
  ]);
  assert.ok(markdownLines(text).length <= 200, "L3 contract line limit");
});

test("PAR-02/03 slot replenishment is a zero-token watcher that never caps agents", async () => {
  const text = await read(contract);
  const replenish = flat(section(text, "Slot replenishment"));
  includesAll(replenish, [
    "A zero-token watcher, a deterministic scheduled check that spends no tokens, counts the active fronts.",
    "When the active fronts stay below the replenishment floor for the below-floor wait and the queue has ready work, it notifies the queue owner",
    "does not trigger without a queue",
    "the watcher waits for the replenishment cooldown",
    "Repeated identical triggers switch it to the replenishment backoff",
    "The floor is a target, not a limit.",
    "never imposes a cap on agents or sessions",
  ], "replenishment");
  assert.doesNotMatch(text, /(?:at most|maximum of|no more than|up to) \d+ (?:agents?|sessions?)/i);
});

test("PAR-04 a Failed pipeline stage triggers unblocking without naming a provider", async () => {
  const text = await read(contract);
  const failed = flat(section(text, "Failed pipeline stage"));
  includesAll(failed, [
    "When a pipeline stage reports `Failed`, the watcher notifies the owner of the affected front to unblock it",
    "only after the failed-stage cooldown",
    "holds no deploy or provider credentials",
  ], "failed stage");
  assert.doesNotMatch(text, /AWS|Azure|GCP|Google Cloud|CodePipeline|GitHub Actions|Jenkins|Vercel|CircleCI|GitLab|RetryStageExecution/i);
});

test("PAR-05 refined cards stay buffered and each front runs in its own isolated session", async () => {
  const text = await read(contract);
  const buffer = flat(section(text, "Refinement pre-buffer"));
  includesAll(buffer, [
    "Keep the refinement pre-buffer of refined, ready cards ahead of execution",
    "The main coordination session stays light",
    "Each card or front runs in its own isolated session",
    "read-only refinement, both decision gates (Peneira 1 and Peneira 2), and its worktree",
    "in parallel with each other and with incident work",
  ], "pre-buffer");
  assert.doesNotMatch(text, /one (?:card|refinement) at a time|serially/i);
});

test("PAR-06/07 sessions have only physical limits and close without losing history", async () => {
  const text = await read(contract);
  const sessions = section(text, "Parallel sessions and closure");
  const prose = flat(sessions);
  includesAll(prose, [
    "Open one isolated session per independent card, front, or incident.",
    "There is no artificial session limit.",
    "The only limits are physical: one isolated worktree per writing front, the shared lock for heavy test suites, and host capacity.",
    "Session closure follows the Safety rules in `harness.md`",
    "End the session in the same turn as its outcome: delivery, `pass`, `pass_with_notes`, completed preflight, publication, pause, replacement, or technical cleanup.",
    "Closing keeps the full history, and rework reopens the same session.",
    "A judgment session stays open only on `fail`, for Delta-Only correction.",
    "When a new dispatch opens, first sweep the dispatcher's own concluded sessions.",
    "a session still open after the post-delivery sweep",
    "a concluded session with no active run after the idle concluded-session window",
  ], "sessions");
  // I5: closure uses no destructive verb.
  assert.doesNotMatch(sessions, /\b(?:delete|remove|destroy|kill|purge|wipe|erase|prune)\b/i);
  assert.doesNotMatch(text, /delete (?:the )?history|close .* on fail/i);
  // The harness keeps the session-closure block; the contract only points to it.
  const harness = flat(await read("contracts/harness.md"));
  assert.ok(harness.includes("Keep them open only on `fail` for Delta-Only correction."));
  assert.equal(count(flat(text), "Author and orchestrator close their sessions"), 0);
});

test("PAR-08 / I5 active operational state stays compact and archives before pruning", async () => {
  const text = await read(contract);
  const compact = section(text, "Compact operational state");
  const prose = flat(compact);
  includesAll(prose, [
    "within the active operational state limit",
    "move older entries under `archive/` in the ignored local state directory, verify the moved copy, and only then prune them",
    "Periodic keys, such as the last check, the current count, and the next trigger, overwrite their previous value.",
    "never append-only, never accumulates one entry per round, and never keeps an unlimited history",
    "never applies to the delivery ledger in `history/deliveries.jsonl` or to receipts; both stay append-only",
  ], "compact state");
  assert.ok(prose.indexOf("move older entries") < prose.indexOf("verify the moved copy"));
  assert.ok(prose.indexOf("verify the moved copy") < prose.indexOf("only then prune"));
  // archive/ appears only as a relative code span, never as a link or absolute path.
  assert.equal(count(text, "archive/"), count(text, "`archive/`"));
  assert.doesNotMatch(text, /\]\([^)]*archive|\.aihaus\/state/);
  // The managed .gitignore block keeps the local state directory out of version control.
  assert.match(await readRoot("pkg/setup.mjs"), /\.aihaus\/state\/\\n/);
});

test("PAR-09 release work runs in parallel staging and production sessions", async () => {
  const text = await read(contract);
  const release = flat(section(text, "Parallel release sessions"));
  includesAll(release, [
    "The main coordination session only triages release work.",
    "Run `staging` and `production` in two parallel isolated sessions, one per environment",
    "Neither environment's session waits behind the other's",
    "Each session still applies the approvals and containment in `ops-safety.md`.",
  ], "release sessions");
  assert.doesNotMatch(text, /one environment at a time|serialize/i);
});

test("PAR-10 / I1 automatic retry is a fixed single retry for transient dev and staging failures", async () => {
  const text = await read(contract);
  const retry = flat(section(text, "Transient failure retry"));
  includesAll(retry, [
    "An execution may retry automatically at most once, under the retry guardrail,",
    "only after a transient failure or flaky result in a `Test` or `Build` stage of `dev` or `staging`, within Rules 3 and 4 of `autonomy.md`",
    "Never retry a deploy, a migration, or any `production` stage automatically without a diagnosis.",
    "A second failure ends retries and goes to diagnosis.",
  ], "retry");
  assert.doesNotMatch(text, /lock_timeout|100% autonomous/i);
  const ops = flat(await read("contracts/ops-safety.md"));
  assert.ok(ops.includes("the automatic retry guardrail for transient failures follow `parallelism.md`"));
});

test("PAR-11 each default lives once in the contract table and nowhere else", async () => {
  const text = await read(contract);
  const scope = section(text, "Scope and defaults");
  const rows = new Map([...scope.matchAll(/^\| ([^|]+?) \| ([^|]+?) \| ([^|]+?) \|$/gm)]
    .slice(2).map(([, setting, value, range]) => [setting, [value, range]]));
  assert.deepEqual(Object.fromEntries(rows), defaults);
  const others = await Promise.all(neighbors.map(read));
  for (const [value] of Object.values(defaults)) {
    const token = value.match(/`[^`]+`/)[0];
    assert.equal(count(text, token), 1, token);
    others.forEach((other, index) => assert.equal(count(other, token), 0, neighbors[index] + " " + token));
  }
  for (const [index, other] of others.entries()) {
    assert.doesNotMatch(other, /\b\d+ ?(?:min|minutes?)\b|\bKB\b|\b\d+ fronts\b/, neighbors[index]);
  }
  // Outside the table, sections name settings instead of repeating values.
  const body = text.slice(text.indexOf("\n## Slot replenishment\n"));
  assert.doesNotMatch(body, /\b\d+ ?(?:min|minutes?|h|hours?|KB|fronts|cards|retries|retry)\b/);
});

test("PAR-12/13 overrides stay inside an explicit range and never create a cap", async () => {
  const text = await read(contract);
  const scope = flat(section(text, "Scope and defaults"));
  assert.equal(count(flat(text), "configurable in the project's accepted decisions"), 1);
  assert.ok(scope.includes("Each default is configurable in the project's accepted decisions within its valid range."));
  assert.ok(scope.includes("| Setting | Default | Valid range |"));
  includesAll(scope, [
    "An override outside its valid range is refused and the default stays in force.",
    "an active operational state limit below 30 or above 50 KB",
    "a replenishment floor below 1",
    "any retry count above the retry guardrail, which is fixed",
    "No override creates a cap on agents or sessions.",
    "It never widens an approval, a gate, or a containment rule",
  ], "overrides");
});

test("PAR-14 the excluded batching item stays out of the contract", async () => {
  assert.doesNotMatch(await read(contract), /SUPERSEDED|superseded|dev batch|batch(?:ed)? (?:to|in) dev|\blote\b/i);
  // The harness already uses "superseded" for memory entries; neighbors only must not gain the excluded item.
  for (const file of neighbors) {
    const text = await read(file);
    assert.doesNotMatch(text, /SUPERSEDED/, file);
    assert.doesNotMatch(text, /dev batch|batch(?:ed)? (?:to|in) dev|\blote\b/i, file);
  }
});

test("PAR-15/16 / I3 contract and touched files stay agnostic", async () => {
  const coupling = /\b(?:OpenBot|Nora|AWS|S3|EC2|Victor|Gustavo|Paulo|Marco|Claude|Codex|Anthropic|OpenAI|Gemini|SQLite|rowid)\b|\bagent-[0-9a-f]|\b(?:dec|run)-\d{8}|C:\\Users|portfolio_decisoes|start_task|send_message|codepipeline|RetryStageExecution/i;
  for (const file of [contract, ...neighbors]) assert.doesNotMatch(await read(file), coupling, file);
  const text = await read(contract);
  assert.doesNotMatch(text, /OpenBot|Nora|Victor|Gustavo|Paulo|Marco|\bagent-|\bdec-|\brun-|rowid|C:\\Users|start_task|close_task|message_task|send_message|Vigia|P0\.2|Tech Lead|Release Manager/i);
  assert.doesNotMatch(text, /https?:\/\/|\barn:|[A-Za-z]:\\|~\/|\/home\/|\/Users\//i);
  assert.doesNotMatch(text, /Opus|Sonnet|Haiku|Fable|GPT|Gemini|Llama|Mistral|Claude|Codex|Anthropic|OpenAI|\bmodels?\b/i);
  assert.match(await read("contracts/harness.md"), /Model selection follows the selected project profile\./);
  // The legacy tracker marker stays only where the harness already documents it.
  assert.equal(count(await read("contracts/harness.md"), "Task authority: external"), 1);
  for (const file of [contract, "contracts/ops-safety.md", ...roles]) {
    assert.doesNotMatch(await read(file), /Task authority: external/, file);
  }
});

test("PAR-17 harness and ops-safety point to the contract as a bare peer within budget", async () => {
  for (const [file, limit] of [["contracts/harness.md", 199], ["contracts/ops-safety.md", 200]]) {
    const text = await read(file);
    assert.ok(text.includes("`parallelism.md`"), file);
    assert.doesNotMatch(text, /[/#]parallelism\.md|parallelism\.md#/, file);
    assert.ok(markdownLines(text).length <= limit, file);
  }
  assert.ok(flat(await read("contracts/harness.md")).includes(
    "Slot replenishment, parallel sessions, compact operational state, and transient failure retries follow `parallelism.md`."));
  const text = await read(contract);
  for (const peer of ["harness.md", "ops-safety.md", "autonomy.md"]) {
    assert.ok(text.includes("`" + peer + "`"), peer);
    assert.doesNotMatch(text, new RegExp("[/#]" + peer.replace(".", "\\.") + "|" + peer.replace(".", "\\.") + "#"), peer);
  }
});

test("PAR-18 four roles route to the contract through their Inputs", async () => {
  const rows = {
    "roles/orchestrator.md": "| Contract | `.aihaus/contracts/parallelism.md` | Slot replenishment | Parallel fronts, sessions and compact state |",
    "roles/implementer.md": "| Contract | `.aihaus/contracts/parallelism.md` | Transient failure retry | Automatic retry guardrail |",
    "roles/reviewer.md": "| Contract | `.aihaus/contracts/parallelism.md` | Parallel sessions and closure | Isolated session closure |",
    "roles/verifier.md": "| Contract | `.aihaus/contracts/parallelism.md` | Parallel sessions and closure | Isolated session closure |",
  };
  const headings = (await read(contract)).match(/^## .+$/gm);
  for (const [file, row] of Object.entries(rows)) {
    const text = await read(file);
    const lines = text.split("\n");
    assert.equal(lines.filter((line) => line === row).length, 1, file);
    assert.equal(headings.filter((heading) => heading === "## " + row.split(" | ")[2]).length, 1, file);
    assert.equal(count(text, "parallelism.md"), 1, file);
  }
  const implementer = (await read("roles/implementer.md")).split("\n");
  const execution = implementer.indexOf("| Contract | `.aihaus/contracts/harness.md` | Execution | Work scope and acceptance |");
  assert.equal(implementer[execution + 1], rows["roles/implementer.md"]);
  assert.ok(markdownLines(await read("roles/orchestrator.md")).length <= 50);
  assert.equal((await readdir(path.join(packageRoot, "roles"))).length, 6);
});

test("PAR-19 the map and rooms stay untouched by the contract", async () => {
  assert.doesNotMatch(await read("MAP.md"), /parallelism/);
  for (const file of rooms) {
    const text = await read(file);
    assert.doesNotMatch(text, /parallelism/, file);
    assert.ok(Math.ceil(text.length / 4) <= 450, file);
  }
});

test("PAR-20 the package ICM graph verifies", async () => {
  const result = await verifyIcm(root, { packageLayout: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.ok(result.checked.includes("pkg/.aihaus/contracts/parallelism.md"));
});

test("PAR-21 setup, inventory and runner register the contract and its test", async () => {
  const setup = await readRoot("pkg/setup.mjs");
  assert.ok(setup.includes('  ".aihaus/contracts/autonomy.md",\n  ".aihaus/contracts/parallelism.md",\n'));
  assert.equal(count(setup, ".aihaus/contracts/parallelism.md"), 1);
  assert.ok((await readdir(path.join(packageRoot, "contracts"))).includes("parallelism.md"));
  const runner = await readRoot("tools/run-contract-tests.mjs");
  assert.ok(runner.includes('  "tests/contracts/autonomy.test.mjs",\n  "tests/contracts/parallelism.test.mjs",\n'));
  assert.doesNotMatch(runner, /upgrade-parallelism/);
});

test("PAR-22 / I4 version is 1.24.0 and managed history only grows", async () => {
  assert.equal((await readRoot("pkg/VERSION")).trim(), "1.24.0");
  assert.equal(JSON.parse(await readRoot("pkg/package.json")).version, "1.24.0");
  const history = JSON.parse(await readRoot("pkg/adapters/managed-history.json"));
  for (const commit of ["06eda798c9d154d40ebd0021eb7d62ec9388cab1", "50849563129fea99de6d3ae7e358a7d5a17c69f0",
    "b87d4bd77cbee598d98711180c82c46596751f34"]) {
    assert.ok(history.commits.includes(commit), commit);
  }
  assert.ok(!history.versions["1.21.0"].includes(".aihaus/contracts/parallelism.md"));
  assert.ok(!history.versions["1.21.0"].includes(".aihaus/contracts/autonomy.md"));
  // 1.22.0 ships the 35 files of 1.21.0 plus the two new contracts, sorted.
  const shipped = history.versions["1.22.0"];
  assert.equal(shipped.length, 37);
  assert.deepEqual(shipped, [...history.versions["1.21.0"], ".aihaus/contracts/autonomy.md",
    ".aihaus/contracts/parallelism.md"].sort());
  // LF digests of the files that changed after the autonomy commit in the parallelism commit.
  for (const [file, digest] of Object.entries({
    ".aihaus/contracts/harness.md": "0fba1216470ef599d5e8a72174aba54b11c34a15aedbb996e63f5d99e3240732",
    ".aihaus/contracts/ops-safety.md": "dc42a6d6b607dc3b50f1cf3dedb0125a9e847697d5772cd8565f4e82ceef538a",
    ".aihaus/contracts/parallelism.md": "249078eccbcb2199eecf89cd4e663935b2b4fbef84bbb54ff5323033b22a0e10",
    ".aihaus/roles/implementer.md": "aa395261f4fd15123e148e2461ac1c35c8ebc0f703ae41e0f3b2e9c3ada7758e",
    ".aihaus/roles/orchestrator.md": "65537066343fff04707b6d7b0a4c2666dcafc362884777a700de98d740ef0740",
    ".aihaus/roles/reviewer.md": "427d8d55233a97e0582ab3086898d44fb58faad7bd80a8983d033c13402bf905",
    ".aihaus/roles/verifier.md": "9acd4f79db6f633ecb8bc06f5450dbb32a9e56d72117847400c62a19adb0b78a",
  })) {
    assert.ok(history.files[file].includes(digest), file);
  }
  // LF digests of the files that changed after 1.21.0 in the autonomy commit.
  for (const [file, digest] of Object.entries({
    ".aihaus/contracts/autonomy.md": "3769475f15cfa92f82adfc3501ab385285e6c55629c6daa19e39eb937fad807a",
    ".aihaus/contracts/harness.md": "ee80e23d4b1680c88aaff18d91de93eb1e543b64f3b962bd4aef008f8a985b9b",
    ".aihaus/contracts/ops-safety.md": "1e3634d8c1c2258e8b4e30df38987ecf14ed8a0a3826209e71b070fe3f6617c5",
    ".aihaus/roles/orchestrator.md": "cf58f5c60ddf1b1ba525dea444d160829ca6bf2196e8358b799f947b51e9bf1a",
    ".aihaus/rooms/bugfix/CONTEXT.md": "de111fcb1d5c0dac3057c45e37597e0a531c6dd4e1c02616e767c6e80cf0cbfd",
    ".aihaus/rooms/feature/CONTEXT.md": "03cf95e97cae4c4c07dbf85ac19095f11c520ec49eb117c7bcb690e8f5c596f0",
    ".aihaus/rooms/research/CONTEXT.md": "c50afd178ca0f9df1768fb74258063498cadb371c8a13c74a8c8a9a5a631d760",
  })) {
    assert.ok(history.files[file].includes(digest), file);
  }
  for (const [file, digests] of Object.entries(history.files)) {
    assert.deepEqual(digests, [...new Set(digests)].sort(), file);
  }
  for (const file of ["pkg/adapters/managed-history.json", "UPGRADE.md", "pkg/CHANGELOG.md"]) {
    assert.doesNotMatch(await readRoot(file), /d05f9af/, file);
  }
});

test("I2 gates, approvals and physical limits remain intact", async () => {
  const ops = flat(await read("contracts/ops-safety.md"));
  includesAll(ops, [
    "separate from the independent 3/3 gate (technical review, QA and security)",
    "Production, destructive, or secret-touching actions require explicit human approval and the appropriate external containment.",
  ], "ops-safety");
  const harness = flat(await read("contracts/harness.md"));
  includesAll(harness, [
    "Production, destructive, or secret-touching work requires explicit approval and external containment.",
    "never by the agent that wrote that candidate",
  ], "harness");
  const text = flat(await read(contract));
  assert.ok(text.includes("never replaces the independent review, QA, and security passes"));
});
