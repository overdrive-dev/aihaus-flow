import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { verifyTestReuse } from "../../pkg/.aihaus/tools/evidence-reuse.mjs";

test("1726 verifies reuse from real Git trees and independently observed receipts", async () => {
  const repo = await mkdtemp(path.join(os.tmpdir(), "aihaus-proof-"));
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const put = (file, value) => writeFile(path.join(repo, file), value);
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-b", "main");
    await mkdir(path.join(repo, "pkg"));
    await put("pkg/VERSION", "1.20.0\n");
    await put("pkg/package.json", '{\n  "name": "example",\n  "version": "1.20.0"\n}\n');
    await put("shared.txt", "base");
    const base = commit("base");
    git("checkout", "-qb", "left");
    await put("left.txt", "left");
    const left = commit("left");
    const log = Buffer.from("one assertion, exit 0\n");
    const receipt = {
      criterion: "left feature checked", command: "node --test left.test.mjs", assertions: ["left.txt is left"],
      environment: "isolated Git fixture", exitCode: 0, commit: left, tree: git("rev-parse", left + "^{tree}"),
      logSha256: createHash("sha256").update(log).digest("hex"),
    };
    const check = (candidate, overrides = {}) => verifyTestReuse(repo, {
      candidate, receipt, log, observedRun: { ...receipt }, manualResolution: false, ...overrides,
    });
    assert.equal(check(left).method, "identical-tree");
    assert.equal(check(left, { observedRun: undefined }).ok, false);
    assert.equal(check(left, { log: Buffer.from("tampered") }).ok, false);
    assert.equal(check(left, { observedRun: { ...receipt, tree: base } }).ok, false);
    assert.equal(check(left, { manualResolution: true }).ok, false);

    await put("pkg/VERSION", "1.21.0\n");
    await put("pkg/package.json", '{\n  "name": "example",\n  "version": "1.21.0"\n}\n');
    const authorizedBumps = ["pkg/VERSION", "pkg/package.json"].map((file) => ({ file, from: "1.20.0", to: "1.21.0" }));
    assert.equal(check(commit("bump"), { authorizedBumps }).method, "authorized-version-bump");
    await put("left.txt", "functional change");
    assert.equal(check(commit("mixed"), { authorizedBumps }).ok, false);

    git("checkout", "-qb", "right", base);
    await put("right.txt", "right");
    const right = commit("right");
    git("checkout", "-qb", "union", left);
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "merge", "--no-ff", "-m", "union", right);
    const union = git("rev-parse", "HEAD");
    const approvals = [left, right].map((id) => ({
      commit: id, verdicts: ["reviewer", "qa", "cybersec"].map((role) => ({ role, verdict: "pass" })),
    }));
    assert.equal(check(union, { base, approvals }).method, "disjoint-approved-parents");
    assert.equal(check(union, { base, approvals: approvals.slice(0, 1) }).ok, false);
    assert.equal(check(union, { base, approvals, manualResolution: true }).ok, false);

    git("checkout", "-qb", "overlap", base);
    await put("left.txt", "left");
    await put("right.txt", "different right");
    const overlap = commit("overlap");
    git("checkout", "-qb", "overlap-union", left);
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "merge", "--no-ff", "-m", "overlap", overlap);
    assert.equal(check(git("rev-parse", "HEAD"), {
      base, approvals: [approvals[0], { ...approvals[1], commit: overlap }],
    }).ok, false);
  } finally {
    assert.equal(path.dirname(repo), os.tmpdir());
    await rm(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test("1750 closes completed sessions and 1747 advances unrelated ready work", async () => {
  const text = async (file) => (await readFile(new URL("../../pkg/.aihaus/" + file, import.meta.url), "utf8")).replace(/\s+/g, " ");
  for (const role of ["reviewer", "verifier"]) {
    const contract = await text("roles/" + role + ".md");
    assert.match(contract, /Close the isolated session immediately on preflight completion or `pass` or `pass_with_notes`/);
    assert.match(contract, /Keep it open only on `fail` for Delta-Only correction/);
  }
  const harness = await text("contracts/harness.md");
  assert.match(harness, /A pending human decision blocks only the item that depends on it/);
  assert.match(harness, /Author and orchestrator close their sessions at integration, publication, P0.2, pause, replacement, or cancellation and confirm closure at P0.2/);
  assert.match(harness, /notify orphaned session owners and escalate recurrence to technical leadership and the PO/);
});
