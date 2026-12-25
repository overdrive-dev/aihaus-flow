import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readIcmManifest, readInstallationManifest } from "../../pkg/.aihaus/tools/install-manifest.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const base = "d9efdb1eea1f577d6c7530dae925060c6ced9fa0";
const current = path.join(root, "pkg/setup.mjs");
const manifest = ".aihaus/manifest.json";
const icmManifest = ".aihaus/icm-manifest.json";
const version = ".aihaus/VERSION";

async function put(repo, file, bytes) {
  const target = path.join(repo, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  return target;
}

async function fixture(runTest) {
  const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-icm-lab-"));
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
    await runTest({ lab, repo, profile, run, setup });
  } finally {
    assert.equal(path.dirname(lab), os.tmpdir());
    await rm(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

for (const mode of ["native", "external"]) {
  test("real 1.20.0 upgrade, recuo and second upgrade (" + mode + ")", () => fixture(async ({ lab, repo, profile, run, setup }) => {
    const archive = path.join(lab, "base.tar");
    run("git", ["archive", "--format=tar", "--output", archive, base, "pkg"], root);
    run("tar", ["-xf", archive, "-C", lab]);
    const old = path.join(lab, "pkg/setup.mjs");
    const { readInstallationManifest: readV120Manifest } = await import(pathToFileURL(
      path.join(lab, "pkg/.aihaus/tools/install-manifest.mjs")).href);
    const before = "# Claude first\r\n\r\n";
    const after = "\r\n\r\n# Claude last\r\n";
    const claude = before + "<!-- AIHAUS:START -->\r\n@AGENTS.md\r\n<!-- AIHAUS:END -->" + after;
    const preserved = {
      ".aihaus/extensions/local.md": "Preserve extension.\n",
      ".aihaus/memory/project/project.md": "Preserve project bytes.\r\n",
      ".aihaus/memory/kanban/doing/T-old.md": "# Goal\n\nPreserve card.\n",
      ".agents/skills/aih-refresh/SKILL.md": "# Third-party collision\n",
      ".agents/skills/custom/SKILL.md": "# Local skill\n",
    };
    if (mode === "external") preserved[".aihaus/config.json"] = '{"task_tracker":{"mode":"external","provider":"linear"}}\n';
    for (const [file, bytes] of Object.entries(preserved)) await put(repo, file, bytes);
    const userSkill = await put(profile, ".agents/skills/aih-refresh/SKILL.md", "# User skill\n");
    await put(repo, "AGENTS.md", "# Existing project instructions\r\n");
    assert.equal(setup(old).taskTracker.mode, mode);
    await put(repo, "CLAUDE.md", claude);
    const savedAgents = await readFile(path.join(repo, "AGENTS.md"));
    const legacyManifest = await readInstallationManifest(repo);
    assert.equal(legacyManifest.status, "valid");
    assert.equal(legacyManifest.data.icm, undefined);
    assert.deepEqual(await readV120Manifest(repo), legacyManifest);
    assert.deepEqual(await readIcmManifest(repo), { status: "missing" });

    const map = await readFile(path.join(repo, ".aihaus/MAP.md"));
    const collision = await put(repo, ".aihaus/tools/icm-verify.mjs", "Local tool.\n");
    for (const args of [[], ["--force"], ["--check"]]) {
      assert.match(run(process.execPath, [current, "--target", repo, ...args], repo, 2), /upgrade collision/);
      assert.deepEqual(await readFile(path.join(repo, ".aihaus/MAP.md")), map);
      assert.deepEqual(await readFile(path.join(repo, manifest)), legacyManifest.bytes);
      assert.equal(await readFile(collision, "utf8"), "Local tool.\n");
      assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.20.0");
      await assert.rejects(readFile(path.join(repo, ".aihaus/guides/icm.md")), { code: "ENOENT" });
    }
    await rm(collision);
    const retired = ".aihaus/tools/init.mjs";
    await put(repo, retired, run("git", ["show", "v1.3.0:pkg/" + retired], root));
    assert.ok(setup(current).removed.includes(retired));
    const packageVersion = (await readFile(path.join(root, "pkg/VERSION"), "utf8")).trim();
    assert.equal(packageVersion, "1.24.0");
    const activeV121 = await readV120Manifest(repo);
    assert.equal(activeV121.status, "valid");
    assert.deepEqual(activeV121.data, { ...legacyManifest.data, flow_version: packageVersion });
    assert.deepEqual(await readInstallationManifest(repo), activeV121);
    const activeIcm = await readIcmManifest(repo);
    assert.equal(activeIcm.status, "valid");
    assert.deepEqual(activeIcm.data, {
      schema: "aihaus.icm.v1", flow_version: packageVersion, version: 1,
      guides: ["icm", "greenfield", "brownfield", "integrity"].map((name) => ".aihaus/guides/" + name + ".md"),
      project_owned: [".aihaus/extensions", ".aihaus/memory/project"],
    });
    assert.equal(await readFile(path.join(repo, "CLAUDE.md"), "utf8"), "@AGENTS.md\n");
    assert.equal(await readFile(path.join(repo, ".claude/aihaus-flow-legacy/before.md"), "utf8"), before);
    assert.equal(await readFile(path.join(repo, ".claude/aihaus-flow-legacy/after.md"), "utf8"), after);
    assert.equal(await readFile(path.join(repo, ".aihaus/backups/icm/CLAUDE.md"), "utf8"), claude);
    const agents = await readFile(path.join(repo, "AGENTS.md"), "utf8");
    assert.match(agents.replace(/\r\n/g, "\n"), /^@\.claude\/aihaus-flow-legacy\/before\.md\n# Existing project instructions[\s\S]+@\.claude\/aihaus-flow-legacy\/after\.md\n$/);
    assert.equal(setup(current, "--check").changesRequired, false);
    assert.equal(JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/icm-verify.mjs"), "--repo", repo])).ok, true);

    // 1.20.0 treats any path it does not ship as a collision; verify and roll back the post-1.21.0 addition first.
    assert.match(run(process.execPath, [old, "--target", repo, "--check"], repo, 2), /\.aihaus[\\/]contracts[\\/]autonomy\.md/);
    await rename(path.join(repo, ".aihaus/contracts/autonomy.md"), path.join(lab, "autonomy.md"));
    assert.match(run(process.execPath, [old, "--target", repo, "--check"], repo, 2), /\.aihaus[\\/]contracts[\\/]branches\.md/);
    await rename(path.join(repo, ".aihaus/contracts/branches.md"), path.join(lab, "branches.md"));
    assert.match(run(process.execPath, [old, "--target", repo, "--check"], repo, 2), /\.aihaus[\\/]contracts[\\/]parallelism\.md/);
    await rename(path.join(repo, ".aihaus/contracts/parallelism.md"), path.join(lab, "parallelism.md"));
    assert.match(run(process.execPath, [old, "--target", repo, "--check"], repo, 2), /\.aihaus[\\/]contracts[\\/]testing\.md/);
    await rename(path.join(repo, ".aihaus/contracts/testing.md"), path.join(lab, "testing.md"));
    assert.match(run(process.execPath, [old, "--target", repo, "--check"], repo, 2), /\.aihaus[\\/]tools/);
    for (const relative of [icmManifest, ".aihaus/tools/install-manifest.mjs", ".aihaus/tools/icm-verify.mjs", ".aihaus/tools/evidence-reuse.mjs"]) {
      await rename(path.join(repo, relative), path.join(lab, path.basename(relative)));
    }
    await put(repo, "AGENTS.md", savedAgents);
    await put(repo, "CLAUDE.md", claude);
    assert.equal(setup(old, "--check").taskTracker.mode, mode);
    assert.equal(setup(old).taskTracker.mode, mode);
    assert.equal((await readFile(path.join(repo, version), "utf8")).trim(), "1.20.0");
    assert.deepEqual(await readFile(path.join(repo, manifest)), legacyManifest.bytes);
    assert.deepEqual(await readIcmManifest(repo), { status: "missing" });
    assert.equal(setup(current).taskTracker.mode, mode);
    const cards = JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools/task.mjs"), "list", "--json"]));
    assert.ok(cards.tasks.some(({ id }) => id === "T-old"));
    assert.equal(cards.legacyReadOnly ?? false, mode === "external");
    for (const [file, bytes] of Object.entries(preserved)) {
      assert.equal(await readFile(path.join(repo, file), "utf8"), bytes, file);
    }
    assert.equal(await readFile(userSkill, "utf8"), "# User skill\n");
  }));
}

test("greenfield rejects linked root adapters before writes", () => fixture(async ({ lab, repo, run, setup }) => {
  const outside = await put(lab, "outside.md", "# Outside\n");
  const adapter = path.join(repo, "CLAUDE.md");
  await link(outside, adapter);
  assert.match(run(process.execPath, [current, "--target", repo], repo, 2), /hard-linked/);
  await assert.rejects(readFile(path.join(repo, version)), { code: "ENOENT" });
  await rm(adapter);
  if (process.platform !== "win32") {
    await symlink(outside, adapter);
    assert.match(run(process.execPath, [current, "--target", repo], repo, 2), /symbolic link/);
    await rm(adapter);
  }
  assert.equal(await readFile(outside, "utf8"), "# Outside\n");
  assert.equal(setup(current, "--check").adapters["CLAUDE.md"], "would-create");
  await assert.rejects(readFile(adapter), { code: "ENOENT" });
  assert.equal(setup(current).adapters["CLAUDE.md"], "created");
  await put(repo, "CLAUDE.local.md", "# Host-local instructions\n");
  assert.equal(setup(current).adapters["CLAUDE.md"], "unchanged");
  assert.equal(await readFile(adapter, "utf8"), "@AGENTS.md\n");
}));

async function snapshot(repo) {
  const entries = await readdir(repo, { recursive: true, withFileTypes: true });
  const paths = entries.map((entry) => [path.relative(repo, path.join(entry.parentPath, entry.name)), entry]);
  paths.sort(([left], [right]) => left.localeCompare(right));
  return Promise.all(paths.map(async ([relative, entry]) =>
    [relative, entry.isFile() ? await readFile(path.join(repo, relative)) : null]));
}

test("a greenfield Claude adapter is tracked and works in a clean clone", () => fixture(async ({ lab, repo, run, setup }) => {
  assert.equal(setup(current, "--check").adapters["CLAUDE.md"], "would-create");
  assert.equal(setup(current).adapters["CLAUDE.md"], "created");
  run("git", ["add", "-A"]);
  assert.equal(run("git", ["ls-files", "--error-unmatch", "--", "CLAUDE.md"]).trim(), "CLAUDE.md");
  run("git", ["-c", "user.name=aihaus", "-c", "user.email=aihaus@local.invalid",
    "-c", "commit.gpgsign=false", "commit", "-qm", "Install AIHAUS Flow"]);
  const clone = path.join(lab, "clone");
  run("git", ["clone", "--local", repo, clone]);
  const result = JSON.parse(run(process.execPath,
    [path.join(clone, ".aihaus/tools/icm-verify.mjs"), "--repo", clone, "--json"], clone));
  assert.equal(result.ok, true, result.errors.join("\n"));
}));

for (const exclusion of [".gitignore", ".git/info/exclude"]) {
  test("setup refuses an ignored required Claude adapter via " + exclusion, () => fixture(async ({ repo, run }) => {
    await put(repo, exclusion, "/CLAUDE.md\n");
    await put(repo, "AGENTS.md", "# Project rules\r\nPreserve existing bytes.\r\n");
    const adapter = path.join(repo, "CLAUDE.md");
    for (const present of [false, true]) {
      if (present) await put(repo, "CLAUDE.md", "@AGENTS.md\n");
      const before = await snapshot(repo);
      for (const args of [["--check"], [], ["--force"]]) {
        const error = run(process.execPath, [current, "--target", repo, "--json", ...args], repo, 2);
        assert.match(error, /CLAUDE\.md is ignored by Git.*required adapter can be tracked/);
        assert.deepEqual(await snapshot(repo), before);
        if (!present) await assert.rejects(readFile(adapter), { code: "ENOENT" });
      }
    }
  }));

  test("Claude migration refuses local rules excluded by " + exclusion, () => fixture(async ({ repo, run, setup }) => {
    setup(current);
    const claude = Buffer.from("# Local Claude rules\r\nKeep these private.\r\n");
    const adapter = await put(repo, "CLAUDE.md", claude);
    const ignore = await put(repo, exclusion, "/CLAUDE.md\n");
    const unchanged = ["AGENTS.md", ".aihaus/MAP.md", manifest, icmManifest, version];
    const before = await Promise.all(unchanged.map((file) => readFile(path.join(repo, file))));
    for (const args of [[], ["--check"], ["--force"]]) {
      const status = run("git", ["status", "--porcelain", "--untracked-files=all"]);
      const error = run(process.execPath, [current, "--target", repo, "--json", ...args], repo, 2);
      assert.match(error, /CLAUDE\.md is ignored by Git and contains project instructions/);
      assert.deepEqual(await readFile(adapter), claude);
      assert.equal(await readFile(ignore, "utf8"), "/CLAUDE.md\n");
      assert.deepEqual(await Promise.all(unchanged.map((file) => readFile(path.join(repo, file)))), before);
      assert.equal(run("git", ["status", "--porcelain", "--untracked-files=all"]), status);
      for (const file of [".claude/aihaus-flow-legacy/before.md", ".claude/aihaus-flow-legacy/after.md",
        ".aihaus/backups/icm/CLAUDE.md"]) {
        await assert.rejects(readFile(path.join(repo, file)), { code: "ENOENT" });
      }
    }

    // A tracked adapter remains visible even if its name matches an ignore rule.
    run("git", ["add", "-f", "--", "CLAUDE.md"]);
    assert.equal(setup(current).adapters["CLAUDE.md"], "updated");
    assert.equal(await readFile(adapter, "utf8"), "@AGENTS.md\n");
    assert.deepEqual(await readFile(path.join(repo, ".aihaus/backups/icm/CLAUDE.md")), claude);
  }));
}
