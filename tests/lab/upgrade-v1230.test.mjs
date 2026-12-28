import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

// Upgrade and rollback lab from the 1.22.0 release to the current release (1.25.0), which keeps the
// branch flow and testing contracts. Run it on the host with
// `node --test tests/lab/upgrade-v1230.test.mjs`; it needs the full Git history.
const root = fileURLToPath(new URL("../..", import.meta.url));
const current = path.join(root, "pkg/setup.mjs");
const builder = path.join(root, "tools/build-package-release.mjs");
const historyBytes = await readFile(path.join(root, "pkg/adapters/managed-history.json"));
const history = JSON.parse(historyBytes.toString("utf8"));
const target = "1.25.0";
const baseVersion = "1.22.0";
const releaseTag = "v" + target;
const baseSha = "e8ad2d5c113d301e09e59e7c5da1e6566c9213c6";
const manifest = ".aihaus/manifest.json";
const icmManifest = ".aihaus/icm-manifest.json";
const version = ".aihaus/VERSION";
const autonomy = ".aihaus/contracts/autonomy.md";
const parallelism = ".aihaus/contracts/parallelism.md";
const branches = ".aihaus/contracts/branches.md";
const testing = ".aihaus/contracts/testing.md";
const evidence = ".aihaus/contracts/evidence.md";
const adversarial = ".aihaus/contracts/adversarial-review.md";
const conventions = ".aihaus/conventions.md";
const harness = ".aihaus/contracts/harness.md";
const kanbanReadme = ".aihaus/memory/kanban/README.md";
const roles = ["implementer", "orchestrator", "reviewer", "verifier"].map((role) => ".aihaus/roles/" + role + ".md");
const rooms = ["bugfix", "feature", "research"].map((room) => ".aihaus/rooms/" + room + "/CONTEXT.md");
// The eleven 1.22.0 files that differ in 1.25.0: seven changed by 1.23.0 and four more changed by 1.24.0.
const changed = [harness, ".aihaus/contracts/ops-safety.md", conventions, ...roles, evidence, adversarial, ...rooms.slice(0, 2)];
const changed125 = [adversarial, branches, evidence, ".aihaus/contracts/ops-safety.md", testing];
const refreshed = [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/conventions.md", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"];
const shipped = [
  ".aihaus/MAP.md", ".aihaus/REFRESH.md", ".aihaus/THIRD-PARTY-NOTICES.md",
  ".aihaus/artifacts/CHECKLIST-EXECUCAO.md", ".aihaus/artifacts/RECIBO-FINAL.md",
  adversarial, autonomy, branches, evidence, harness,
  ".aihaus/contracts/ops-safety.md", parallelism, ".aihaus/contracts/project-bootstrap.md", testing,
  conventions, ".aihaus/guides/brownfield.md", ".aihaus/guides/greenfield.md",
  ".aihaus/guides/icm.md", ".aihaus/guides/integrity.md", ...roles.slice(0, 2), ".aihaus/roles/planner.md",
  ".aihaus/roles/researcher.md", ...roles.slice(2), ...rooms,
  ".aihaus/tools/evidence-reuse.mjs", ".aihaus/tools/evidence-validate.mjs", ".aihaus/tools/history.mjs",
  ".aihaus/tools/icm-verify.mjs", ".aihaus/tools/install-manifest.mjs", ".aihaus/tools/online-action-gate.mjs",
  ".aihaus/tools/path-safety.mjs", ".aihaus/tools/refresh.mjs", ".aihaus/tools/scope-check.mjs",
  ".aihaus/tools/task.mjs", ".aihaus/tools/tracker-config.mjs",
];
// The 37 files 1.22.0 shipped: everything 1.25.0 ships except the branches and testing contracts.
const shipped122 = shipped.filter((file) => file !== branches && file !== testing);
// The 38 files 1.23.0 shipped: everything 1.25.0 ships except the testing contract.
const shipped123 = shipped.filter((file) => file !== testing);
const gitUser = ["-c", "user.name=lab", "-c", "user.email=lab@example.invalid", "-c", "commit.gpgsign=false"];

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
const managedWarnings = (result) => result.warnings.filter((warning) => /Local edit|Unknown content|collision/i.test(warning));
const mentions = (text, file) => text.includes(file) || text.includes(file.split("/").join(path.sep));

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

async function fixture(runTest) {
  const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-v1230-lab-"));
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

// U-01: extracts the pinned 1.22.0 package and installs it.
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
  await assert.rejects(readFile(path.join(repo, branches)), { code: "ENOENT" });
  return { installation, icm };
}

// U-05: only flow_version changes; both schemas stay exact.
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

// U-06: the Factory v0.2 read paths stay where they were and refresh status still runs.
async function assertFactoryPaths(repo, run) {
  const contracts = await listFiles(path.join(repo, ".aihaus/contracts"));
  assert.ok(contracts.includes("branches.md"), contracts.join(","));
  for (const file of [".aihaus/MAP.md", ".aihaus/REFRESH.md", ".aihaus/rooms/feature/CONTEXT.md", ".aihaus/tools/refresh.mjs",
    ...roles, ...contracts.map((name) => ".aihaus/contracts/" + name)]) {
    assert.ok((await readFile(path.join(repo, file))).length > 0, file);
  }
  const status = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/refresh.mjs"), "--repo", repo, "--status", "--json"]));
  assert.equal(typeof status, "object");
}

// U-12: the consumer ref set, HEAD and local config, so a run can prove it created no branch.
function gitState(run) {
  return {
    refs: run("git", ["for-each-ref", "--format=%(refname)", "refs/heads"]),
    head: run("git", ["rev-parse", "HEAD"]),
    config: run("git", ["config", "--local", "--list"]),
  };
}

function seedMainOnly(run) {
  run("git", [...gitUser, "commit", "--allow-empty", "-m", "lab main"]);
  assert.equal(run("git", ["for-each-ref", "--format=%(refname)", "refs/heads"]), "refs/heads/main\n");
}

// U-02: the managed history lists 1.23.0 and 1.24.0 exactly and knows every 1.22.0 digest.
test("U-02 managed history records 1.23.0, 1.24.0, 1.25.0 and every 1.22.0 digest", async () => {
  assert.ok(history.commits.includes(baseSha), baseSha);
  assert.equal(shipped122.length, 37);
  assert.deepEqual(history.versions[baseVersion], shipped122);
  assert.equal(shipped123.length, 38);
  assert.deepEqual(history.versions["1.23.0"], shipped123);
  assert.equal(shipped.length, 39);
  assert.deepEqual(history.versions["1.24.0"], shipped);
  assert.deepEqual(history.versions[target], shipped);
  assert.deepEqual(sorted(shipped), shipped);
  assert.equal(shipped.indexOf(branches), 7);
  assert.equal(shipped.indexOf(testing), 13);
  assert.deepEqual(history.files[testing], ["c5697ae7d5ccd6e040ae39a9ab414ce6e3ea366168fe5e23e2a51df153cb20db"]);
  requireCommit(baseSha);
  assert.notEqual(git(["show", baseSha + ":pkg/" + branches], "buffer").status, 0, "branches.md is new after 1.22.0");
  for (const file of shipped122) {
    const shown = git(["show", baseSha + ":pkg/" + file], "buffer");
    assert.equal(shown.status, 0, file + " at " + baseSha);
    assert.ok(history.files[file]?.includes(sha256(lf(shown.stdout))), "managed history lacks the 1.22.0 digest of " + file);
  }
  for (const file of changed) {
    const shown = git(["show", baseSha + ":pkg/" + file], "buffer");
    const currentDigest = sha256(lf(await readFile(path.join(root, "pkg", file))));
    // Current bytes are known only for files carried forward from an earlier release.
    assert.equal(history.files[file]?.includes(currentDigest), !changed125.includes(file), file + " current digest and the history");
    assert.notEqual(sha256(lf(shown.stdout)), currentDigest, file + " changes");
  }
  for (const file of changed125) {
    const currentDigest = sha256(lf(await readFile(path.join(root, "pkg", file))));
    assert.ok(!history.files[file].includes(currentDigest), file);
  }
});

for (const mode of ["native", "external"]) {
  test("U-01, U-03..U-09, U-17, U-19 upgrade from " + baseVersion + " to " + target + " and roll back (" + mode + ")", () =>
    fixture(async ({ lab, repo, run, setup }) => {
      const preserved = preservedFor(mode);
      for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
      const old = await installBase(lab, run, setup, mode);
      const { manifests, verify, noManagedBackups, noBakFiles, installedVersion, taskList } = helpers(repo, run);
      assert.equal(await installedVersion(), baseVersion);
      const baseManifests = await assertInstalledBase(repo);
      const released = Object.fromEntries(await Promise.all(shipped122
        .map(async (file) => [file, await readFile(path.join(repo, file))])));
      for (const file of changed) {
        assert.notDeepEqual(lf(released[file]), lf(await readFile(path.join(root, "pkg", file))), file + " changes");
      }
      const releasedManifests = await manifests();
      // U-09: the seeded kanban README keeps the 1.22.0 bytes in native mode and stays absent in external mode.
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
      await assertFactoryPaths(repo, run);
      // U-07: the consumer ICM graph reaches the new contract.
      const checked = verify().checked;
      assert.ok(checked.includes(branches), checked.join(","));
      assert.ok(checked.includes(parallelism));
      if (mode === "native") assert.deepEqual(await readFile(path.join(repo, kanbanReadme)), seededReadme);
      else await assert.rejects(readFile(path.join(repo, kanbanReadme)), { code: "ENOENT" });

      // U-08: a second apply changes nothing.
      const before = await treeDigest(path.join(repo, ".aihaus"));
      const second = setup(current, "--check");
      assert.equal(second.changesRequired, false);
      assert.deepEqual(managedWarnings(second), []);
      const again = setup(current);
      assert.deepEqual(again.created, []);
      assert.deepEqual(again.refreshed, []);
      assert.deepEqual(managedWarnings(again), []);
      assert.equal(await treeDigest(path.join(repo, ".aihaus")), before);

      // U-17: move the thirteen files that differ from 1.22.0 aside, then rerun the 1.22.0 installer.
      const aside = path.join(lab, "rollback-aside");
      for (const file of [branches, testing, ...changed]) {
        await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
        await rename(path.join(repo, file), path.join(aside, file));
      }
      // The moved conventions.md is recreated; everything else in the set is refreshed.
      const rollbackRefreshed = refreshed.filter((file) => file !== conventions);
      const rollbackPreview = setup(old, "--check");
      assert.deepEqual(rollbackPreview.wouldCreate, [conventions]);
      assert.deepEqual(sorted(rollbackPreview.wouldRefresh), rollbackRefreshed);
      assert.deepEqual(managedWarnings(rollbackPreview), []);
      const rollback = setup(old);
      assert.equal(rollback.taskTracker.mode, mode);
      assert.deepEqual(rollback.created, [conventions]);
      assert.deepEqual(sorted(rollback.refreshed), rollbackRefreshed);
      assert.deepEqual(managedWarnings(rollback), []);
      await noManagedBackups();
      await noBakFiles();
      await assert.rejects(readFile(path.join(repo, branches)), { code: "ENOENT" });
      await assert.rejects(readFile(path.join(repo, testing)), { code: "ENOENT" });
      for (const [file, bytes] of Object.entries(released)) assert.deepEqual(await readFile(path.join(repo, file)), bytes, file);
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

      // U-09: project data survives every step.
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

// U-13: real local edits to files 1.22.0 shipped are still backed up.
test("U-13 upgrade from " + baseVersion + " preserves real local edits", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    await installBase(lab, run, setup, "native");
    const edited = {};
    for (const file of [harness, conventions]) {
      edited[file] = Buffer.concat([await readFile(path.join(repo, file)), Buffer.from("Local project note.\n")]);
      await writeFile(path.join(repo, file), edited[file]);
    }
    const expected = ["Local edit at " + harness, "Local edit at " + conventions].sort();
    const preview = setup(current, "--check");
    assert.deepEqual(managedWarnings(preview).map((warning) => warning.split(" preserved in ")[0]).sort(), expected);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    const upgrade = setup(current);
    assert.deepEqual(managedWarnings(upgrade).map((warning) => warning.split(" preserved in ")[0]).sort(), expected);
    const backups = await listFiles(path.join(repo, ".aihaus/backups/managed"));
    assert.equal(backups.length, 2);
    for (const file of [harness, conventions]) {
      const suffix = "/" + file.slice(".aihaus/".length);
      const backup = backups.find((entry) => entry.endsWith(suffix));
      assert.ok(backup, file);
      assert.equal(backup.split("/")[0], sha256(edited[file]));
      assert.deepEqual(await readFile(path.join(repo, ".aihaus/backups/managed", backup)), edited[file]);
      assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)));
    }
  }));

// U-10: a local file at the new contract path is refused before any write.
test("U-10 upgrade from " + baseVersion + " refuses a local branches.md", () =>
  fixture(async ({ lab, repo, run, setup, refuse }) => {
    await installBase(lab, run, setup, "native");
    const { manifests, installedVersion } = helpers(repo, run);
    const local = Buffer.from("# Local contract\n\nProject-owned branch notes.\n");
    await put(repo, branches, local);
    const releasedManifests = await manifests();
    const before = await treeDigest(repo);
    for (const args of [["--check"], [], ["--force"]]) {
      const error = refuse(current, ...args);
      assert.match(error, /upgrade collision at /);
      assert.ok(mentions(error, branches), error);
      assert.deepEqual(await readFile(path.join(repo, branches)), local);
      assert.equal(await installedVersion(), baseVersion);
      assert.deepEqual(await manifests(), releasedManifests);
      assert.equal(await treeDigest(repo), before);
      assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    }
    // Moving the local file aside lets the upgrade proceed without false local edits.
    await rename(path.join(repo, branches), path.join(lab, "aside-branches.md"));
    const upgrade = setup(current);
    assert.deepEqual(sorted(upgrade.refreshed), refreshed);
    assert.deepEqual(managedWarnings(upgrade), []);
    assert.equal(await installedVersion(), target);
    await assertShipped(repo);
    assert.deepEqual(await readFile(path.join(lab, "aside-branches.md")), local);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
  }));

// U-11: a local branches.md that already matches the package bytes is not a collision.
test("U-11 upgrade from " + baseVersion + " accepts a local branches.md identical to the package", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    await installBase(lab, run, setup, "native");
    const { installedVersion, noManagedBackups } = helpers(repo, run);
    const packaged = await readFile(path.join(root, "pkg", branches));
    await put(repo, branches, packaged);
    const preview = setup(current, "--check");
    assert.deepEqual(sorted(preview.wouldRefresh), refreshed);
    assert.deepEqual(managedWarnings(preview), []);
    const upgrade = setup(current);
    assert.deepEqual(managedWarnings(upgrade), []);
    await noManagedBackups();
    assert.equal(await installedVersion(), target);
    assert.deepEqual(await readFile(path.join(repo, branches)), packaged);
  }));

// U-12: a project with only main installs and upgrades without creating branches or refs.
test("U-12 project with only main installs " + target + " fresh and seeds the kanban pointer", () =>
  fixture(async ({ repo, run, setup }) => {
    seedMainOnly(run);
    const { verify, installedVersion, taskList } = helpers(repo, run);
    const gitBefore = gitState(run);
    const install = setup(current);
    assert.equal(install.taskTracker.mode, "native");
    assert.deepEqual(managedWarnings(install), []);
    assert.equal(await installedVersion(), target);
    await assertShipped(repo);
    const readme = await readFile(path.join(repo, kanbanReadme));
    assert.deepEqual(readme, await readFile(path.join(root, "pkg", kanbanReadme)));
    assert.match(readme.toString("utf8"), /contracts\/branches\.md/);
    assert.ok(verify().checked.includes(branches));
    await assertFactoryPaths(repo, run);
    assert.ok(Array.isArray(taskList().tasks));
    assert.equal(setup(current, "--check").changesRequired, false);
    assert.deepEqual(gitState(run), gitBefore);
  }));

test("U-12 project with only main upgrades from " + baseVersion + " to " + target, () =>
  fixture(async ({ lab, repo, run, setup }) => {
    seedMainOnly(run);
    const { verify, installedVersion, taskList } = helpers(repo, run);
    await put(repo, ".aihaus/memory/kanban/doing/T-old.md", "# Goal\n\nPreserve card.\n");
    const gitBefore = gitState(run);
    await installBase(lab, run, setup, "native");
    const baseManifests = await assertInstalledBase(repo);
    const seededReadme = await readFile(path.join(repo, kanbanReadme));
    const preview = setup(current, "--check");
    assert.deepEqual(preview.wouldCreate, []);
    assert.deepEqual(sorted(preview.wouldRefresh), refreshed);
    assert.deepEqual(managedWarnings(preview), []);
    const upgrade = setup(current);
    assert.deepEqual(upgrade.created, []);
    assert.deepEqual(sorted(upgrade.refreshed), refreshed);
    assert.deepEqual(managedWarnings(upgrade), []);
    assert.equal(await installedVersion(), target);
    await assertUpgradedManifests(repo, baseManifests);
    await assertShipped(repo);
    assert.ok(verify().checked.includes(branches));
    await assertFactoryPaths(repo, run);
    assert.deepEqual(await readFile(path.join(repo, kanbanReadme)), seededReadme);
    assert.ok(taskList().tasks.some(({ id }) => id === "T-old"));
    assert.equal(setup(current, "--check").changesRequired, false);
    assert.deepEqual(gitState(run), gitBefore);
  }));

// U-14/U-15: a local release tarball builds deterministically and upgrades 1.22.0 offline.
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

// U-16: the 1.22.0 installer refuses an unprepared rollback, as UPGRADE.md documents.
test("U-16 rollback to " + baseVersion + " without moving the changed files is refused before any write", () =>
  fixture(async ({ lab, repo, run, setup, refuse }) => {
    const old = await installBase(lab, run, setup, "native");
    const { manifests, installedVersion } = helpers(repo, run);
    setup(current);
    assert.equal(await installedVersion(), target);
    const upgradedManifests = await manifests();
    const before = await treeDigest(repo);
    for (const args of [["--check"], []]) {
      assert.match(refuse(old, ...args), /upgrade collision/);
      assert.equal(await treeDigest(repo), before);
      assert.equal(await installedVersion(), target);
      assert.deepEqual(await manifests(), upgradedManifests);
      assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    }
    // Each of the eleven changed files alone is enough to stop it.
    const aside = path.join(lab, "rollback-aside");
    for (const file of changed) {
      await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
      await rename(path.join(repo, file), path.join(aside, file));
    }
    for (const file of changed) {
      await rename(path.join(aside, file), path.join(repo, file));
      const probe = await treeDigest(repo);
      const error = refuse(old, "--check");
      assert.match(error, /upgrade collision/);
      assert.ok(mentions(error, file), error);
      assert.equal(await treeDigest(repo), probe);
      await rename(path.join(repo, file), path.join(aside, file));
    }
    const upgrade = await readFile(path.join(root, "UPGRADE.md"), "utf8");
    const rollbackSection = upgrade.slice(upgrade.indexOf("## Roll back to " + baseVersion));
    assert.ok(upgrade.includes("## Roll back to " + baseVersion), "UPGRADE.md documents the rollback");
    const steps = rollbackSection.slice(0, rollbackSection.indexOf("\n## ", 3)).replace(/\s+/g, " ");
    assert.match(steps, /Save those thirteen files outside their active paths/);
    for (const file of [branches, testing, ...changed]) {
      assert.ok(steps.includes(file.startsWith(".aihaus/roles/") ? "`" + path.posix.basename(file) + "`" : "`" + file + "`"), file);
    }
  }));

// U-18: a rollback that moves testing.md but forgets branches.md keeps it as unknown content, as UPGRADE.md warns.
test("U-18 rollback to " + baseVersion + " that forgets branches.md keeps it as unknown content", () =>
  fixture(async ({ lab, repo, run, setup }) => {
    const old = await installBase(lab, run, setup, "native");
    const { installedVersion, verify, noManagedBackups } = helpers(repo, run);
    setup(current);
    const aside = path.join(lab, "rollback-aside");
    for (const file of [testing, ...changed]) {
      await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
      await rename(path.join(repo, file), path.join(aside, file));
    }
    // The 1.22.0 installer does not know the file: it keeps it and reports it as unknown content.
    const expected = ["Unknown content preserved at " + branches];
    const preview = setup(old, "--check");
    assert.deepEqual(managedWarnings(preview), expected);
    const rollback = setup(old);
    assert.deepEqual(managedWarnings(rollback), expected);
    await noManagedBackups();
    assert.equal(await installedVersion(), baseVersion);
    assert.deepEqual(await readFile(path.join(repo, branches)), await readFile(path.join(root, "pkg", branches)));
    assert.ok(verify().checked.includes(branches));
    const upgrade = await readFile(path.join(root, "UPGRADE.md"), "utf8");
    const section = upgrade.slice(upgrade.indexOf("## Roll back to " + baseVersion));
    assert.match(section.slice(0, section.indexOf("\n## ", 3)).replace(/\s+/g, " "), /`branches\.md` left in place as unknown content, so move it too/);
  }));

// U-20: the lab leaves the source checkout untouched and the release pins unchanged.
test("U-20 upgrade v1230 lab leaves the source checkout clean", () => {
  assert.equal(sourceStatus(), statusBefore);
  const pinned = git(["diff", "--quiet", "HEAD", "--", "pkg/VERSION", "pkg/package.json", "pkg/adapters/managed-history.json"]);
  assert.equal(pinned.status, 0);
});
