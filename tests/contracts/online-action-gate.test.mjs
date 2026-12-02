import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  classifyOnlineAction,
  evaluateOnlineAction,
} from "../../pkg/.aihaus/tools/online-action-gate.mjs";

test("classifies local checks separately from online mutation", () => {
  assert.equal(classifyOnlineAction("node --test").online, false);
  assert.equal(classifyOnlineAction("git status --short").online, false);
  assert.equal(classifyOnlineAction("git push origin main").kind, "git-push");
  assert.equal(classifyOnlineAction("gh pr merge 42 --squash").kind, "github-merge");
  assert.equal(classifyOnlineAction("gh pr view 42").online, false);
  assert.equal(classifyOnlineAction("kubectl apply -f deploy.yml").online, true);
});

test("classifies chained, subshell, and global-option promotion spellings", () => {
  for (const command of [
    "npm test\ngit push",
    "(git push)",
    "echo $(git push)",
    "echo `git push`",
    "git -C . push",
    "git --no-pager push",
    "git -c k=v push origin main",
    "git --git-dir .git push",
    "git --git-dir=.git push",
    "git --work-tree . push origin main",
    'git -C "repo with spaces" push',
    "  git push",
  ]) {
    assert.equal(classifyOnlineAction(command).kind, "git-push", command);
  }
  assert.equal(classifyOnlineAction("flyctl deploy").kind, "cloud-deploy");
  for (const command of ["git -C . status", "git --git-dir .git status", "git commit -m push", "echo git push", "git log --grep=push"]) {
    assert.equal(classifyOnlineAction(command).online, false, command);
  }
});

test("ignores host-specific sentinels", async () => {
  const repo = await mkdtemp(path.join(os.tmpdir(), "aihaus-online-gate-"));
  try {
    const state = path.join(repo, ".claude", "_state");
    await mkdir(state, { recursive: true });
    await writeFile(path.join(state, "active-flow"), "T-260714-test\n");
    const result = await evaluateOnlineAction({ command: "git push origin main", repo });
    assert.equal(result.allowed, false);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("blocks online actions without an active-flow sentinel", async () => {
  const repo = await mkdtemp(path.join(os.tmpdir(), "aihaus-online-gate-"));
  try {
    const result = await evaluateOnlineAction({ command: "npm publish", repo });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "online-action-without-active-flow");
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("allows online actions when the deterministic sentinel exists", async () => {
  const repo = await mkdtemp(path.join(os.tmpdir(), "aihaus-online-gate-"));
  try {
    const state = path.join(repo, ".aihaus", "state");
    await mkdir(state, { recursive: true });
    await writeFile(path.join(state, "active-flow"), "T-260714-test\n");
    const result = await evaluateOnlineAction({ command: "gh release create v1.0.0", repo });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "active-flow");

    const stale = await evaluateOnlineAction({
      command: "gh pr merge 42 --merge",
      repo,
      now: Date.now() + 13 * 60 * 60 * 1000,
    });
    assert.equal(stale.allowed, false);
    assert.equal(stale.reason, "stale-active-flow");

    await writeFile(path.join(state, "active-flow"), "   \n");
    const empty = await evaluateOnlineAction({ command: "git push origin dev", repo });
    assert.equal(empty.allowed, false);
    assert.equal(empty.reason, "online-action-without-active-flow");
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("anchors gh merge/release at command boundaries and supports gh global options", async () => {
  const repo = await mkdtemp(path.join(os.tmpdir(), "aihaus-online-gh-"));
  try {
    for (const command of [
      'git commit -m "gate gh pr merge"',
      'git commit -m "gate gh release create"',
      "echo gh pr merge",
      'rg "gh pr merge"',
      "gh -R owner/repo pr view 42",
      "gh -R owner/repo release view v1.0.0",
    ]) {
      assert.deepEqual(classifyOnlineAction(command), { online: false, kind: "local-or-read-only" }, command);
      const evaluated = await evaluateOnlineAction({ command, repo });
      assert.equal(evaluated.allowed, true, command);
      assert.equal(evaluated.online, false, command);
    }

    for (const command of [
      "gh -R owner/repo pr merge 42 --squash",
      "gh --repo owner/repo pr merge 42",
      "gh --repo=owner/repo pr -H github.internal merge 42",
      "gh pr -R owner/repo merge 42 --squash",
      "npm test && gh pr merge 42",
    ]) {
      assert.deepEqual(classifyOnlineAction(command), { online: true, kind: "github-merge" }, command);
      const evaluated = await evaluateOnlineAction({ command, repo });
      assert.equal(evaluated.allowed, false, command);
      assert.equal(evaluated.kind, "github-merge", command);
      assert.equal(evaluated.reason, "online-action-without-active-flow", command);
    }

    for (const command of [
      "gh -R owner/repo release create v1.0.0",
      "gh --hostname github.internal release upload v1.0.0 dist/pkg.tgz",
      "gh release -R owner/repo delete v1.0.0",
      "npm test && gh release create v1.0.0",
    ]) {
      assert.deepEqual(classifyOnlineAction(command), { online: true, kind: "github-release" }, command);
    }

    const start = performance.now();
    assert.equal(classifyOnlineAction("gh " + "--repo=owner/repo ".repeat(100) + "pr view 42").online, false);
    assert.equal(classifyOnlineAction("git " + "--git-dir=.git ".repeat(100) + "status").online, false);
    assert.ok(performance.now() - start < 200, "long option lists must evaluate in linear time");
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("rejects symlinked, escaping, empty, and oversized active-flow sentinels", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "aihaus-online-sentinel-"));
  const repo = path.join(root, "repo");
  const outside = path.join(root, "outside");
  try {
    await mkdir(path.join(repo, ".aihaus"), { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(outside, "active-flow"), "T-260714-outside\n");
    await writeFile(path.join(repo, "README.md"), "T-260714-inside\n");

    const stateDir = path.join(repo, ".aihaus", "state");
    await symlink(outside, stateDir, process.platform === "win32" ? "junction" : "dir");
    const escapedDir = await evaluateOnlineAction({ command: "git push origin main", repo });
    assert.equal(escapedDir.allowed, false);
    assert.equal(escapedDir.reason, "online-action-without-active-flow");
    await unlink(stateDir);

    await mkdir(stateDir, { recursive: true });
    const sentinel = path.join(stateDir, "active-flow");

    let fileSymlinkSupported = true;
    try {
      await symlink(path.join(repo, "README.md"), sentinel, "file");
    } catch (error) {
      if (process.platform === "win32" && error.code === "EPERM") {
        fileSymlinkSupported = false;
      } else {
        throw error;
      }
    }
    if (fileSymlinkSupported) {
      const insideLink = await evaluateOnlineAction({ command: "git push origin main", repo });
      assert.equal(insideLink.allowed, false);
      assert.equal(insideLink.reason, "online-action-without-active-flow");
      await unlink(sentinel);

      await symlink(path.join(outside, "active-flow"), sentinel, "file");
      const outsideLink = await evaluateOnlineAction({ command: "git push origin main", repo });
      assert.equal(outsideLink.allowed, false);
      assert.equal(outsideLink.reason, "online-action-without-active-flow");
      await unlink(sentinel);
    }

    await writeFile(sentinel, "");
    const zeroByte = await evaluateOnlineAction({ command: "git push origin main", repo });
    assert.equal(zeroByte.allowed, false);
    assert.equal(zeroByte.reason, "online-action-without-active-flow");

    await writeFile(sentinel, `${"T".repeat(4097)}\n`);
    const oversized = await evaluateOnlineAction({ command: "git push origin main", repo });
    assert.equal(oversized.allowed, false);
    assert.equal(oversized.reason, "online-action-without-active-flow");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
