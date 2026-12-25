import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
// Released 1.21.0 package; 1.22.0 shipped the autonomy contract and 1.24.0 still ships it.
const base = "06eda798c9d154d40ebd0021eb7d62ec9388cab1";
const current = path.join(root, "pkg/setup.mjs");
const manifest = ".aihaus/manifest.json";
const icmManifest = ".aihaus/icm-manifest.json";
const version = ".aihaus/VERSION";
const autonomy = ".aihaus/contracts/autonomy.md";
const changed = [
  ".aihaus/contracts/harness.md",
  ".aihaus/contracts/ops-safety.md",
  ".aihaus/roles/orchestrator.md",
  ".aihaus/rooms/bugfix/CONTEXT.md",
  ".aihaus/rooms/feature/CONTEXT.md",
  ".aihaus/rooms/research/CONTEXT.md",
];
// Later changes 1.24.0 also ships; the 1.21.0 rollback moves them aside too.
const later = [
  ".aihaus/contracts/parallelism.md",
  ".aihaus/contracts/branches.md",
  ".aihaus/conventions.md",
  ".aihaus/roles/implementer.md",
  ".aihaus/roles/reviewer.md",
  ".aihaus/roles/verifier.md",
  ".aihaus/contracts/testing.md",
  ".aihaus/contracts/evidence.md",
  ".aihaus/contracts/adversarial-review.md",
];

async function put(repo, file, bytes) {
  const target = path.join(repo, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  return target;
}

async function fixture(runTest) {
  const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-autonomy-lab-"));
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
}

const sorted = (list) => [...list].sort();
const directories = [".aihaus/contracts/", ".aihaus/roles/", ".aihaus/rooms/"];
// The version bump also refreshes .aihaus/VERSION and both generated manifests.
const refreshedPaths = [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/conventions.md", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"];
const managedWarnings = (result) => result.warnings.filter((warning) => /Local edit|Unknown content|collision/i.test(warning));

for (const mode of ["native", "external"]) {
  test("real 1.21.0 upgrade adds the autonomy contract and rolls back cleanly (" + mode + ")", () =>
    fixture(async ({ lab, repo, run, setup }) => {
      const archive = path.join(lab, "base.tar");
      run("git", ["archive", "--format=tar", "--output", archive, base, "pkg"], root);
      run("tar", ["-xf", archive, "-C", lab]);
      const old = path.join(lab, "pkg/setup.mjs");
      assert.equal((await readFile(path.join(lab, "pkg/VERSION"), "utf8")).trim(), "1.21.0");
      const preserved = {
        ".aihaus/extensions/local.md": "Preserve extension.\n",
        ".aihaus/memory/project/project.md": "Preserve project bytes.\r\n",
        ".aihaus/memory/kanban/doing/T-old.md": "# Goal\n\nPreserve card.\n",
      };
      if (mode === "external") preserved[".aihaus/config.json"] = '{"task_tracker":{"mode":"external","provider":"linear"}}\n';
      for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
      assert.equal(setup(old).taskTracker.mode, mode);
      assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.21.0");
      await assert.rejects(readFile(path.join(repo, autonomy)), { code: "ENOENT" });
      const released = Object.fromEntries(await Promise.all(changed.map(async (file) =>
        [file, await readFile(path.join(repo, file))])));
      const installation = await readInstallationManifest(repo);
      const icm = await readIcmManifest(repo);
      assert.equal(installation.status, "valid");
      assert.equal(icm.status, "valid");
      assert.equal(installation.data.flow_version, "1.21.0");
      assert.equal(icm.data.schema, "aihaus.icm.v1");
      const manifests = async () => [await readFile(path.join(repo, manifest)), await readFile(path.join(repo, icmManifest))];
      const releasedManifests = await manifests();
      const verify = () => {
        const result = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/icm-verify.mjs"), "--repo", repo, "--json"]));
        assert.deepEqual(result.errors, []);
        assert.equal(result.ok, true);
        return result;
      };
      const noManagedBackups = () => assert.rejects(readFile(path.join(repo, ".aihaus/backups/managed")), { code: "ENOENT" });
      const noBakFiles = async () => assert.deepEqual((await readdir(path.join(repo, ".aihaus"), { recursive: true }))
        .filter((file) => file.endsWith(".bak")), []);

      // Upgrade to 1.24.0: managed history must recognize every 1.21.0 file.
      const preview = setup(current, "--check");
      assert.equal(preview.changesRequired, true);
      assert.deepEqual(preview.wouldCreate, []);
      assert.deepEqual(sorted(preview.wouldRefresh), refreshedPaths);
      assert.deepEqual(managedWarnings(preview), []);
      const upgrade = setup(current);
      assert.equal(upgrade.taskTracker.mode, mode);
      assert.deepEqual(upgrade.created, []);
      assert.deepEqual(sorted(upgrade.refreshed), refreshedPaths);
      assert.deepEqual(managedWarnings(upgrade), []);
      await noManagedBackups();
      assert.match(await readFile(path.join(repo, autonomy), "utf8"), /^# Contract: autonomy\n/);
      for (const file of changed) {
        assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)), file);
      }
      assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.24.0");
      // Both manifests keep their schemas; only flow_version moves to 1.24.0.
      const upgraded = await readInstallationManifest(repo);
      assert.equal(upgraded.status, "valid");
      assert.deepEqual(upgraded.data, { ...installation.data, flow_version: "1.24.0" });
      const upgradedIcm = await readIcmManifest(repo);
      assert.equal(upgradedIcm.status, "valid");
      assert.deepEqual(upgradedIcm.data, { ...icm.data, flow_version: "1.24.0" });
      assert.ok(verify().checked.includes(autonomy));
      const second = setup(current, "--check");
      assert.equal(second.changesRequired, false);
      assert.deepEqual(managedWarnings(second), []);

      // Rollback: move the 1.24.0 files aside, then rerun the pinned 1.21.0 installer.
      const aside = path.join(lab, "autonomy-rollback");
      for (const file of [autonomy, ...changed, ...later]) {
        await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
        await rename(path.join(repo, file), path.join(aside, file));
      }
      // The moved conventions.md is recreated; everything else in the set is refreshed.
      const rollbackRefreshed = refreshedPaths.filter((file) => file !== ".aihaus/conventions.md");
      const rollbackPreview = setup(old, "--check");
      assert.deepEqual(rollbackPreview.wouldCreate, [".aihaus/conventions.md"]);
      assert.deepEqual(sorted(rollbackPreview.wouldRefresh), rollbackRefreshed);
      assert.deepEqual(managedWarnings(rollbackPreview), []);
      const rollback = setup(old);
      assert.equal(rollback.taskTracker.mode, mode);
      assert.deepEqual(rollback.created, [".aihaus/conventions.md"]);
      assert.deepEqual(sorted(rollback.refreshed), rollbackRefreshed);
      assert.deepEqual(managedWarnings(rollback), []);
      await noManagedBackups();
      await noBakFiles();
      await assert.rejects(readFile(path.join(repo, autonomy)), { code: "ENOENT" });
      await assert.rejects(readFile(path.join(repo, later[0])), { code: "ENOENT" });
      await assert.rejects(readFile(path.join(repo, later[1])), { code: "ENOENT" });
      await assert.rejects(readFile(path.join(repo, ".aihaus/contracts/testing.md")), { code: "ENOENT" });
      for (const file of changed) assert.deepEqual(await readFile(path.join(repo, file)), released[file], file);
      assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.21.0");
      assert.deepEqual(await manifests(), releasedManifests);
      assert.equal(verify().checked.includes(autonomy), false);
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
