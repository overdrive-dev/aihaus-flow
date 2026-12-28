import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

// Upgrade and rollback lab from the 1.23.0 release to the current release (1.25.0), which ships the
// testing contract and updates eleven other managed paths relative to 1.23.0. Run it on the host with
// `node --test tests/lab/upgrade-v1240.test.mjs`; it needs the full Git history.
const root = fileURLToPath(new URL("../..", import.meta.url));
const current = path.join(root, "pkg/setup.mjs");
const builder = path.join(root, "tools/build-package-release.mjs");
const historyBytes = await readFile(path.join(root, "pkg/adapters/managed-history.json"));
const history = JSON.parse(historyBytes.toString("utf8"));
const target = "1.25.0";
const baseVersion = "1.23.0";
const releaseTag = "v" + target;
const baseSha = "1e3212da1d509dbcb13ad26efb6186a58902e34a";
const manifest = ".aihaus/manifest.json";
const icmManifest = ".aihaus/icm-manifest.json";
const version = ".aihaus/VERSION";
const autonomy = ".aihaus/contracts/autonomy.md";
const parallelism = ".aihaus/contracts/parallelism.md";
const branches = ".aihaus/contracts/branches.md";
const testing = ".aihaus/contracts/testing.md";
const evidence = ".aihaus/contracts/evidence.md";
const adversarial = ".aihaus/contracts/adversarial-review.md";
const harness = ".aihaus/contracts/harness.md";
const opsSafety = ".aihaus/contracts/ops-safety.md";
const conventions = ".aihaus/conventions.md";
const kanbanReadme = ".aihaus/memory/kanban/README.md";
const roles = ["implementer", "orchestrator", "reviewer", "verifier"].map((role) => ".aihaus/roles/" + role + ".md");
const rooms = ["bugfix", "feature", "research"].map((room) => ".aihaus/rooms/" + room + "/CONTEXT.md");
// The eleven 1.23.0 files that differ in 1.25.0.
const changed = [harness, evidence, adversarial, ...rooms.slice(0, 2), ...roles, branches, opsSafety];
const changed125 = [adversarial, branches, evidence, opsSafety, testing];
// The twelve files a rollback to 1.23.0 moves aside: testing and the eleven changed files.
const rollbackSet = [testing, ...changed];
const refreshed = [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"];
// LF digests of the eight 1.23.0 files that 1.24.0 adds to the managed history.
const recorded = {
  [branches]: "20b2db5ee24ce3f0ba3b6f1a5fde65f3bd054c7e8f7d686d14923a2f3eb027bb",
  [harness]: "ac9bf23f7332835d7d388c29b831b384b139d93b046a27023713845f57c8420f",
  [opsSafety]: "eafcde12be1d695f215775ce69c35be559ad9a2118dbfdd09c551cc71cf249c8",
  [conventions]: "304421e1dfdf9680952461a12713fc5d1dc71cbdde4cc6d6ff015b9e38d76eba",
  [roles[0]]: "128fe7db7cbc1ac9ac22d87719bfc7ac1cdb82269bf91d3794137b82d4c73a7d",
  [roles[1]]: "7ce7372cb0d6d71e7e47295dfd9d5e2687974198c4c73c90c8c8fbca61d7ba10",
  [roles[2]]: "cd4aeae32e12ed7549f3c3af7f0cbac199eaddc1be6df5eca7c4651466dc8312",
  [roles[3]]: "08b68611335792a9bcd1ab5ec5104bea0dcbc1567065cbe174e6a32b7c80d3ff",
};
const shipped = [
  ".aihaus/MAP.md", ".aihaus/REFRESH.md", ".aihaus/THIRD-PARTY-NOTICES.md",
  ".aihaus/artifacts/CHECKLIST-EXECUCAO.md", ".aihaus/artifacts/RECIBO-FINAL.md",
  adversarial, autonomy, branches, evidence, harness,
  opsSafety, parallelism, ".aihaus/contracts/project-bootstrap.md", testing,
  conventions, ".aihaus/guides/brownfield.md", ".aihaus/guides/greenfield.md",
  ".aihaus/guides/icm.md", ".aihaus/guides/integrity.md", ...roles.slice(0, 2), ".aihaus/roles/planner.md",
  ".aihaus/roles/researcher.md", ...roles.slice(2), ...rooms,
  ".aihaus/tools/evidence-reuse.mjs", ".aihaus/tools/evidence-validate.mjs", ".aihaus/tools/history.mjs",
  ".aihaus/tools/icm-verify.mjs", ".aihaus/tools/install-manifest.mjs", ".aihaus/tools/online-action-gate.mjs",
  ".aihaus/tools/path-safety.mjs", ".aihaus/tools/refresh.mjs", ".aihaus/tools/scope-check.mjs",
  ".aihaus/tools/task.mjs", ".aihaus/tools/tracker-config.mjs",
];
// The 38 files 1.23.0 shipped: everything 1.24.0 ships except the testing contract.
const shipped123 = shipped.filter((file) => file !== testing);

function git(args, encoding = "utf8") {
  const result = spawnSync("git", args, { cwd: root, encoding, maxBuffer: 64 * 1024 * 1024 });
  assert.ifError(result.error);
  return result;
}

function sourceStatus() {
  const status = git(["status", "--porcelain=v1", "--untracked-files=all"]);
  assert.equal(status.status, 0, status.stderr);
  return status.stdout;
}
const statusBefore = sourceStatus();

// A missing commit fails loudly instead of skipping the lab.
function requireCommit(sha) {
  const probe = git(["cat-file", "-e", sha + "^{commit}"]);
  assert.equal(probe.status, 0, "commit " + sha + " is required for this lab: " + probe.stderr);
}

const sorted = (list) => [...list].sort();
const lf = (bytes) => Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const flat = (text) => text.replace(/\s+/g, " ");
const managedWarnings = (result) => result.warnings.filter((warning) => /Local edit|Unknown content|collision/i.test(warning));
const mentions = (text, file) => text.includes(file) || text.includes(file.split("/").join(path.sep));
const localEdit = (file, bytes) =>
  "Local edit at " + file + " preserved in .aihaus/backups/managed/" + sha256(bytes) + "/" + file.slice(".aihaus/".length);

async function put(repo, file, bytes) {
  const destination = path.join(repo, file);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  return destination;
}

async function listFiles(directory) {
  try {
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile())
      .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")).sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

// Digest of every file outside .git, so a refused run can prove it wrote nothing.
async function treeDigest(directory) {
  const hash = createHash("sha256");
  for (const file of await listFiles(directory)) {
    if (file === ".git" || file.startsWith(".git/")) continue;
    hash.update(file + "\0" + sha256(await readFile(path.join(directory, file))) + "\n");
  }
  return hash.digest("hex");
}

async function moveAside(repo, aside, files) {
  for (const file of files) {
    await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
    await rename(path.join(repo, file), path.join(aside, file));
  }
}

async function fixture(runTest) {
  const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-v1240-lab-"));
  const repo = path.join(lab, "consumer");
  const profile = path.join(lab, "profile");
  function run(command, args, { cwd = repo, exit = 0, env = {} } = {}) {
    const result = spawnSync(command, args, {
      cwd, encoding: "utf8", timeout: 120_000,
      env: { ...process.env, HOME: profile, USERPROFILE: profile, ...env },
    });
    assert.ifError(result.error);
    assert.equal(result.status, exit, result.stderr || result.stdout);
    return exit ? result.stderr : result.stdout;
  }
  const setup = (script, ...args) =>
    JSON.parse(run(process.execPath, [script, "--target", repo, "--json", ...args]));
  const refuse = (script, ...args) =>
    run(process.execPath, [script, "--target", repo, "--json", ...args], { exit: 2 });
  try {
    await mkdir(repo);
    await mkdir(profile);
    run("git", ["init", "-b", "main"]);
    await runTest({ lab, repo, run, setup, refuse });
  } finally {
    assert.equal(path.dirname(lab), os.tmpdir());
    await rm(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
  await assert.rejects(readdir(lab), { code: "ENOENT" });
}

// U-01: extracts the pinned 1.23.0 package and installs it.
async function installBase(lab, run, setup, mode) {
  requireCommit(baseSha);
  const archive = path.join(lab, "base.tar");
  run("git", ["archive", "--format=tar", "--output", archive, baseSha, "pkg"], { cwd: root });
  run("tar", ["-xf", archive, "-C", lab]);
  const old = path.join(lab, "pkg/setup.mjs");
  assert.equal((await readFile(path.join(lab, "pkg/VERSION"), "utf8")).trim(), baseVersion);
  assert.equal(setup(old).taskTracker.mode, mode);
  return old;
}

function preservedFor(mode) {
  const preserved = {
    ".aihaus/extensions/local.md": "Preserve extension.\n",
    ".aihaus/memory/project/project.md": "Preserve project bytes.\r\n",
    ".aihaus/memory/kanban/doing/T-old.md": "# Goal\n\nPreserve card.\n",
  };
  if (mode === "external") preserved[".aihaus/config.json"] = '{"task_tracker":{"mode":"external","provider":"linear"}}\n';
  return preserved;
}

function helpers(repo, run) {
  return {
    manifests: async () => [await readFile(path.join(repo, manifest)), await readFile(path.join(repo, icmManifest))],
    verify: () => {
      const result = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/icm-verify.mjs"), "--repo", repo, "--json"]));
      assert.deepEqual(result.errors, []);
      assert.equal(result.ok, true);
      return result;
    },
    noManagedBackups: async () => assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []),
    noBakFiles: async () => assert.deepEqual((await listFiles(path.join(repo, ".aihaus"))).filter((file) => file.endsWith(".bak")), []),
    installedVersion: async () => (await readFile(path.join(repo, version), "utf8")).trim(),
    taskList: () => JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/task.mjs"), "list", "--json"])),
  };
}

async function assertInstalledBase(repo) {
  const installation = await readInstallationManifest(repo);
  const icm = await readIcmManifest(repo);
  assert.equal(installation.status, "valid");
  assert.equal(installation.data.schema, "aihaus.installation.v1");
  assert.equal(installation.data.flow_version, baseVersion);
  assert.equal(icm.status, "valid");
  assert.equal(icm.data.schema, "aihaus.icm.v1");
  assert.equal(icm.data.flow_version, baseVersion);
  assert.ok((await readFile(path.join(repo, branches))).length > 0);
  await assert.rejects(readFile(path.join(repo, testing)), { code: "ENOENT" });
  return { installation, icm };
}

// U-06: only flow_version changes; both schemas stay exact.
async function assertUpgradedManifests(repo, { installation, icm }) {
  const upgraded = await readInstallationManifest(repo);
  assert.equal(upgraded.status, "valid");
  assert.equal(upgraded.data.schema, "aihaus.installation.v1");
  assert.deepEqual(upgraded.data, { ...installation.data, flow_version: target });
  const upgradedIcm = await readIcmManifest(repo);
  assert.equal(upgradedIcm.status, "valid");
  assert.equal(upgradedIcm.data.schema, "aihaus.icm.v1");
  assert.deepEqual(upgradedIcm.data, { ...icm.data, flow_version: target });
}

async function assertShipped(repo) {
  for (const file of shipped) {
    assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)), file);
  }
}

// U-07: the read paths stay where they were, include the testing contract, and refresh status still runs.
async function assertReadPaths(repo, run) {
  const contracts = await listFiles(path.join(repo, ".aihaus/contracts"));
  assert.ok(contracts.includes("testing.md"), contracts.join(","));
  for (const file of [".aihaus/MAP.md", ".aihaus/REFRESH.md", ".aihaus/rooms/feature/CONTEXT.md", ".aihaus/tools/refresh.mjs",
    ...roles, ...contracts.map((name) => ".aihaus/contracts/" + name)]) {
    assert.ok((await readFile(path.join(repo, file))).length > 0, file);
  }
  const status = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/refresh.mjs"), "--repo", repo, "--status", "--json"]));
  assert.equal(typeof status, "object");
}

// U-02: the managed history knows every 1.23.0 digest, including the eight that 1.24.0 adds.
test("U-02 managed history records 1.24.0, 1.25.0 and every 1.23.0 digest", async () => {
  assert.ok(history.commits.includes(baseSha), baseSha);
  assert.equal(shipped123.length, 38);
  assert.deepEqual(history.versions[baseVersion], shipped123);
  assert.equal(shipped.length, 39);
  assert.deepEqual(history.versions["1.24.0"], shipped);
  assert.deepEqual(history.versions[target], shipped);
  assert.deepEqual(sorted(shipped), shipped);
  assert.equal(shipped.indexOf(testing), 13);
  assert.deepEqual(history.files[testing], ["c5697ae7d5ccd6e040ae39a9ab414ce6e3ea366168fe5e23e2a51df153cb20db"]);
  requireCommit(baseSha);
  assert.notEqual(git(["show", baseSha + ":pkg/" + testing], "buffer").status, 0, "testing.md is new after 1.23.0");
  for (const file of shipped123) {
    const shown = git(["show", baseSha + ":pkg/" + file], "buffer");
    assert.equal(shown.status, 0, file + " at " + baseSha);
    assert.ok(history.files[file]?.includes(sha256(lf(shown.stdout))), "managed history lacks the 1.23.0 digest of " + file);
  }
  for (const [file, digest] of Object.entries(recorded)) {
    assert.equal(sha256(lf(git(["show", baseSha + ":pkg/" + file], "buffer").stdout)), digest, file);
    assert.ok(history.files[file].includes(digest), file);
  }
  for (const file of changed) {
    const shown = git(["show", baseSha + ":pkg/" + file], "buffer");
    const currentDigest = sha256(lf(await readFile(path.join(root, "pkg", file))));
    assert.notEqual(sha256(lf(shown.stdout)), currentDigest, file + " changes");
    assert.equal(history.files[file].includes(currentDigest), !changed125.includes(file), file + " current digest");
  }
  for (const file of changed125) {
    const currentDigest = sha256(lf(await readFile(path.join(root, "pkg", file))));
    assert.ok(!history.files[file].includes(currentDigest), file);
  }
});

for (const mode of ["native", "external"]) {
  test("U-01, U-03, U-04, U-06..U-10, U-17, U-19 upgrade from " + baseVersion + " to " + target + " and roll back (" + mode + ")", () =>
    fixture(async ({ lab, repo, run, setup }) => {
      const preserved = preservedFor(mode);
      for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
      const old = await installBase(lab, run, setup, mode);
      const { manifests, verify, noManagedBackups, noBakFiles, installedVersion, taskList } = helpers(repo, run);
      assert.equal(await installedVersion(), baseVersion);
      const baseManifests = await assertInstalledBase(repo);
      const released = Object.fromEntries(await Promise.all(shipped123
        .map(async (file) => [file, await readFile(path.join(repo, file))])));
      for (const file of changed) {
        assert.notDeepEqual(lf(released[file]), lf(await readFile(path.join(root, "pkg", file))), file + " changes");
      }
      const releasedManifests = await manifests();
      const seededReadme = mode === "native" ? await readFile(path.join(repo, kanbanReadme)) : null;
      if (mode === "native") {
        assert.deepEqual(seededReadme, git(["show", baseSha + ":pkg/" + kanbanReadme], "buffer").stdout);
      } else {
        await assert.rejects(readFile(path.join(repo, kanbanReadme)), { code: "ENOENT" });
      }

      // U-03/U-04: exact refresh set and no false local edits.
      const preview = setup(current, "--check");
      assert.equal(preview.changesRequired, true);
      assert.deepEqual(preview.wouldCreate, []);
      assert.deepEqual(sorted(preview.wouldRefresh), refreshed);
      assert.deepEqual(managedWarnings(preview), []);
      await noManagedBackups();
      const upgrade = setup(current);
      assert.equal(upgrade.taskTracker.mode, mode);
      assert.deepEqual(upgrade.created, []);
      assert.deepEqual(sorted(upgrade.refreshed), refreshed);
      assert.deepEqual(managedWarnings(upgrade), []);
      await noManagedBackups();
      await noBakFiles();
      await assertShipped(repo);
      assert.equal(await installedVersion(), target);
      await assertUpgradedManifests(repo, baseManifests);
      await assertReadPaths(repo, run);
      // U-08: the consumer ICM graph reaches the new contract.
      const checked = verify().checked;
      assert.ok(checked.includes(testing), checked.join(","));
      assert.ok(checked.includes(branches));
      if (mode === "native") assert.deepEqual(await readFile(path.join(repo, kanbanReadme)), seededReadme);
      else await assert.rejects(readFile(path.join(repo, kanbanReadme)), { code: "ENOENT" });

      // U-09: a second run changes nothing.
      const before = await treeDigest(path.join(repo, ".aihaus"));
      const second = setup(current, "--check");
      assert.equal(second.changesRequired, false);
      assert.deepEqual(second.wouldCreate, []);
      assert.deepEqual(second.wouldRefresh, []);
      assert.deepEqual(managedWarnings(second), []);
      const again = setup(current);
      assert.deepEqual(again.created, []);
      assert.deepEqual(again.refreshed, []);
      assert.deepEqual(managedWarnings(again), []);
      assert.equal(await treeDigest(path.join(repo, ".aihaus")), before);

      // U-17: move the twelve files that differ from 1.23.0 aside, then rerun the 1.23.0 installer.
      const aside = path.join(lab, "rollback-aside");
      const moved = Object.fromEntries(await Promise.all(rollbackSet.map(async (file) => [file, await readFile(path.join(repo, file))])));
      await moveAside(repo, aside, rollbackSet);
      const rollbackPreview = setup(old, "--check");
      assert.deepEqual(rollbackPreview.wouldCreate, []);
      assert.deepEqual(sorted(rollbackPreview.wouldRefresh), refreshed);
      assert.deepEqual(managedWarnings(rollbackPreview), []);
      const rollback = setup(old);
      assert.equal(rollback.taskTracker.mode, mode);
      assert.deepEqual(rollback.created, []);
      assert.deepEqual(sorted(rollback.refreshed), refreshed);
      assert.deepEqual(managedWarnings(rollback), []);
      await noManagedBackups();
      await noBakFiles();
      await assert.rejects(readFile(path.join(repo, testing)), { code: "ENOENT" });
      for (const [file, bytes] of Object.entries(released)) assert.deepEqual(await readFile(path.join(repo, file)), bytes, file);
      for (const [file, bytes] of Object.entries(moved)) assert.deepEqual(await readFile(path.join(aside, file)), bytes, file);
      assert.equal(await installedVersion(), baseVersion);
      assert.deepEqual(await manifests(), releasedManifests);
      verify();
      assert.equal(setup(old, "--check").changesRequired, false);

      // U-19: upgrading again after the rollback stays clean.
      assert.deepEqual(managedWarnings(setup(current)), []);
      await noManagedBackups();
      await noBakFiles();
      assert.equal(setup(current, "--check").changesRequired, false);
      assert.equal(await installedVersion(), target);
      await assertShipped(repo);

      // U-10: project data survives every step.
      const cards = taskList();
      assert.ok(cards.tasks.some(({ id }) => id === "T-old"));
      assert.equal(cards.legacyReadOnly ?? false, mode === "external");
      for (const [file, bytes] of Object.entries(preserved)) {
        assert.equal(await readFile(path.join(repo, file), "utf8"), bytes, file);
      }
      if (mode === "native") assert.deepEqual(await readFile(path.join(repo, kanbanReadme)), seededReadme);
      else await assert.rejects(readFile(path.join(repo, kanbanReadme)), { code: "ENOENT" });
    }));
}

// U-05: without the eight recorded digests, the same upgrade reports false local edits.
test("U-05 control without the eight 1.23.0 digests reports seven local edits", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    await installBase(lab, run, setup, "native");
    const control = path.join(lab, "control-pkg");
    await cp(path.join(root, "pkg"), control, { recursive: true });
    const trimmed = JSON.parse(historyBytes.toString("utf8"));
    for (const [file, digest] of Object.entries(recorded)) {
      trimmed.files[file] = trimmed.files[file].filter((entry) => entry !== digest);
      if (!trimmed.files[file].length) delete trimmed.files[file];
    }
    await writeFile(path.join(control, "adapters/managed-history.json"), JSON.stringify(trimmed, null, 2) + "\n");
    const falsePositives = [branches, harness, opsSafety, ...roles];
    const installed = Object.fromEntries(await Promise.all(falsePositives.map(async (file) => [file, await readFile(path.join(repo, file))])));
    const expected = falsePositives.map((file) => localEdit(file, installed[file])).sort();
    const preview = setup(path.join(control, "setup.mjs"), "--check");
    assert.deepEqual(sorted(managedWarnings(preview)), expected);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    const upgrade = setup(path.join(control, "setup.mjs"));
    assert.deepEqual(sorted(managedWarnings(upgrade)), expected);
    const backups = await listFiles(path.join(repo, ".aihaus/backups/managed"));
    assert.deepEqual(backups, falsePositives.map((file) => sha256(installed[file]) + "/" + file.slice(".aihaus/".length)).sort());
  }));

// U-11: a local file at the new contract path is refused before any write, even with --force.
test("U-11 upgrade from " + baseVersion + " refuses a local testing.md", () =>
  fixture(async ({ lab, repo, run, setup, refuse }) => {
    await installBase(lab, run, setup, "native");
    const { manifests, installedVersion } = helpers(repo, run);
    const local = Buffer.from("# Local contract\n\nProject-owned test notes.\n");
    await put(repo, testing, local);
    const releasedManifests = await manifests();
    const before = await treeDigest(repo);
    for (const args of [["--check"], [], ["--force"]]) {
      const error = refuse(current, ...args);
      assert.match(error, /upgrade collision at /);
      assert.ok(mentions(error, testing), error);
      assert.deepEqual(await readFile(path.join(repo, testing)), local);
      assert.equal(await installedVersion(), baseVersion);
      assert.deepEqual(await manifests(), releasedManifests);
      assert.equal(await treeDigest(repo), before);
      assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    }
    // Moving the local file aside lets the upgrade proceed without false local edits.
    await rename(path.join(repo, testing), path.join(lab, "aside-testing.md"));
    const upgrade = setup(current);
    assert.deepEqual(sorted(upgrade.refreshed), refreshed);
    assert.deepEqual(managedWarnings(upgrade), []);
    assert.equal(await installedVersion(), target);
    await assertShipped(repo);
    assert.deepEqual(await readFile(path.join(lab, "aside-testing.md")), local);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
  }));

// U-12: a local testing.md that already matches the package bytes is not a collision.
test("U-12 upgrade from " + baseVersion + " accepts a local testing.md identical to the package", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    await installBase(lab, run, setup, "native");
    const { installedVersion, noManagedBackups } = helpers(repo, run);
    const packaged = await readFile(path.join(root, "pkg", testing));
    await put(repo, testing, packaged);
    const preview = setup(current, "--check");
    assert.deepEqual(sorted(preview.wouldRefresh), refreshed);
    assert.deepEqual(managedWarnings(preview), []);
    const upgrade = setup(current);
    assert.deepEqual(managedWarnings(upgrade), []);
    await noManagedBackups();
    assert.equal(await installedVersion(), target);
    assert.deepEqual(await readFile(path.join(repo, testing)), packaged);
  }));

// U-13: real local edits to two changed files are backed up and replaced.
test("U-13 upgrade from " + baseVersion + " preserves two real local edits", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    await installBase(lab, run, setup, "native");
    const files = [evidence, roles[0]];
    const edited = {};
    for (const file of files) {
      edited[file] = Buffer.concat([await readFile(path.join(repo, file)), Buffer.from("Local project note.\n")]);
      await writeFile(path.join(repo, file), edited[file]);
    }
    const expected = files.map((file) => localEdit(file, edited[file])).sort();
    assert.deepEqual(sorted(managedWarnings(setup(current, "--check"))), expected);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    assert.deepEqual(sorted(managedWarnings(setup(current))), expected);
    const backups = await listFiles(path.join(repo, ".aihaus/backups/managed"));
    assert.equal(backups.length, 2);
    for (const file of files) {
      const backup = sha256(edited[file]) + "/" + file.slice(".aihaus/".length);
      assert.ok(backups.includes(backup), file);
      assert.deepEqual(await readFile(path.join(repo, ".aihaus/backups/managed", backup)), edited[file]);
      assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)));
    }
  }));

// U-21: a 1.23.0 project with a local edit in each of the eleven changed files keeps every edit in a backup.
test("U-21 upgrade from " + baseVersion + " with local edits in the eleven changed files", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    const preserved = preservedFor("native");
    for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
    await installBase(lab, run, setup, "native");
    const { verify, installedVersion, taskList } = helpers(repo, run);
    const edited = {};
    for (const file of changed) {
      edited[file] = Buffer.concat([await readFile(path.join(repo, file)), Buffer.from("Aligned project rule.\n")]);
      await writeFile(path.join(repo, file), edited[file]);
    }
    const expected = changed.map((file) => localEdit(file, edited[file])).sort();
    const backupsDir = path.join(repo, ".aihaus/backups/managed");

    const preview = setup(current, "--check");
    assert.equal(preview.changesRequired, true);
    assert.deepEqual(sorted(managedWarnings(preview)), expected);
    assert.equal(preview.warnings.filter((warning) => /collision/i.test(warning)).length, 0);
    assert.deepEqual(await listFiles(backupsDir), []);

    const upgrade = setup(current);
    assert.deepEqual(sorted(managedWarnings(upgrade)), expected);
    const backups = await listFiles(backupsDir);
    assert.deepEqual(backups, changed.map((file) => sha256(edited[file]) + "/" + file.slice(".aihaus/".length)).sort());
    for (const file of changed) {
      const backup = path.join(backupsDir, sha256(edited[file]), file.slice(".aihaus/".length));
      assert.deepEqual(await readFile(backup), edited[file], file);
    }
    for (const file of [testing, ...changed]) {
      assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)), file);
    }
    const contract = (await readFile(path.join(repo, testing), "utf8")).replace(/\r\n/g, "\n");
    for (const heading of ["Local diff-scoped dev tests", "Mutation testing and focused negative proof", "Intermediate integration reuse"]) {
      assert.ok(contract.includes("\n## " + heading + "\n"), heading);
    }
    assert.equal(await installedVersion(), target);
    assert.ok(verify().checked.includes(testing));
    for (const [file, bytes] of Object.entries(preserved)) {
      assert.equal(await readFile(path.join(repo, file), "utf8"), bytes, file);
    }
    assert.ok(taskList().tasks.some(({ id }) => id === "T-old"));

    const backupTree = await treeDigest(backupsDir);
    const second = setup(current, "--check");
    assert.equal(second.changesRequired, false);
    assert.deepEqual(managedWarnings(second), []);
    assert.equal(await treeDigest(backupsDir), backupTree);
  }));

// U-14/U-15: a local release tarball builds deterministically and upgrades 1.23.0 offline.
test("U-14/U-15 local " + target + " release tarball upgrades the " + baseVersion + " release offline", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    const head = git(["rev-parse", "HEAD"]).stdout.trim();
    assert.match(head, /^[0-9a-f]{40}$/);
    const dist = path.join(lab, "dist");
    await mkdir(dist);
    const built = JSON.parse(run(process.execPath, [builder, "--tag", releaseTag, "--commit", head, "--out", dist, "--json"], { cwd: root }));
    assert.equal(built.ok, true);
    assert.equal(built.version, target);
    assert.equal(built.tag, releaseTag);
    assert.equal(path.basename(built.asset), "aihaus-flow-" + releaseTag + ".tgz");
    assert.equal(path.dirname(built.asset), dist);
    const archive = await readFile(built.asset);
    assert.equal(await readFile(built.checksum, "utf8"), sha256(archive) + "  aihaus-flow-" + releaseTag + ".tgz\n");
    const unpacked = path.join(lab, "unpacked");
    await mkdir(unpacked);
    run("tar", ["-xzf", built.asset, "-C", unpacked], { cwd: lab });
    const packed = (file) => readFile(path.join(unpacked, "package", file));
    assert.equal((await packed("VERSION")).toString("utf8"), target + "\n");
    assert.equal(JSON.parse((await packed("package.json")).toString("utf8")).version, target);
    assert.deepEqual(JSON.parse((await packed("RELEASE.json")).toString("utf8")), {
      schema: "aihaus.release.v1", distribution: "github-release", version: target, tag: releaseTag, commit: head,
    });
    assert.deepEqual(await packed("adapters/managed-history.json"), historyBytes);
    for (const file of shipped) assert.deepEqual(await packed(file), await readFile(path.join(root, "pkg", file)), file);

    await installBase(lab, run, setup, "native");
    const baseManifests = await assertInstalledBase(repo);
    const npmCommand = process.platform === "win32" ? process.execPath : "npm";
    const npmPrefix = process.platform === "win32"
      ? [path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")]
      : [];
    const env = {
      npm_config_cache: path.join(lab, "npm-cache"), npm_config_offline: "true",
      npm_config_audit: "false", npm_config_fund: "false", npm_config_update_notifier: "false",
    };
    const init = (...args) => JSON.parse(run(npmCommand,
      [...npmPrefix, "exec", "--yes", "--package=" + built.asset, "--", "aihaus", "init", "--target", repo, "--json", ...args], { env }));
    const preview = init("--check");
    assert.equal(preview.changesRequired, true);
    assert.deepEqual(preview.wouldCreate, []);
    assert.deepEqual(sorted(preview.wouldRefresh), refreshed);
    assert.deepEqual(managedWarnings(preview), []);
    const upgrade = init();
    assert.equal(upgrade.ok, true);
    assert.equal(upgrade.source.distribution, "github-release");
    assert.equal(upgrade.source.version, target);
    assert.equal(upgrade.source.ref, releaseTag);
    assert.equal(upgrade.source.commit, head);
    assert.deepEqual(upgrade.created, []);
    assert.deepEqual(sorted(upgrade.refreshed), refreshed);
    assert.deepEqual(managedWarnings(upgrade), []);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), target);
    await assertUpgradedManifests(repo, baseManifests);
    await assertShipped(repo);
    assert.equal(init("--check").changesRequired, false);
  }));

// U-16: the 1.23.0 installer refuses an unprepared rollback, as UPGRADE.md documents.
test("U-16 rollback to " + baseVersion + " without moving the changed files is refused before any write", () =>
  fixture(async ({ lab, repo, run, setup, refuse }) => {
    const old = await installBase(lab, run, setup, "native");
    const { manifests, installedVersion } = helpers(repo, run);
    setup(current);
    assert.equal(await installedVersion(), target);
    const upgradedManifests = await manifests();
    const before = await treeDigest(repo);
    for (const args of [["--check"], [], ["--force"]]) {
      assert.match(refuse(old, ...args), /upgrade collision/);
      assert.equal(await treeDigest(repo), before);
      assert.equal(await installedVersion(), target);
      assert.deepEqual(await manifests(), upgradedManifests);
      assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    }
    // Each of the eleven changed files alone is enough to stop it.
    const aside = path.join(lab, "rollback-aside");
    await moveAside(repo, aside, rollbackSet);
    for (const file of changed) {
      await rename(path.join(aside, file), path.join(repo, file));
      const probe = await treeDigest(repo);
      const error = refuse(old, "--check");
      assert.match(error, /upgrade collision/);
      assert.ok(mentions(error, file), error);
      assert.equal(await treeDigest(repo), probe);
      await rename(path.join(repo, file), path.join(aside, file));
    }
  }));

// U-18: a rollback that forgets testing.md keeps it as unknown content, as UPGRADE.md warns.
test("U-18 rollback to " + baseVersion + " that forgets testing.md keeps it as unknown content", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    const old = await installBase(lab, run, setup, "native");
    const { installedVersion, verify, noManagedBackups } = helpers(repo, run);
    setup(current);
    await moveAside(repo, path.join(lab, "rollback-aside"), changed);
    const expected = ["Unknown content preserved at " + testing];
    assert.deepEqual(managedWarnings(setup(old, "--check")), expected);
    assert.deepEqual(managedWarnings(setup(old)), expected);
    await noManagedBackups();
    assert.equal(await installedVersion(), baseVersion);
    assert.deepEqual(await readFile(path.join(repo, testing)), await readFile(path.join(root, "pkg", testing)));
    assert.ok(verify().checked.includes(testing));
  }));

// U-22: a rollback that forgets one changed room is refused before any write.
test("U-22 rollback to " + baseVersion + " that forgets the feature room is refused", () =>
  fixture(async ({ lab, repo, run, setup, refuse }) => {
    const old = await installBase(lab, run, setup, "native");
    const { installedVersion } = helpers(repo, run);
    setup(current);
    const feature = rooms[1];
    await moveAside(repo, path.join(lab, "rollback-aside"), rollbackSet.filter((file) => file !== feature));
    const before = await treeDigest(repo);
    for (const args of [["--check"], []]) {
      const error = refuse(old, ...args);
      assert.match(error, /upgrade collision at /);
      assert.ok(mentions(error, feature), error);
      assert.equal(await treeDigest(repo), before);
      assert.equal(await installedVersion(), target);
    }
  }));

// U-23: UPGRADE.md and CHANGELOG.md describe the measured behavior.
test("U-23 upgrade guide and changelog match the lab", async () => {
  const upgrade = (await readFile(path.join(root, "UPGRADE.md"), "utf8")).replace(/\r\n/g, "\n");
  const start = upgrade.indexOf("\n## Roll back to " + baseVersion + "\n");
  assert.notEqual(start, -1);
  const rollback = flat(upgrade.slice(start, upgrade.indexOf("\n## ", start + 1)));
  for (const file of rollbackSet) assert.ok(rollback.includes("`" + file + "`"), file);
  assert.ok(rollback.includes("Save those twelve files outside their active paths."));
  assert.ok(rollback.includes("`testing.md` left in place as unknown content (`Unknown content preserved`), so move it too."));
  assert.ok(rollback.includes("from 1.24.0, save ten files"));
  assert.ok(rollback.includes("leaves no `.aihaus/contracts/testing.md`"));
  const changes = flat(upgrade.slice(upgrade.indexOf("\n## What " + target + " changes\n")));
  for (const phrase of [
    "Compatibility for a project that aligned managed files",
    "copies the edited bytes to `.aihaus/backups/managed/<hash>/...`, reports `Local edit`, and replaces the file with the package text.",
    "Do not delete the backups, do not use `--force` as a workaround, and do not copy a backup back over the managed file.",
    "the preview stops with `upgrade collision` (exit 2) and writes nothing, even with `--force`.",
  ]) {
    assert.ok(changes.includes(phrase), phrase);
  }
  const changelog = flat((await readFile(path.join(root, "pkg/CHANGELOG.md"), "utf8")).split("\n## " + baseVersion + " ")[0]);
  for (const phrase of ["Compatibility for a project that aligned managed files", "`Local edit`", "`upgrade collision` (exit 2)", "ten files"]) {
    assert.ok(changelog.includes(phrase), phrase);
  }
  requireCommit(baseSha);
  const baseLines = git(["show", baseSha + ":UPGRADE.md"]).stdout.replace(/\r\n/g, "\n").split("\n").slice(43, 54);
  assert.deepEqual(upgrade.split("\n").slice(43, 54), baseLines);
});

// U-20: the lab leaves the source checkout untouched and the release pins unchanged.
test("U-20 upgrade v1240 lab leaves the source checkout clean", () => {
  assert.equal(sourceStatus(), statusBefore);
  const pinned = git(["diff", "--quiet", "HEAD", "--", "pkg/VERSION", "pkg/package.json", "pkg/adapters/managed-history.json"]);
  assert.equal(pinned.status, 0);
});
