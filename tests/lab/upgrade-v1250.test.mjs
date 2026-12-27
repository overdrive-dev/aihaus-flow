import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const source = path.join(root, "pkg/setup.mjs");
const base = "ff55ced7ee5f0ec56881a590d9c38c6e7cf37ae9";
const previous = "1e3212da1d509dbcb13ad26efb6186a58902e34a";
const version = ".aihaus/VERSION";
const testing = ".aihaus/contracts/testing.md";
const changed = ["adversarial-review", "branches", "evidence", "ops-safety", "testing"]
  .map((name) => ".aihaus/contracts/" + name + ".md");
const refreshed = [version, ".aihaus/contracts/", ".aihaus/icm-manifest.json", ".aihaus/manifest.json"];
const backups = ".aihaus/backups/managed";
const historyPath = "pkg/adapters/managed-history.json";
const history = JSON.parse(await readFile(path.join(root, historyPath), "utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const lf = (bytes) => bytes.toString("utf8").replace(/\r\n/g, "\n");
const sort = (items) => [...items].sort();
const join = path.join;
const managedWarnings = ({ warnings }) => sort(warnings.filter((line) => /Local edit|Unknown content|collision/i.test(line)));

function command(cwd, program, args, { exit = 0, env = {} } = {}) {
  const result = spawnSync(program, args, {
    cwd, encoding: "buffer", timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  assert.ifError(result.error);
  assert.equal(result.status, exit, result.stderr.toString() || result.stdout.toString());
  return exit === 0 ? result.stdout : result.stderr;
}

function git(...args) {
  return command(root, "git", args);
}

function runNode(repo, script, args = [], settings) {
  return command(repo, process.execPath, [script, ...args], settings);
}

function setup(repo, script, ...args) {
  return JSON.parse(runNode(repo, script, ["--target", repo, "--json", ...args]));
}

async function put(rootDir, file, bytes) {
  const target = join(rootDir, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

async function entries(dir) {
  try {
    return await readdir(dir, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

async function files(dir) {
  return sort((await entries(dir)).filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, join(entry.parentPath, entry.name)).split(path.sep).join("/")));
}

async function snapshot(dir) {
  const state = {};
  for (const entry of await entries(dir)) {
    const absolute = join(entry.parentPath, entry.name);
    const { mode, mtimeMs } = await stat(absolute);
    state[path.relative(dir, absolute)] = [mode, mtimeMs, entry.isFile() ? sha256(await readFile(absolute)) : null];
  }
  return state;
}

async function fixture(runTest) {
  const lab = await mkdtemp(join(os.tmpdir(), "aihaus-v1250-lab-"));
  const repo = join(lab, "consumer");
  try {
    await mkdir(repo);
    command(repo, "git", ["init", "-b", "main"]);
    await runTest(lab, repo);
  } finally {
    assert.equal(path.dirname(lab), os.tmpdir());
    assert.match(path.basename(lab), /^aihaus-v1250-lab-[A-Za-z0-9]+$/);
    await rm(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

async function install(lab, repo, sha = base, mode = "native") {
  const distribution = join(lab, sha);
  const archive = join(lab, sha + ".tar");
  await mkdir(distribution);
  git("archive", "--format=tar", "--output", archive, sha, "pkg");
  command(lab, "tar", ["-xf", archive, "-C", distribution]);
  const pkg = join(distribution, "pkg");
  assert.equal(lf(await readFile(join(pkg, "VERSION"))).trim(), sha === base ? "1.24.0" : "1.23.0");
  const script = join(pkg, "setup.mjs");
  assert.equal(setup(repo, script).taskTracker.mode, mode);
  return script;
}

async function compareInstalled(repo, pkg, list) {
  for (const file of list) assert.deepEqual(await readFile(join(repo, file)), await readFile(join(pkg, file)), file);
}

async function manifests(repo, expected) {
  const install = await readInstallationManifest(repo);
  const icm = await readIcmManifest(repo);
  assert.equal(install.status, "valid");
  assert.equal(icm.status, "valid");
  assert.equal(install.data.schema, "aihaus.installation.v1");
  assert.equal(icm.data.schema, "aihaus.icm.v1");
  assert.equal(install.data.flow_version, expected);
  assert.equal(icm.data.flow_version, expected);
  return [install.data, icm.data];
}

function verify(repo) {
  const check = JSON.parse(runNode(repo, join(repo, ".aihaus/tools/icm-verify.mjs"), ["--repo", repo, "--json"]));
  assert.equal(check.ok, true);
  assert.deepEqual(check.errors, []);
  for (const file of changed) assert.ok(check.checked.includes(file), file);
}

function rejected(repo, script, file, ...args) {
  const stderr = runNode(repo, script, ["--target", repo, "--json", ...args], { exit: 2 }).toString();
  assert.match(stderr, /upgrade collision/);
  assert.ok(stderr.includes(file) || stderr.includes(file.split("/").join(path.sep)), stderr);
}

const known = history.versions["1.24.0"];
const baseHistory = JSON.parse(git("show", base + ":" + historyPath));
const currentPackage = join(root, "pkg");

test("U-01/U-02 all 39 released Git blobs have known digests and exactly ten are newly recorded", async () => {
  assert.equal(known.length, 39);
  assert.deepEqual(known, sort(known));
  assert.deepEqual(history.versions, { ...baseHistory.versions, "1.25.0": known });
  assert.deepEqual(history.commits, [...baseHistory.commits, base]);
  const expected = structuredClone(baseHistory.files);
  const added = [];
  for (const file of known) {
    const digest = sha256(lf(git("show", base + ":pkg/" + file)));
    const existing = expected[file] ?? [];
    if (!existing.includes(digest)) {
      expected[file] = sort([...existing, digest]);
      added.push(file);
    }
  }
  assert.deepEqual(history.files, expected);
  assert.equal(added.length, 10);
  assert.ok(added.includes(testing));
  for (const file of changed) {
    const bytes = await readFile(join(currentPackage, file));
    assert.ok(!history.files[file].includes(sha256(lf(bytes))), file);
  }
});

for (const mode of ["native", "external"]) {
  test("U-03/U-04/U-06..U-10 clean, idempotent upgrade preserves project data (" + mode + ")", () =>
    fixture(async (lab, repo) => {
      const preserve = {
        ".aihaus/extensions/local.md": "Preserve extension.\n",
        ".aihaus/memory/project/project.md": "Preserve project bytes.\r\n",
        ".aihaus/memory/kanban/doing/T-old.md": "# Goal\n\nPreserve card.\n",
        ".aihaus/config.json": '{"task_tracker":{"mode":"' + mode + '"' + (mode === "external" ? ',"provider":"linear"' : "") + '}}\n',
      };
      for (const [file, bytes] of Object.entries(preserve)) await put(repo, file, bytes);
      const old = await install(lab, repo, base, mode);
      const before = await manifests(repo, "1.24.0");
      await compareInstalled(repo, path.dirname(old), known);
      const roleDir = join(repo, ".aihaus/roles");
      const roomDir = join(repo, ".aihaus/rooms");
      const roles = await snapshot(roleDir);
      const rooms = await snapshot(roomDir);
      const kanbanReadme = join(repo, ".aihaus/memory/kanban/README.md");
      const readme = mode === "native" ? await readFile(kanbanReadme) : null;
      const preview = setup(repo, source, "--check");
      assert.equal(preview.changesRequired, true);
      assert.deepEqual(preview.wouldCreate, []);
      assert.deepEqual(sort(preview.wouldRefresh), refreshed);
      assert.deepEqual(managedWarnings(preview), []);
      assert.deepEqual(await files(join(repo, backups)), []);
      const result = setup(repo, source);
      assert.equal(result.ok, true);
      assert.equal(result.taskTracker.mode, mode);
      assert.deepEqual(result.created, []);
      assert.deepEqual(sort(result.refreshed), refreshed);
      assert.deepEqual(managedWarnings(result), []);
      assert.deepEqual(await files(join(repo, backups)), []);
      assert.deepEqual(await snapshot(roleDir), roles);
      assert.deepEqual(await snapshot(roomDir), rooms);
      assert.equal(lf(await readFile(join(repo, version))).trim(), "1.25.0");
      assert.deepEqual(await manifests(repo, "1.25.0"), before.map((item) => ({ ...item, flow_version: "1.25.0" })));
      await compareInstalled(repo, currentPackage, known);
      verify(repo);
      const refresh = JSON.parse(runNode(repo, join(repo, ".aihaus/tools/refresh.mjs"), ["--repo", repo, "--status", "--json"]));
      assert.equal(refresh.installationManifest.status, "valid");
      assert.equal(refresh.taskTracker.mode, mode);
      const state = await snapshot(repo);
      const second = setup(repo, source, "--check");
      assert.equal(second.changesRequired, false);
      assert.deepEqual(second.wouldCreate, []);
      assert.deepEqual(second.wouldRefresh, []);
      assert.deepEqual(managedWarnings(second), []);
      const repeat = setup(repo, source);
      assert.deepEqual(repeat.created, []);
      assert.deepEqual(repeat.refreshed, []);
      assert.deepEqual(await snapshot(repo), state);
      for (const [file, bytes] of Object.entries(preserve)) assert.deepEqual(await readFile(join(repo, file)), Buffer.from(bytes), file);
      if (readme) assert.deepEqual(await readFile(kanbanReadme), readme);
      else await assert.rejects(readFile(kanbanReadme), { code: "ENOENT" });
      const cards = JSON.parse(runNode(repo, join(repo, ".aihaus/tools/task.mjs"), ["list", "--json"]));
      assert.ok(cards.tasks.some(({ id }) => id === "T-old"));
      assert.equal(cards.legacyReadOnly ?? false, mode === "external");
    }));
}

function backupPath(file, bytes) {
  return sha256(bytes) + "/" + file.slice(".aihaus/".length);
}

async function backupProof(repo, script, expected) {
  const paths = Object.entries(expected).map(([file, bytes]) => backupPath(file, bytes));
  const warnings = sort(Object.entries(expected).map(([file, bytes]) =>
    "Local edit at " + file + " preserved in " + backups + "/" + backupPath(file, bytes)));
  assert.deepEqual(managedWarnings(setup(repo, script, "--check")), warnings);
  assert.deepEqual(await files(join(repo, backups)), []);
  assert.deepEqual(managedWarnings(setup(repo, script)), warnings);
  assert.deepEqual(await files(join(repo, backups)), sort(paths));
  for (const [file, bytes] of Object.entries(expected)) {
    assert.deepEqual(await readFile(join(repo, backups, backupPath(file, bytes))), bytes, file);
  }
  await compareInstalled(repo, currentPackage, changed);
  const state = await snapshot(join(repo, backups));
  assert.equal(setup(repo, script, "--check").changesRequired, false);
  assert.deepEqual(await snapshot(join(repo, backups)), state);
}

test("U-05 omitting the ten pinned digests produces exactly three false local edits", () =>
  fixture(async (lab, repo) => {
    await install(lab, repo);
    const control = join(lab, "control-pkg");
    await cp(currentPackage, control, { recursive: true });
    await put(control, "adapters/managed-history.json", JSON.stringify({ ...history, files: baseHistory.files }));
    const expected = {};
    for (const file of [changed[0], changed[2], testing]) expected[file] = await readFile(join(repo, file));
    await backupProof(repo, join(control, "setup.mjs"), expected);
  }));

test("U-11 all five genuine local edits are preserved byte for byte", () =>
  fixture(async (lab, repo) => {
    await install(lab, repo);
    const expected = {};
    for (const file of changed) {
      expected[file] = Buffer.concat([await readFile(join(repo, file)), Buffer.from("\r\nProject decision.\r\n")]);
      await put(repo, file, expected[file]);
    }
    await backupProof(repo, source, expected);
    assert.equal(lf(await readFile(join(repo, version))).trim(), "1.25.0");
    verify(repo);
  }));

test("U-12 a checksum-verified release tarball upgrades offline", () =>
  fixture(async (lab, repo) => {
    await install(lab, repo);
    const head = git("rev-parse", "HEAD").toString().trim();
    const dist = join(lab, "dist");
    await mkdir(dist);
    const built = JSON.parse(runNode(root, join(root, "tools/build-package-release.mjs"),
      ["--tag", "v1.25.0", "--commit", head, "--out", dist, "--json"]));
    const asset = "aihaus-flow-v1.25.0.tgz";
    assert.equal(built.ok, true);
    assert.equal(built.asset, join(dist, asset));
    assert.equal(built.checksum, join(dist, asset + ".sha256"));
    assert.equal(await readFile(built.checksum, "utf8"), sha256(await readFile(built.asset)) + "  " + asset + "\n");
    const npm = process.platform === "win32" ? process.execPath : "npm";
    const args = process.platform === "win32" ? [join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js")] : [];
    const env = {
      npm_config_cache: join(lab, "npm-cache"), npm_config_offline: "true",
      npm_config_audit: "false", npm_config_fund: "false", npm_config_update_notifier: "false",
    };
    const result = JSON.parse(command(repo, npm,
      [...args, "exec", "--yes", "--package=" + built.asset, "--", "aihaus", "init", "--target", repo, "--json"], { env }));
    assert.equal(result.ok, true);
    assert.equal(result.source.commit, head);
    assert.equal(result.source.distribution, "github-release");
    assert.deepEqual(sort(result.refreshed), refreshed);
    assert.deepEqual(managedWarnings(result), []);
    assert.deepEqual(await files(join(repo, backups)), []);
    await compareInstalled(repo, currentPackage, known);
    await manifests(repo, "1.25.0");
  }));

test("U-13..U-15 every remaining changed contract refuses rollback, and clean rollback and re-upgrade restore exact bytes", () =>
  fixture(async (lab, repo) => {
    const old = await install(lab, repo);
    const oldPackage = path.dirname(old);
    const original = await manifests(repo, "1.24.0");
    assert.deepEqual(managedWarnings(setup(repo, source)), []);
    const before = await snapshot(repo);
    for (const args of [["--check"], [], ["--force"]]) rejected(repo, old, changed[0], ...args);
    assert.deepEqual(await snapshot(repo), before);
    const aside = join(lab, "rollback-aside");
    for (const file of changed) {
      await mkdir(path.dirname(join(aside, file)), { recursive: true });
      await rename(join(repo, file), join(aside, file));
    }
    for (const file of changed) {
      await cp(join(aside, file), join(repo, file));
      const blocked = await snapshot(repo);
      for (const args of [["--check"], [], ["--force"]]) {
        rejected(repo, old, file, ...args);
        assert.deepEqual(await snapshot(repo), blocked);
      }
      await rename(join(repo, file), join(lab, path.basename(file)));
    }
    assert.deepEqual(sort(setup(repo, old, "--check").wouldRefresh), refreshed);
    assert.deepEqual(sort(setup(repo, old).refreshed), refreshed);
    assert.deepEqual(await manifests(repo, "1.24.0"), original);
    assert.equal(lf(await readFile(join(repo, version))).trim(), "1.24.0");
    await compareInstalled(repo, oldPackage, known);
    await compareInstalled(aside, currentPackage, changed);
    assert.deepEqual(await files(join(repo, backups)), []);
    assert.equal(setup(repo, old, "--check").changesRequired, false);
    assert.deepEqual(managedWarnings(setup(repo, source)), []);
    assert.deepEqual(await files(join(repo, backups)), []);
    await compareInstalled(repo, currentPackage, known);
    assert.equal(setup(repo, source, "--check").changesRequired, false);
    verify(repo);
  }));

test("CyberSec invariant 5: 1.23.0 refuses a divergent testing contract with zero writes, including force", () =>
  fixture(async (lab, repo) => {
    await install(lab, repo, previous);
    const sample = Buffer.from("# Project-owned testing contract\r\n");
    await put(repo, testing, sample);
    const before = await snapshot(repo);
    for (const args of [["--check"], [], ["--force"]]) {
      rejected(repo, source, testing, ...args);
      assert.deepEqual(await snapshot(repo), before);
    }
    assert.deepEqual(await readFile(join(repo, testing)), sample);
    assert.equal(lf(await readFile(join(repo, version))).trim(), "1.23.0");
    assert.deepEqual(await files(join(repo, backups)), []);
  }));

test("U-16 upgrade guide and changelog preserve the compatibility block and list the release changes", async () => {
  const upgrade = lf(await readFile(join(root, "UPGRADE.md")));
  assert.match(upgrade, /^# Upgrade to AIHAUS Flow 1\.25\.0\n/);
  assert.match(upgrade, /^## What 1\.25\.0 changes$/m);
  const frozen = lf(git("show", base + ":UPGRADE.md")).split("\n").slice(43, 54);
  assert.deepEqual(upgrade.split("\n").slice(43, 54), frozen);
  const rollback = upgrade.split("\n## Roll back to 1.24.0\n")[1].split("\n## ")[0];
  for (const file of changed) assert.ok(rollback.includes(file), file);
  assert.match(rollback, /Save all five contracts outside their active paths/);
  assert.match(rollback, /upgrade collision` \(exit 2\) before writing/);
  const changelog = lf(await readFile(join(currentPackage, "CHANGELOG.md")));
  assert.match(changelog, /^# Changelog\n\n## 1\.25\.0 - /);
  assert.match(changelog, /^## 1\.24\.0 - /m);
});

test("U-17 lab leaves source and package clean", () => {
  assert.equal(git("status", "--porcelain").toString(), "");
  assert.equal(git("status", "--porcelain", "--ignored", "pkg/").toString(), "");
});
