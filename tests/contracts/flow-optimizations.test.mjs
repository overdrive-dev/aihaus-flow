import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { markdownLines, verifyIcm } from "../../pkg/.aihaus/tools/icm-verify.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const base = "ff55ced7ee5f0ec56881a590d9c38c6e7cf37ae9";
const prefix = "pkg/.aihaus/contracts/";
const contractNames = ["adversarial-review", "branches", "evidence", "ops-safety", "testing"];
const contracts = contractNames.map((name) => prefix + name + ".md");
const releaseFiles = [
  "README.md", "UPGRADE.md", "pkg/CHANGELOG.md", "docs/architecture.md",
  "pkg/adapters/managed-history.json", "pkg/package.json", "pkg/VERSION", "tools/run-contract-tests.mjs",
];
const read = async (file) => (await readFile(path.join(root, file), "utf8")).replace(/\r\n/g, "\n");
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const releaseUrl = "https://github.com/overdrive-dev/aihaus-flow/releases/download/v1.25.0/aihaus-flow-v1.25.0.tgz";
const neutrality = /verify-gate|candidate_sha|\bFaixa\b|\bTier 3\b|\b(OpenBot|Factory|Nora|Victor|Gustavo|Paulo|Marco|rowid)\b|PM Global|§13|13\.(13|14)\b|aihaus-(worktree|batch-planner|test-queue)|check_aihaus_|queue\.db|dev-int|card-dev|\b3:1\b|\b(30|90) min\b|sqlite|\b(pytest|jest|vitest|mocha|playwright|cypress|phpunit|karma|rspec)\b|--maxfail|--bail|--fail-fast|(^|[\s\x60"('])-x\b|start_task|close_task|message_task|send_message|\b(dec|run)-\d{8}|\bPT-|\bagent-[0-9a-f]|[A-Z]:[\\/]|\/(?:home|Users)\/|https?:\/\//i;
const legacyLines = {
  "README.md": [
    "22c5e2245ddbc195f77789767506d42cc03048f24efbd4eabe45f38ce0735d67",
    "8836d6e5dd2afe14fddd4d8185fc4dbc78fb7c82f23c9d74f9eb1ef96a6c6941",
    "c56c7e1bc9a2006cc77a492f9dff622814308ea56b48a10c1012252ad9499e6e",
    "7df85a551cca36aa4e50e39fad97b08d04821f147ad31dcab53eafae0eccb2a8",
    "14469cac832bd30dce2c392417af8b84b9f615a80b0c39ee914eb6c58f346f55",
    "ae05b070916c60d287fbc98a06ed9e3ee3d2fe3035c730141d913b432e2d225c",
    "69cc618c9b4dbd25f0870124ab96896e6285522e64f01cf89b482e85f81da072",
    "27b0b64b7934367e069ded782fc7e637a1a1fc54c879e20298f346d3dc4e91de",
  ],
  "UPGRADE.md": [
    "9b5e9715449adbc3f9bc974cebc12d90cea35f32176157d887d2fa0581c2ad0e",
    "96c71fbba42dc0883f7820de57ae73eab4f1a2acb74ffb9055b4950e1e2eb03a",
    "c61c86f3bd9d02360c399717a161921d08961f99fafddb0df06e8379dc811d76",
    "1a2bb2fe6234b84b40de3879689feb1632fc3ae685173ef2b9542dacfb71bc32",
  ],
  "pkg/CHANGELOG.md": [
    "19da4c79bd527657ea442b1cca93697570fa193e36f1f858155c281b36450a0e",
    "19da4c79bd527657ea442b1cca93697570fa193e36f1f858155c281b36450a0e",
    "19da4c79bd527657ea442b1cca93697570fa193e36f1f858155c281b36450a0e",
    "57006ac661e870c6463afe26f163e9b888e416f5947cb585eaf865467ed181e3",
    "680c9d04d8ea26e72399fdd87e3c9c0255eb63231594f9dfb85f5077595bf50c",
    "f153984735b8676369d957e7fb3c037f6b0df4cbee27374b095e781e4ce729a5",
    "eddff0d39319892ec72682ac8d9a259463df9f5286cc71359b80b9c05d20119f",
    "c0d73af83f13bdc1bbd0949f8e1ccfce844e09b5b3d3ba8b800fba6ced49fee5",
  ],
  "docs/architecture.md": [
    "cd96b82a5f8f43fbb307ea214b1bdbf2fba71d990a13aaab0518ae3d6c9df727",
    "a20acfd7d0f03277fdabaca9bf561eeef7a339fa961889bac0ed5257c9447b17",
  ],
  "pkg/package.json": [
    "6e68d6247d8ded5ed7e2afb813b382427d10885997960d746de79735857e21f7",
  ],
};
const recorded = {
  ".aihaus/contracts/adversarial-review.md": "b8e73868924729f7634e3604572802837f332f500728760527f29c8a1087b452",
  ".aihaus/contracts/evidence.md": "8a61f42b03aa5dc4b2072d73c4bac682c9f0ae1552a115b7e3bfc23ecfcaa403",
  ".aihaus/contracts/harness.md": "59badf4b0b2c166cc3853eeff205cd7ef5fb3643f0533116edfb12e80c0b54fe",
  ".aihaus/contracts/testing.md": "c5697ae7d5ccd6e040ae39a9ab414ce6e3ea366168fe5e23e2a51df153cb20db",
  ".aihaus/roles/implementer.md": "9aebee1b78df67eff328b9ac1152f21eb7b53722f8b15e8388f1ddf6e919fd4c",
  ".aihaus/roles/orchestrator.md": "50a4b5b4b610656f6f2843cc3b6daa17ed1a93ace877d798d886755d378ad04e",
  ".aihaus/roles/reviewer.md": "ec1c2c0fe63b082b87c147f2d1e00c1d618674e65cda4af85fe2a8840557de6a",
  ".aihaus/roles/verifier.md": "a9c2f9793dddc75d262020042a24b1e92430dd5e0e95b2037500dc9d5b74941e",
  ".aihaus/rooms/bugfix/CONTEXT.md": "2df9617846053eff027ff6a309e700571f798e3690ddf26c63416d830774edbd",
  ".aihaus/rooms/feature/CONTEXT.md": "ae4f9eb673ab58d4ef863ee51fcb74c8ff0f7dccc3d0e6bf485b7481edf2c443",
};

function section(text, heading) {
  const marker = "\n## " + heading + "\n";
  const start = text.indexOf(marker);
  assert.notEqual(start, -1, heading);
  return text.slice(start + marker.length).split("\n## ")[0].replace(/\s+/g, " ").trim();
}

function includesAll(text, anchors) {
  for (const anchor of anchors) assert.ok(text.includes(anchor), anchor);
}

test("FO-01 clean reanchor carries three verdicts only with independent proof", async () => {
  const review = await read(contracts[0]);
  const receipt = section(review, "Verdict receipt");
  const reuse = section(review, "Clean reanchor review reuse");
  includesAll(receipt, ["git range-diff", "git patch-id --stable"]);
  includesAll(reuse, [
    "every clean reanchor onto an advanced base", "takes precedence over Verdict receipt",
    "rebases and cherry-picks with equivalent patch-id or range-diff results",
    "base changes another line in the same functional file, reject reuse and require a new 3/3 even for an identical patch",
    "three valid independent approvals from the same source candidate SHA",
    "line-by-line identity of the functional diff", "no functional conflict or manual conflict resolution",
    "orthogonality in both directions", "compare the files changed by the base advance with the delivery’s functional files",
    "verify on the reanchored side that those files were untouched by the base advance",
    "guard fails closed if either comparison is inconclusive",
    "Exclude only a pure mechanical version bump or a controlled test registration change",
    "no functional effect and no loss of test coverage",
    "complete batch manifest, disjoint functional files, no adaptation commits",
    "all three independent approvals for each member from that member’s same source candidate SHA",
    "A direct or applicable fail or blocked verdict takes precedence over any prior approval",
    "Missing proof, mixed source candidates, changed behavior, conflict, overlap, or adaptation rejects reuse",
    "verified 3/3 to the candidate SHA and retain the verification gate",
    "three closed cases for test evidence reuse", "carry test proof only",
  ]);
  const evidence = section(await read(contracts[2]), "Test receipts and promotion reuse");
  includesAll(evidence, [
    "Identical complete tree SHA", "mechanical bump restricted to authorized version fields",
    "Disjoint deltas from a common base", "Test evidence reuse stays within the three cases above",
    "Verdict reuse after a clean reanchor follows", "adversarial-review.md",
  ]);
});

test("FO-02 highest-risk batches require disjoint deliveries and all batch gates", async () => {
  const body = section(await read(contracts[1]), "Batch manifests and local gate");
  includesAll(body, [
    "3 to 5 deliveries of the highest-risk delivery class", "complete batch manifest naming the destination, base ref and SHA, and every admitted delivery",
    "pairwise disjoint functional files", "database or schema migration or an explicit isolation marker runs in its own batch",
    "Single deliveries remain valid",
    "Reject a grouped batch with overlapping functional files, any database or schema migration, an explicit isolation marker, an incomplete manifest, or more than 5 deliveries",
    "Reject the batch if it lacks a passing full suite, a passing local batch gate, or independent 3/3 approval on the batch SHA",
  ]);
});

test("FO-03 automatic discovery preserves the blocking inventory", async () => {
  includesAll(section(await read(contracts[4]), "Automatic test discovery"), [
    "automatic test discovery under a recorded project decision",
    "verifiable before-and-after comparison of the blocking test inventory",
    "Reject the transition if the comparison is missing or any blocking test is silently removed",
    "A reduction requires an explicit product owner decision",
    "a record of the affected tests and justification",
  ]);
});

test("FO-04 protected precedence and atomic cancellation preserve eligible jobs", async () => {
  includesAll(section(await read(contracts[4]), "Shared test queue, starvation prevention, and superseded SHA"), [
    "Protected environments such as production and staging take unconditional precedence",
    "For every other delivery class, define configurable quotas and maximum wait times",
    "accepted policy for starvation prevention",
    "atomically cancel only jobs still queued in the same execution context",
    "the same task or run, or the same worktree directory",
    "whose SHA the new candidate supersedes",
    "A superseded SHA never causes cancellation or interruption of running jobs",
    "Preserve parallel jobs for the same SHA and all jobs in other contexts",
  ]);
});

test("FO-05 removal requires proof at the current tip and preserves local work and branches", async () => {
  includesAll(section(await read(contracts[3]), "Worktree release with verified delivery"), [
    "only a clean worktree with no modified or untracked files",
    "Bind the execution record to the proven candidate SHA and the real commit that delivered it at the destination. Require current HEAD to match the proven candidate SHA",
    "VCS proof that the content delivered by that candidate remains present in the tree of the current destination tip",
    "direct merge, squash, cherry-pick, and temporary integration already delivered",
    "If the tip advances, revalidate at the current tip. Retain the folder whenever proof is missing or inconclusive",
    "Retain the folder for a dirty worktree, divergent HEAD, a reverted cherry-pick at the destination, the same path with different content, or a terminal record that omits the candidate",
    "File names and historical patch equivalence alone do not prove delivery",
    "For detached HEAD, require a local branch retaining the commit",
    "Retain the folder if there is pending batch membership",
    "Immediately before removal, recheck HEAD, branch, clean status, and ignored content",
    "Retain the folder if any check changes or ignored content needs preservation",
    "only the worktree directory and preserves 100% of branches",
  ]);
});

test("FO-06 the contracts use the portable terms literally", async () => {
  const terms = [
    ["clean reanchor", "batch"],
    ["highest-risk delivery class", "batch", "delivery class"],
    ["clean reanchor"],
    ["verified delivery", "batch"],
    ["highest-risk delivery class", "batch", "delivery class", "starvation prevention", "superseded SHA"],
  ];
  for (const [index, file] of contracts.entries()) includesAll(await read(file), terms[index]);
});

test("FO-07 all five contracts and release additions meet the neutrality boundary", async () => {
  for (const file of contracts) assert.doesNotMatch(await read(file), neutrality, file);
  const baseStatus = spawnSync("git", ["cat-file", "-e", base + "^{commit}"], { cwd: root });
  assert.ifError(baseStatus.error);
  if (baseStatus.status === 0) {
    for (const file of releaseFiles) {
      const diff = git(["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=0", base, "--", file]);
      const additions = diff.split("\n").filter((line) => line.startsWith("+")).slice(1);
      for (const line of additions) {
        const prose = file === "README.md" ? line.replace(releaseUrl, "") : line;
        assert.doesNotMatch(prose, neutrality, file);
      }
    }
    return;
  }
  // Release checkouts are shallow. Allow only exact legacy lines from the pinned base
  // at their original multiplicity. The candidate gate above also checks the actual diff.
  for (const file of releaseFiles) {
    const allowed = [...(legacyLines[file] ?? [])];
    for (const line of (await read(file)).split("\n")) {
      const prose = file === "README.md" ? line.replace(releaseUrl, "") : line;
      if (!neutrality.test(prose)) continue;
      const index = allowed.indexOf(sha256(line));
      assert.notEqual(index, -1, file + " has a new non-neutral line: " + line);
      allowed.splice(index, 1);
    }
  }
});

test("FO-08 ICM budgets and duplicate paragraph guard pass", async () => {
  const report = await verifyIcm(root, { packageLayout: true });
  assert.equal(report.ok, true);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings, []);
  for (const file of contracts) assert.ok(markdownLines(await read(file)).length <= 200, file);
  assert.ok(markdownLines(await read(prefix + "harness.md")).length <= 196);
  const feature = await read("pkg/.aihaus/rooms/feature/CONTEXT.md");
  assert.ok(feature.length <= 1800);
  assert.ok(Math.ceil(feature.length / 4) <= 450);
});

test("FO-09 registry, release pins, and upgrade and rollback guidance agree", async () => {
  const runner = await read("tools/run-contract-tests.mjs");
  assert.match(runner, /"tests\/contracts\/testing\.test\.mjs",\n  "tests\/contracts\/flow-optimizations\.test\.mjs",/);
  assert.doesNotMatch(runner, /upgrade-v1250/);
  assert.equal(await read("pkg/VERSION"), "1.25.0\n");
  assert.equal(JSON.parse(await read("pkg/package.json")).version, "1.25.0");
  assert.match(await read("pkg/CHANGELOG.md"), /^# Changelog\n\n## 1\.25\.0 - /);
  assert.ok((await read("README.md")).includes(releaseUrl));
  const upgrade = await read("UPGRADE.md");
  assert.match(upgrade, /^# Upgrade to AIHAUS Flow 1\.25\.0\n/);
  assert.ok(section(upgrade, "What 1.25.0 changes"));
  const rollback = section(upgrade, "Roll back to 1.24.0");
  for (const file of contracts) assert.ok(rollback.includes(file.slice(4)), file);
});

test("FO-10 managed history adds exactly the pinned inventory and digests", async () => {
  const history = JSON.parse(await read("pkg/adapters/managed-history.json"));
  assert.equal(history.commits.length, 13);
  assert.equal(history.commits.at(-1), base);
  assert.equal(Object.keys(history.versions).length, 12);
  assert.deepEqual(history.versions["1.25.0"], history.versions["1.24.0"]);
  assert.equal(history.versions["1.25.0"].length, 39);
  assert.equal(Object.keys(history.files).length, 41);
  for (const list of [...Object.values(history.versions), ...Object.values(history.files)]) {
    assert.deepEqual(list, [...new Set(list)].sort());
  }
  for (const file of contracts) assert.ok(!history.files[file.slice(4)].includes(sha256(await read(file))), file);
  for (const [file, digest] of Object.entries(recorded)) {
    assert.ok(history.files[file]?.includes(digest), file);
    history.files[file] = history.files[file].filter((value) => value !== digest);
    if (!history.files[file].length) delete history.files[file];
  }
  history.commits.pop();
  delete history.versions["1.25.0"];
  assert.equal(sha256(JSON.stringify(history)), "dd1ec84ec911d243d5caf9eab47e9fa51aa191e63e3593f6bbc7086f3a2e2042", "the earlier history is unchanged");
});
