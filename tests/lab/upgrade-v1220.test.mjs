import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

// Upgrade and rollback lab from the 1.21.0 release and the parallelism change to the current
// release (1.25.0). Run it on the host with
// `node --test tests/lab/upgrade-v1220.test.mjs`; it needs the full Git history.
const root = fileURLToPath(new URL("../..", import.meta.url));
const current = path.join(root, "pkg/setup.mjs");
const builder = path.join(root, "tools/build-package-release.mjs");
const historyBytes = await readFile(path.join(root, "pkg/adapters/managed-history.json"));
const history = JSON.parse(historyBytes.toString("utf8"));
const target = "1.25.0";
const releaseTag = "v" + target;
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
const roles = ["implementer", "orchestrator", "reviewer", "verifier"].map((role) => ".aihaus/roles/" + role + ".md");
const rooms = ["bugfix", "feature", "research"].map((room) => ".aihaus/rooms/" + room + "/CONTEXT.md");
const changed = [harness, ".aihaus/contracts/ops-safety.md", evidence, adversarial, conventions, ...roles, ...rooms];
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
// The 37 files 1.22.0 shipped: everything 1.24.0 ships except the branches and testing contracts.
const shipped122 = shipped.filter((file) => file !== branches && file !== testing);
// The 38 files 1.23.0 shipped: everything 1.24.0 ships except the testing contract.
const shipped123 = shipped.filter((file) => file !== testing);
const bases = [
  {
    name: "1.21.0 release",
    sha: "06eda798c9d154d40ebd0021eb7d62ec9388cab1",
    added: [autonomy, branches, parallelism, testing],
    changed,
    refreshed: [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/conventions.md", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"],
  },
  {
    name: "parallelism change",
    sha: "b87d4bd77cbee598d98711180c82c46596751f34",
    added: [branches, testing],
    changed: [harness, ".aihaus/contracts/ops-safety.md", evidence, adversarial, conventions, ...roles, ...rooms.slice(0, 2)],
    refreshed: [".aihaus/VERSION", ".aihaus/contracts/", ".aihaus/conventions.md", ".aihaus/icm-manifest.json", ".aihaus/manifest.json", ".aihaus/roles/", ".aihaus/rooms/"],
  },
];
const [release121, intermediate] = bases;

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
  const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-v1220-lab-"));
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

// V-01: extracts the pinned base package and installs it.
async function installBase(base, lab, run, setup, mode) {
  requireCommit(base.sha);
  const archive = path.join(lab, "base.tar");
  run("git", ["archive", "--format=tar", "--output", archive, base.sha, "pkg"], { cwd: root });
  run("tar", ["-xf", archive, "-C", lab]);
  const old = path.join(lab, "pkg/setup.mjs");
  assert.equal((await readFile(path.join(lab, "pkg/VERSION"), "utf8")).trim(), "1.21.0");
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
  };
}

async function assertInstalledBase(repo, base) {
  const installation = await readInstallationManifest(repo);
  const icm = await readIcmManifest(repo);
  assert.equal(installation.status, "valid");
  assert.equal(installation.data.schema, "aihaus.installation.v1");
  assert.equal(installation.data.flow_version, "1.21.0");
  assert.equal(icm.status, "valid");
  assert.equal(icm.data.schema, "aihaus.icm.v1");
  assert.equal(icm.data.flow_version, "1.21.0");
  for (const file of [autonomy, parallelism]) {
    if (base === release121) await assert.rejects(readFile(path.join(repo, file)), { code: "ENOENT" });
    else await readFile(path.join(repo, file));
  }
  return { installation, icm };
}

// V-05: only flow_version changes; both schemas stay exact.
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

// V-06: the Factory v0.2 read paths stay where they were and refresh status still runs.
async function assertFactoryPaths(repo, run) {
  const contracts = await listFiles(path.join(repo, ".aihaus/contracts"));
  assert.ok(contracts.includes("autonomy.md") && contracts.includes("parallelism.md"), contracts.join(","));
  for (const file of [".aihaus/MAP.md", ".aihaus/REFRESH.md", ".aihaus/rooms/feature/CONTEXT.md", ".aihaus/tools/refresh.mjs",
    ...roles, ...contracts.map((name) => ".aihaus/contracts/" + name)]) {
    assert.ok((await readFile(path.join(repo, file))).length > 0, file);
  }
  const status = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/refresh.mjs"), "--repo", repo, "--status", "--json"]));
  assert.equal(typeof status, "object");
}

// V-16: the managed history lists 1.22.0, 1.23.0 and 1.24.0 exactly and knows every base digest.
test("V-16 managed history records 1.22.0, 1.23.0, 1.24.0, 1.25.0 and every base digest", () => {
  for (const commit of ["06eda798c9d154d40ebd0021eb7d62ec9388cab1", "50849563129fea99de6d3ae7e358a7d5a17c69f0",
    "b87d4bd77cbee598d98711180c82c46596751f34"]) {
    assert.ok(history.commits.includes(commit), commit);
  }
  assert.equal(shipped122.length, 37);
  assert.deepEqual(history.versions["1.22.0"], shipped122);
  assert.equal(shipped123.length, 38);
  assert.deepEqual(history.versions["1.23.0"], shipped123);
  assert.equal(shipped.length, 39);
  assert.deepEqual(history.versions["1.24.0"], shipped);
  assert.deepEqual(history.versions[target], shipped);
  assert.deepEqual(sorted(shipped), shipped);
  for (const base of bases) {
    requireCommit(base.sha);
    for (const file of shipped) {
      const shown = git(["show", base.sha + ":pkg/" + file], "buffer");
      if (base.added.includes(file)) {
        assert.notEqual(shown.status, 0, file + " is new after " + base.name);
        continue;
      }
      assert.equal(shown.status, 0, file + " at " + base.sha);
      assert.ok(history.files[file]?.includes(sha256(lf(shown.stdout))), "managed history lacks " + base.sha + " digest of " + file);
    }
  }
});

for (const base of bases) {
  for (const mode of ["native", "external"]) {
    test("V-01..V-09, V-14, V-15 upgrade from " + base.name + " to " + target + " and roll back (" + mode + ")", () =>
      fixture(async ({ lab, repo, run, setup }) => {
        const preserved = preservedFor(mode);
        for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
        const old = await installBase(base, lab, run, setup, mode);
        const { manifests, verify, noManagedBackups, noBakFiles, installedVersion } = helpers(repo, run);
        assert.equal(await installedVersion(), "1.21.0");
        const baseManifests = await assertInstalledBase(repo, base);
        const released = Object.fromEntries(await Promise.all(shipped.filter((file) => !base.added.includes(file))
          .map(async (file) => [file, await readFile(path.join(repo, file))])));
        for (const file of base.changed) {
          assert.notDeepEqual(lf(released[file]), lf(await readFile(path.join(root, "pkg", file))), file + " changes");
        }
        const releasedManifests = await manifests();

        // V-02/V-03/V-04: exact refresh set and no false local edits.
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
        await assertShipped(repo);
        assert.equal(await installedVersion(), target);
        await assertUpgradedManifests(repo, baseManifests);
        await assertFactoryPaths(repo, run);
        const checked = verify().checked;
        assert.ok(checked.includes(autonomy));
        assert.ok(checked.includes(parallelism));

        // V-08: a second apply changes nothing.
        const before = await treeDigest(path.join(repo, ".aihaus"));
        const second = setup(current, "--check");
        assert.equal(second.changesRequired, false);
        assert.deepEqual(managedWarnings(second), []);
        const again = setup(current);
        assert.deepEqual(again.created, []);
        assert.deepEqual(again.refreshed, []);
        assert.deepEqual(managedWarnings(again), []);
        assert.equal(await treeDigest(path.join(repo, ".aihaus")), before);

        // V-14: move the current files that differ from the base aside, then rerun the base installer.
        const aside = path.join(lab, "rollback-aside");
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
        for (const file of base.added) await assert.rejects(readFile(path.join(repo, file)), { code: "ENOENT" });
        for (const [file, bytes] of Object.entries(released)) assert.deepEqual(await readFile(path.join(repo, file)), bytes, file);
        assert.equal(await installedVersion(), "1.21.0");
        assert.deepEqual(await manifests(), releasedManifests);
        verify();
        assert.equal(setup(old, "--check").changesRequired, false);

        // V-15: upgrading again after the rollback stays clean.
        assert.deepEqual(managedWarnings(setup(current)), []);
        await noManagedBackups();
        await noBakFiles();
        assert.equal(setup(current, "--check").changesRequired, false);
        assert.equal(await installedVersion(), target);
        await assertShipped(repo);

        // V-09: project data survives every step.
        const cards = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/task.mjs"), "list", "--json"]));
        assert.ok(cards.tasks.some(({ id }) => id === "T-old"));
        assert.equal(cards.legacyReadOnly ?? false, mode === "external");
        for (const [file, bytes] of Object.entries(preserved)) {
          assert.equal(await readFile(path.join(repo, file), "utf8"), bytes, file);
        }
      }));
  }

  // V-10: a real local edit to a file 1.21.0 shipped is still backed up.
  test("V-10 upgrade from " + base.name + " preserves a real local edit", () =>
    fixture(async ({ lab, repo, run, setup }) => {
      await installBase(base, lab, run, setup, "native");
      const edited = Buffer.concat([await readFile(path.join(repo, harness)), Buffer.from("Local project note.\n")]);
      await writeFile(path.join(repo, harness), edited);
      const expected = ["Local edit at " + harness];
      const preview = setup(current, "--check");
      assert.deepEqual(managedWarnings(preview).map((warning) => warning.split(" preserved in ")[0]), expected);
      const upgrade = setup(current);
      assert.deepEqual(managedWarnings(upgrade).map((warning) => warning.split(" preserved in ")[0]), expected);
      const backups = await listFiles(path.join(repo, ".aihaus/backups/managed"));
      assert.equal(backups.length, 1);
      assert.ok(backups[0].endsWith("/contracts/harness.md"));
      assert.deepEqual(await readFile(path.join(repo, ".aihaus/backups/managed", backups[0])), edited);
      assert.deepEqual(await readFile(path.join(repo, harness)), await readFile(path.join(root, "pkg", harness)));
    }));
}

// V-11 and V-19: a local file at a new contract path is refused before any write.
for (const [base, file] of [[release121, autonomy], [release121, parallelism], [intermediate, autonomy], [intermediate, parallelism]]) {
  test("V-" + (base === release121 ? "11" : "19") + " upgrade from " + base.name + " refuses a local " + path.basename(file), () =>
    fixture(async ({ lab, repo, run, setup, refuse }) => {
      await installBase(base, lab, run, setup, "native");
      const { manifests, installedVersion } = helpers(repo, run);
      const local = base === release121
        ? Buffer.from("# Local contract\n\nProject-owned bytes.\n")
        : Buffer.concat([await readFile(path.join(repo, file)), Buffer.from("Local project note.\n")]);
      await put(repo, file, local);
      const releasedManifests = await manifests();
      const before = await treeDigest(repo);
      for (const args of [["--check"], [], ["--force"]]) {
        const error = refuse(current, ...args);
        assert.match(error, /upgrade collision/);
        assert.ok(error.includes(file) || error.includes(file.split("/").join(path.sep)), error);
        assert.deepEqual(await readFile(path.join(repo, file)), local);
        assert.equal(await installedVersion(), "1.21.0");
        assert.deepEqual(await manifests(), releasedManifests);
        assert.equal(await treeDigest(repo), before);
      }
      // Moving the edited file aside lets the upgrade proceed without false local edits.
      await rename(path.join(repo, file), path.join(lab, "aside-" + path.basename(file)));
      assert.deepEqual(managedWarnings(setup(current)), []);
      assert.equal(await installedVersion(), target);
      assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)));
      assert.deepEqual(await readFile(path.join(lab, "aside-" + path.basename(file))), local);
    }));
}

// V-18: the 1.21.0 installer refuses an unprepared rollback, as UPGRADE.md documents.
test("V-18 rollback to 1.21.0 without moving the changed files is refused before any write", () =>
  fixture(async ({ lab, repo, run, setup, refuse }) => {
    const old = await installBase(release121, lab, run, setup, "native");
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
    // Each of the twelve changed files alone is enough to stop it.
    const aside = path.join(lab, "rollback-aside");
    for (const file of changed) {
      await mkdir(path.dirname(path.join(aside, file)), { recursive: true });
      await rename(path.join(repo, file), path.join(aside, file));
    }
    for (const file of changed) {
      await rename(path.join(aside, file), path.join(repo, file));
      const error = refuse(old, "--check");
      assert.match(error, /upgrade collision/);
      assert.ok(error.includes(file) || error.includes(file.split("/").join(path.sep)), error);
      await rename(path.join(repo, file), path.join(aside, file));
    }
    // The four new contracts left in place do not stop it and stay untouched.
    const rollback = setup(old);
    assert.deepEqual(rollback.warnings.filter((warning) => /Local edit|collision/i.test(warning)), []);
    assert.equal(await installedVersion(), "1.21.0");
    for (const file of [autonomy, branches, parallelism, testing]) {
      assert.deepEqual(await readFile(path.join(repo, file)), await readFile(path.join(root, "pkg", file)), file);
    }
  }));

// V-12/V-13: a local release tarball builds deterministically and upgrades 1.21.0 offline.
test("V-12/V-13 local " + target + " release tarball upgrades the 1.21.0 release offline", () =>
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

    await installBase(release121, lab, run, setup, "native");
    const baseManifests = await assertInstalledBase(repo, release121);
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
    assert.deepEqual(sorted(preview.wouldRefresh), release121.refreshed);
    assert.deepEqual(managedWarnings(preview), []);
    const upgrade = init();
    assert.equal(upgrade.ok, true);
    assert.equal(upgrade.source.distribution, "github-release");
    assert.equal(upgrade.source.version, target);
    assert.equal(upgrade.source.ref, releaseTag);
    assert.equal(upgrade.source.commit, head);
    assert.deepEqual(upgrade.created, []);
    assert.deepEqual(sorted(upgrade.refreshed), release121.refreshed);
    assert.deepEqual(managedWarnings(upgrade), []);
    assert.deepEqual(await listFiles(path.join(repo, ".aihaus/backups/managed")), []);
    assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), target);
    await assertUpgradedManifests(repo, baseManifests);
    await assertShipped(repo);
    assert.equal(init("--check").changesRequired, false);
  }));

// V-17: the lab leaves the source checkout untouched and the release pins unchanged.
test("V-17 upgrade v1220 lab leaves the source checkout clean", () => {
  assert.equal(sourceStatus(), statusBefore);
  const pinned = git(["diff", "--quiet", "HEAD", "--", "pkg/VERSION", "pkg/package.json", "pkg/adapters/managed-history.json"]);
  assert.equal(pinned.status, 0);
});
