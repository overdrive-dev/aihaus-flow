import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { markdownLines, verifyIcm } from "../../pkg/.aihaus/tools/icm-verify.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const packageRoot = path.join(root, "pkg", ".aihaus");
const read = async (relative) => (await readFile(path.join(packageRoot, relative), "utf8")).replace(/\r\n/g, "\n");
const flat = (text) => text.replace(/\s+/g, " ");
const rooms = ["feature", "bugfix", "research"].map((room) => `rooms/${room}/CONTEXT.md`);

function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, heading);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

test("autonomy contract states the six rules in order", async () => {
  const text = await read("contracts/autonomy.md");
  const headings = text.match(/^## .+$/gm);
  assert.deepEqual(headings, [
    "## Autonomy boundary",
    "## Rule 1: Permanent restricted deploy and migration path",
    "## Rule 2: Safe additive migrations",
    "## Rule 3: Low-risk operational permissions",
    "## Rule 4: Autonomous dev and staging",
    "## Rule 5: Owner escalation filter",
    "## Rule 6: Owner-prefixed cards",
  ]);
  assert.match(text, /^# Contract: autonomy\n/);
  assert.ok(markdownLines(text).length <= 200, "L3 contract line limit");

  const boundary = flat(section(text, "Autonomy boundary"));
  for (const anchor of ["only the owner may widen them", "never grant a permission that the host or provider does not already enforce",
    "environment isolation, or external containment", "agent decision with the rule number, evidence, and rollback",
    "Never mix agent decisions into the owner's business decision cards"]) {
    assert.ok(boundary.includes(anchor), anchor);
  }

  const rule1 = flat(section(text, "Rule 1: Permanent restricted deploy and migration path"));
  for (const anchor of ["private, encrypted storage location", "no permission to delete its history",
    "by the SRE on the target host", "checked by the infrastructure auditor", "returns to the owner"]) {
    assert.ok(rule1.includes(anchor), anchor);
  }
});

test("safe additive migrations keep the exact limits and the owner list", async () => {
  const rule2 = section(await read("contracts/autonomy.md"), "Rule 2: Safe additive migrations");
  const lines = rule2.split("\n");
  assert.ok(flat(rule2).includes("The PO, RM, SRE, and infrastructure auditor approve a safe additive migration together, without the owner"));
  const list = (after) => {
    const start = lines.findIndex((line) => line.includes(after));
    assert.notEqual(start, -1, after);
    const items = [];
    let index = start;
    while (!lines[index].startsWith("- ")) index += 1;
    for (; index < lines.length && lines[index] !== ""; index += 1) {
      if (lines[index].startsWith("- ")) items.push(lines[index].slice(2));
      else items[items.length - 1] += " " + lines[index].trim();
    }
    return items;
  };
  assert.deepEqual(list("limits itself to the following changes"), [
    "create a new table;",
    "add an optional (`NULL`) column;",
    "create an index `CONCURRENTLY`;",
    "add a row-level security (RLS) rule to a table that is not yet in use.",
  ]);
  assert.deepEqual(list("meet every condition below"), [
    "validated in `staging`;",
    "an automatic snapshot taken before it runs;",
    "`lock_timeout <= 5s` and `statement_timeout <= 8s`;",
    "production writes never stopped; the database queues them naturally.",
  ]);
  assert.ok(flat(rule2).includes("The owner decides, through project governance with three options, any migration that requires one of these"));
  assert.deepEqual(list("any migration"), [
    "any `DROP`;",
    "a type change, or a change to a column in use;",
    "a heavy backfill;",
    "irreversible deletion of data;",
    "a real need to pause production writes or make the production API unavailable.",
  ]);
  assert.equal(rule2.match(/lock_timeout/g).length, 1);
  assert.equal(rule2.match(/statement_timeout/g).length, 1);
});

test("operational permissions, environments, escalation and owner prefix", async () => {
  const text = await read("contracts/autonomy.md");
  const rule3 = flat(section(text, "Rule 3: Low-risk operational permissions"));
  for (const anchor of ["classifies the risk as low and the change as 100% reversible", "backup of the previous state or policy",
    "program/portfolio management approves alone", "read-only permissions;", "privilege reductions;",
    "operational adjustments inside an already approved mission.", "None of them may widen the mission's target or deadline."]) {
    assert.ok(rule3.includes(anchor), anchor);
  }

  const rule4 = flat(section(text, "Rule 4: Autonomous dev and staging"));
  assert.ok(rule4.includes("`dev` and `staging` are 100% autonomous."));
  assert.ok(rule4.includes("unless it brings a new cost, a new external credential, or a proven production risk."));
  assert.ok(rule4.includes("Environment isolation and external containment remain mandatory in both environments."));

  const rule5 = section(text, "Rule 5: Owner escalation filter");
  const items = [...rule5.matchAll(/^- \(([a-e])\) (.+)$/gm)];
  assert.deepEqual(items.map(([, letter]) => letter), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(items.map(([, , text]) => text.split(/[;:,]/)[0]), [
    "money or new financial spending", "real production data", "customer copy or communication",
    "medium or high security risk", "strategic priority",
  ]);
  assert.ok(flat(rule5).includes("Management (program/portfolio management) and the PO decide everything else"));
  assert.ok(flat(rule5).includes("record each one as an agent decision"));

  const rule6 = flat(section(text, "Rule 6: Owner-prefixed cards"));
  assert.ok(rule6.includes("The prefix is configurable in the project's accepted decisions; the default is `VIC:`."));
  assert.ok(rule6.includes("advance through the technical gates without human acceptance"));
  assert.ok(rule6.includes("Hold one only when the owner explicitly marks it as held"));
});

test("autonomy routing stays agnostic and inside the ICM graph", async () => {
  const coupling = /\b(?:OpenBot|Nora|AWS|S3|EC2|Victor|Gustavo|Paulo|Marco|Claude|Codex|Anthropic|OpenAI|Gemini|SQLite|rowid)\b|\bagent-[0-9a-f]|\b(?:dec|run)-\d{8}|C:\\Users|portfolio_decisoes|start_task|send_message/i;
  const touched = ["contracts/autonomy.md", "contracts/harness.md", "contracts/ops-safety.md", "roles/orchestrator.md", ...rooms];
  for (const file of touched) assert.doesNotMatch(await read(file), coupling, file);
  assert.doesNotMatch(await read("contracts/autonomy.md"), /Victor/);

  const orchestrator = await read("roles/orchestrator.md");
  assert.ok(orchestrator.includes("| Contract | `.aihaus/contracts/autonomy.md` | Autonomy boundary | Owner escalation and standing approvals |"));
  assert.ok(orchestrator.includes("`contracts/autonomy.md`"));
  assert.ok(markdownLines(orchestrator).length <= 50);
  for (const file of ["contracts/harness.md", "contracts/ops-safety.md"]) {
    const text = await read(file);
    assert.ok(text.includes("`autonomy.md`"), file);
    assert.doesNotMatch(text, /[/#]autonomy\.md|autonomy\.md#/, file);
    assert.ok(markdownLines(text).length <= 200, file);
  }
  assert.match(flat(await read("contracts/harness.md")), /owner prefix \(default `VIC:`\) need no human acceptance at technical gates/);
  assert.doesNotMatch(await read("MAP.md"), /autonomy\.md/);
  for (const file of rooms) {
    const text = await read(file);
    assert.doesNotMatch(text, /autonomy\.md|contracts\//, file);
    assert.ok(text.includes("[orchestrator](../../roles/orchestrator.md)"), file);
    assert.ok(markdownLines(text).length <= 80, file);
  }

  const result = await verifyIcm(root, { packageLayout: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
});
