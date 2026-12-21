import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const currentSetup = path.join(root, "pkg/setup.mjs");
const statuses = ["backlog", "todo", "doing", "review", "done"];
const board = ".aihaus/memory/kanban";
const manifestPath = ".aihaus/manifest.json";
const configPath = ".aihaus/config.json";

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 30_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function install(setup, repo, ...flags) {
  return JSON.parse(run(process.execPath, [setup, "--target", repo, "--json", ...flags], repo));
}

function installedTool(repo, tool, ...args) {
  return JSON.parse(run(process.execPath, [path.join(repo, ".aihaus/tools", tool + ".mjs"), ...args, "--json"], repo));
}

async function put(repo, relative, content) {
  const file = path.join(repo, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function assertPreserved(repo, files) {
  for (const [relative, value] of Object.entries(files)) {
    assert.equal(await readFile(path.join(repo, relative), "utf8"), value, relative);
  }
}

function assertQueue(repo, mode) {
  const list = installedTool(repo, "task", "list");
  assert.ok(list.tasks.some(({ id }) => id === "T-old"));
  assert.equal(list.legacyReadOnly ?? false, mode === "external");
  assert.equal(installedTool(repo, "refresh", "--status").taskTracker.mode, mode);
  assert.deepEqual(installedTool(repo, "history", "validate"), { ok: true, count: 1, errors: [] });
}

// Run separately with historical tags available: node --test tests/lab/upgrade-v1200.test.mjs
for (const [release, authority] of [
  ["v1.3.0", "native"], ["v1.4.0", "native"], ["v1.10.0", "native"],
  ["v1.17.0", "native"], ["v1.18.0", "legacy"], ["v1.19.0", "native"], ["v1.19.0", "linear"],
]) {
  test(`real ${release} ${authority} upgrade preserves consumer state`, async () => {
    const lab = await mkdtemp(path.join(os.tmpdir(), "aihaus-historical-upgrade-"));
    const repo = path.join(lab, "consumer");
    const archive = path.join(lab, "source.tar");
    const previous = path.join(lab, "pkg/setup.mjs");
    const mode = authority === "native" ? "native" : "external";
    const version = (await readFile(path.join(root, "pkg/VERSION"), "utf8")).trim();

    try {
      await mkdir(repo);
      run("git", ["init", "-b", "main"], repo);
      run("git", ["archive", "--format=tar", "--output", archive, release, "pkg"], root);
      run("tar", ["-xf", archive, "-C", lab], lab);
      const files = {
        ".aihaus/memory/project/project.md": "# Keep this project memory\r\n",
        ".aihaus/memory/project/decisions.md": authority === "legacy"
          ? "# Decisions\n\nTask authority: external\n" : "# Keep this decision\n",
        [board + "/done/T-old.md"]: "# Goal\n\nHistorical task\n",
        ".aihaus/history/deliveries.jsonl": JSON.stringify({
          schema: "aihaus.delivery-history.v1", recorded_at: "2026-12-14T00:00:00Z",
          task_id: "T-old", summary: "Prior delivery", sha: "1234567", evidence: "Checks passed",
          rollback: "Revert 1234567", tracker_mode: mode, provider: authority === "linear" ? "linear" : null,
        }) + "\n",
      };
      if (authority === "linear") files[configPath] = '{"task_tracker":{"mode":"external","provider":"linear"}}\n';
      for (const [relative, value] of Object.entries(files)) await put(repo, relative, value);
      install(previous, repo);
      for (const status of statuses) {
        await rm(path.join(repo, board, status, ".gitkeep"), { force: true });
      }
      const versionPath = path.join(repo, ".aihaus", "VERSION");
      assert.equal((await readFile(versionPath, "utf8")).trim(), release.slice(1));
      assert.equal(install(currentSetup, repo, "--check").changesRequired, true);
      assert.equal((await readFile(versionPath, "utf8")).trim(), release.slice(1));
      await assert.rejects(readFile(path.join(repo, manifestPath)), { code: "ENOENT" });
      assert.equal(install(currentSetup, repo).taskTracker.mode, mode);
      assert.equal((await readFile(versionPath, "utf8")).trim(), version);
      const manifest = JSON.parse(await readFile(path.join(repo, manifestPath), "utf8"));
      assert.equal(manifest.tracker_mode, mode);
      for (const status of statuses) {
        const marker = path.join(repo, board, status, ".gitkeep");
        if (mode === "native") assert.deepEqual(await readFile(marker), await readFile(path.join(root, "pkg", board, status, ".gitkeep")));
        else await assert.rejects(readFile(marker), { code: "ENOENT" });
      }
      assert.equal(install(currentSetup, repo).changesRequired, false);
      await assertPreserved(repo, files);
      assertQueue(repo, mode);

      if (release === "v1.19.0") {
        install(previous, repo, "--check");
        install(previous, repo);
        assert.equal((await readFile(versionPath, "utf8")).trim(), "1.19.0");
        const activeManifest = path.join(repo, manifestPath);
        assert.equal(JSON.parse(await readFile(activeManifest, "utf8")).flow_version, version);
        await rename(activeManifest, path.join(lab, "retired-manifest.json"));
        await assert.rejects(readFile(activeManifest), { code: "ENOENT" });
        await assertPreserved(repo, files);
        assertQueue(repo, mode);
      }
    } finally {
      await rm(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
}
