import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const current = path.join(root, "pkg/setup.mjs");
const history = JSON.parse(await readFile(path.join(root, "pkg/adapters/managed-history.json"), "utf8"));
const manifest = ".aihaus/manifest.json";
const icmManifest = ".aihaus/icm-manifest.json";
const version = ".aihaus/VERSION";
const autonomy = ".aihaus/contracts/autonomy.md";
const parallelism = ".aihaus/contracts/parallelism.md";
const branches = ".aihaus/contracts/branches.md";
const testing = ".aihaus/contracts/testing.md";
const conventions = ".aihaus/conventions.md";
const contracts = [".aihaus/contracts/harness.md", ".aihaus/contracts/ops-safety.md"];
// Contracts 1.24.0 changes for the lean local test pyramid.
const reviewContracts = [".aihaus/contracts/evidence.md", ".aihaus/contracts/adversarial-review.md"];
const roles = [
  ".aihaus/roles/implementer.md",
  ".aihaus/roles/orchestrator.md",
  ".aihaus/roles/reviewer.md",
  ".aihaus/roles/verifier.md",
];
const rooms = ["bugfix", "feature", "research"].map((room) => ".aihaus/rooms/" + room + "/CONTEXT.md");
// Both bases report 1.21.0; 1.22.0 shipped the parallelism contract, 1.23.0 adds the branches
// contract and changes conventions.md, and 1.24.0 adds the testing contract and changes the
// bugfix and feature rooms. The version bump also refreshes .aihaus/VERSION and both manifests.
const bases = [
  {
    name: "1.21.0 release",
    sha: "06eda798c9d154d40ebd0021eb7d62ec9388cab1",
    added: [autonomy, branches, parallelism, testing],
    changed: [...contracts, ...reviewContracts, conventions, ...roles, ...rooms],
    directories: [".aihaus/contracts/", ".aihaus/roles/", ".aihaus/rooms/"],
    refreshed: [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/conventions.md", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"],
    kept: [],
  },
  {
    name: "autonomy candidate",
    sha: "50849563129fea99de6d3ae7e358a7d5a17c69f0",
    added: [branches, parallelism, testing],
    changed: [...contracts, ...reviewContracts, conventions, ...roles, ...rooms.slice(0, 2)],
    directories: [".aihaus/contracts/", ".aihaus/roles/", ".aihaus/rooms/"],
    refreshed: [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/conventions.md", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"],
    kept: [autonomy, rooms[2]],
  },
];

function sourceStatus() {
  const status = spawnSync("git", ["status", "--porcelain=v1", "--untracked-files=all"], { cwd: root, encoding: "utf8" });
  assert.equal(status.status, 0, status.stderr);
  return status.stdout;
}
const statusBefore = sourceStatus();

const sorted = (list) => [...list].sort();
const lf = (bytes) => Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const managedWarnings = (result) => result.warnings.filter((warning) => /Local edit|Unknown content|collision/i.test(warning));

async function put(repo, file, bytes) {
  const target = path.join(repo, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  return target;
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

async function treeDigest(directory) {
  const hash = createHash("sha256");
  for (const file of await listFiles(directory)) {
    hash.update(file + "\0" + sha256(await readFile(path.join(directory, file))) + "\n");
  }
  return hash.digest("hex");
}

async function fixture(runTest) {
  const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-parallelism-lab-"));
  const repo = path.join(lab, "consumer");
  const profile = path.join(lab, "profile");
  function run(command, args, cwd = repo, exit = 0) {
    const result = spawnSync(command, args, {
      cwd, encoding: "utf8", timeout: 90_000,
      env: { ...process.env, HOME: profile, USERPROFILE: profile },
    });
    assert.ifError(result.error);
    assert.equal(result.status, exit, result.stderr || result.stdout);
    return exit ? result.stderr : result.stdout;
  }
  const setup = (script, ...args) =>
    JSON.parse(run(process.execPath, [script, "--target", repo, "--json", ...args]));
  try {
    await mkdir(repo);
    await mkdir(profile);
    run("git", ["init", "-b", "main"]);
    await runTest({ lab, repo, run, setup });
  } finally {
    assert.equal(path.dirname(lab), os.tmpdir());
    await rm(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
  await assert.rejects(readdir(lab), { code: "ENOENT" });
}

// Extracts the pinned base package; a missing commit fails loudly instead of skipping.
async function installBase(base, lab, run, setup, mode) {
  const probe = spawnSync("git", ["cat-file", "-e", base.sha + "^{commit}"], { cwd: root, encoding: "utf8" });
  assert.equal(probe.status, 0, "base commit " + base.sha + " is required for this lab: " + probe.stderr);
  const archive = path.join(lab, "base.tar");
  run("git", ["archive", "--format=tar", "--output", archive, base.sha, "pkg"], root);
  run("tar", ["-xf", archive, "-C", lab]);
  const old = path.join(lab, "pkg/setup.mjs");
  assert.equal((await readFile(path.join(lab, "pkg/VERSION"), "utf8")).trim(), "1.21.0");
  assert.equal(setup(old).taskTracker.mode, mode);
  return old;
}

for (const base of bases) {
  for (const mode of ["native", "external"]) {
    test("upgrade from " + base.name + " adds the parallelism contract and rolls back cleanly (" + mode + ")", () =>
      fixture(async ({ lab, repo, run, setup }) => {
        const preserved = {
          ".aihaus/extensions/local.md": "Preserve extension.\n",
          ".aihaus/memory/project/project.md": "Preserve project bytes.\r\n",
          ".aihaus/memory/kanban/doing/T-old.md": "# Goal\n\nPreserve card.\n",
        };
        if (mode === "external") preserved[".aihaus/config.json"] = '{"task_tracker":{"mode":"external","provider":"linear"}}\n';
        for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
        const old = await installBase(base, lab, run, setup, mode);
        assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.21.0");
        await assert.rejects(readFile(path.join(repo, parallelism)), { code: "ENOENT" });
        const released = Object.fromEntries(await Promise.all([...base.changed, ...base.kept].map(async (file) =>
          [file, await readFile(path.join(repo, file))])));
        for (const file of base.changed) {
          assert.notDeepEqual(lf(released[file]), lf(await readFile(path.join(root, "pkg", file))), file + " changes");
          // UPG-13: managed history knows the base bytes of every changed file.
          assert.ok(history.files[file]?.includes(sha256(lf(released[file]))), "managed history lacks base digest of " + file);
        }
        const installation = await readInstallationManifest(repo);
        const icm = await readIcmManifest(repo);
        assert.equal(installation.status, "valid");
        assert.equal(installation.data.schema, "aihaus.installation.v1");
        assert.equal(installation.data.flow_version, "1.21.0");
        assert.equal(icm.status, "valid");
        assert.equal(icm.data.schema, "aihaus.icm.v1");
        const manifests = async () => [await readFile(path.join(repo, manifest)), await readFile(path.join(repo, icmManifest))];
        const releasedManifests = await manifests();
        const verify = () => {
          const result = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/icm-verify.mjs"), "--repo", repo, "--json"]));
          assert.deepEqual(result.errors, []);
          assert.equal(result.ok, true);
          return result;
        };
        const noManagedBackups = async () => assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
        const noBakFiles = async () => assert.deepEqual((await listFiles(path.join(repo, ".aihaus"))).filter((file) => file.endsWith(".bak")), []);

        // Upgrade to 1.24.0: managed history must recognize every base file.
        const preview = setup(current, "--check");
        assert.equal(preview.changesRequired, true);
        assert.deepEqual(preview.wouldCreate, []);
        assert.deepEqual(sorted(preview.wouldRefresh), base.refreshed);
        assert.deepEqual(managedWarnings(preview), []);
        const upgrade = setup(current);
        assert.equal(upgrade.taskTracker.mode, mode);
        assert.deepEqual(upgrade.created, []);
        assert.deepEqual(sorted(upgrade.refreshed), base.refreshed);
        assert.deepEqual(managedWarnings(upgrade), []);
        await noManagedBackups();
        await noBakFiles();
        assert.match(await readFile(path.join(repo, parallelism), "utf8"), /^# Contract: parallelism\n/);
        for (const file of [...base.added, ...base.changed]) {
          assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)), file);
        }
        for (const file of base.kept) assert.deepEqual(await readFile(path.join(repo, file)), released[file], file);
        assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.24.0");
        // Both manifests keep their schemas; only flow_version moves to 1.24.0.
        const upgraded = await readInstallationManifest(repo);
        assert.equal(upgraded.status, "valid");
        assert.deepEqual(upgraded.data, { ...installation.data, flow_version: "1.24.0" });
        const upgradedIcm = await readIcmManifest(repo);
        assert.equal(upgradedIcm.status, "valid");
        assert.deepEqual(upgradedIcm.data, { ...icm.data, flow_version: "1.24.0" });
        const checked = verify().checked;
        assert.ok(checked.includes(parallelism));
        assert.ok(checked.includes(autonomy));
        // Factory v0.2 read paths stay where they were.
        for (const file of [".aihaus/MAP.md", ".aihaus/rooms/feature/CONTEXT.md", ".aihaus/tools/refresh.mjs", ...roles, ...contracts]) {
          await readFile(path.join(repo, file));
        }

        // UPG-07: a second apply changes nothing.
        const before = await treeDigest(path.join(repo, ".aihaus"));
        const second = setup(current, "--check");
        assert.equal(second.changesRequired, false);
        assert.deepEqual(managedWarnings(second), []);
        assert.deepEqual(managedWarnings(setup(current)), []);
        assert.equal(await treeDigest(path.join(repo, ".aihaus")), before);

        // Rollback: move the 1.24.0 files aside, then rerun the pinned base installer.
        const aside = path.join(lab, "parallelism-rollback");
        for (const file of [...base.added, ...base.changed]) {
          await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
          await rename(path.join(repo, file), path.join(aside, file));
        }
        // The moved conventions.md is recreated; everything else in the set is refreshed.
        const rollbackRefreshed = base.refreshed.filter((file) => file !== conventions);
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
        await assert.rejects(readFile(path.join(repo, parallelism)), { code: "ENOENT" });
        await assert.rejects(readFile(path.join(repo, branches)), { code: "ENOENT" });
        await assert.rejects(readFile(path.join(repo, testing)), { code: "ENOENT" });
        for (const file of [...base.changed, ...base.kept]) {
          assert.deepEqual(await readFile(path.join(repo, file)), released[file], file);
        }
        assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.21.0");
        assert.deepEqual(await manifests(), releasedManifests);
        assert.equal(verify().checked.includes(parallelism), false);
        assert.equal(setup(old, "--check").changesRequired, false);

        // Upgrading again after the rollback stays clean.
        assert.deepEqual(managedWarnings(setup(current)), []);
        await noManagedBackups();
        assert.equal(setup(current, "--check").changesRequired, false);
        const cards = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/task.mjs"), "list", "--json"]));
        assert.ok(cards.tasks.some(({ id }) => id === "T-old"));
        assert.equal(cards.legacyReadOnly ?? false, mode === "external");
        for (const [file, bytes] of Object.entries(preserved)) {
          assert.equal(await readFile(path.join(repo, file), "utf8"), bytes, file);
        }
      }));
  }

  // UPG-06: a real local edit is still detected and preserved.
  test("upgrade from " + base.name + " preserves a real local edit", () =>
    fixture(async ({ lab, repo, run, setup }) => {
      await installBase(base, lab, run, setup, "native");
      const harness = ".aihaus/contracts/harness.md";
      const edited = Buffer.concat([await readFile(path.join(repo, harness)), Buffer.from("Local project note.\n")]);
      await writeFile(path.join(repo, harness), edited);
      const expected = ["Local edit at " + harness];
      const preview = setup(current, "--check");
      assert.deepEqual(managedWarnings(preview).map((warning) => warning.split(" preserved in ")[0]), expected);
      const upgrade = setup(current);
      const warnings = managedWarnings(upgrade);
      assert.deepEqual(warnings.map((warning) => warning.split(" preserved in ")[0]), expected);
      const backups = await listFiles(path.join(repo, ".aihaus/backups/managed"));
      assert.equal(backups.length, 1);
      assert.ok(backups[0].endsWith("/contracts/harness.md"));
      assert.deepEqual(await readFile(path.join(repo, ".aihaus/backups/managed", backups[0])), edited);
      assert.deepEqual(await readFile(path.join(repo, harness)), await readFile(path.join(root, "pkg", harness)));
    }));
}

// UPG-14: the lab leaves the source checkout untouched.
test("parallelism upgrade lab leaves the source checkout clean", () => {
  assert.equal(sourceStatus(), statusBefore);
  const pinned = spawnSync("git", ["diff", "--quiet", "HEAD", "--", "pkg/VERSION", "pkg/package.json"], { cwd: root });
  assert.equal(pinned.status, 0);
});
