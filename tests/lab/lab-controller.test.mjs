import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const controller = path.join(root, "tools", "aihaus-lab.mjs");

function run(args, labRoot) {
  return spawnSync(process.execPath, [controller, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, AIHAUS_LAB_ROOT: labRoot },
  });
}

test("initializes, verifies, and safely resets a nested consumer repo", async () => {
  const labRoot = await mkdtemp(path.join(os.tmpdir(), "aihaus-lab-test-"));
  const consumer = path.join(labRoot, "consumer");
  try {
    const initialized = run(["init", "--json"], labRoot);
    assert.equal(initialized.status, 0, initialized.stderr);
    assert.equal(JSON.parse(initialized.stdout).initialized, true);

    const verified = run(["verify", "--json"], labRoot);
    assert.equal(verified.status, 0, verified.stderr);
    const verifyReport = JSON.parse(verified.stdout);
    assert.equal(verifyReport.exit_code, 0);
    assert.match(verifyReport.command, /eval\/token-window\.test\.mjs/);

    await writeFile(path.join(consumer, ".env"), "SECRET_TOKEN=never-read\n", "utf8");
    await writeFile(path.join(consumer, "asc-key.p8"), "PRIVATE KEY\n", "utf8");
    const refresh = spawnSync(
      process.execPath,
      [path.join(consumer, ".aihaus", "tools", "refresh.mjs"), "--repo", consumer, "--dry-run", "--json"],
      { cwd: consumer, encoding: "utf8" },
    );
    assert.equal(refresh.status, 0, refresh.stderr);
    const discovery = JSON.parse(refresh.stdout);
    const sourcePaths = discovery.sources.map((entry) => entry.path);
    assert.ok(sourcePaths.includes("package.json"));
    assert.ok(sourcePaths.includes("docs/decisions.md"));
    assert.ok(sourcePaths.includes("src/counter.mjs"));
    assert.ok(sourcePaths.includes("src/token-window.mjs"), "code naming token must remain discoverable");
    assert.ok(sourcePaths.includes("eval/token-window.test.mjs"), "tests naming token must remain discoverable");
    assert.ok(!discovery.skipped.some((entry) => entry.path === ".env.example"), ".env.example is safe template metadata");
    assert.ok(discovery.skipped.some((entry) => entry.path === ".env" && entry.reason === "sensitive-path"));
    assert.ok(discovery.skipped.some((entry) => entry.path === "asc-key.p8" && entry.reason === "sensitive-path"));

    const source = path.join(consumer, "src", "counter.mjs");
    await writeFile(source, "export const increment = () => 99;\n");
    const reset = run(["reset", "--json"], labRoot);
    assert.equal(reset.status, 0, reset.stderr);
    assert.match(await readFile(source, "utf8"), /return value \+ 1/);
    assert.equal(JSON.parse(reset.stdout).clean, true);
  } finally {
    await rm(labRoot, { recursive: true, force: true });
  }
});

test("reset refuses a lab consumer that is not its own git repository", async () => {
  const outer = await mkdtemp(path.join(os.tmpdir(), "aihaus-lab-outer-"));
  const tracked = path.join(outer, "tracked.txt");
  const git = (...args) => {
    const result = spawnSync("git", ["-c", "user.name=aihaus lab", "-c", "user.email=aihaus-lab@local.invalid", ...args], {
      cwd: outer,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    git("init", "-b", "main");
    await writeFile(tracked, "committed\n");
    git("add", "tracked.txt");
    git("commit", "-m", "outer seed");
    await writeFile(tracked, "uncommitted edit\n");
    await mkdir(path.join(outer, "consumer"));

    const reset = run(["reset", "--json"], outer);
    assert.equal(reset.status, 2);
    assert.match(JSON.parse(reset.stderr).error, /not a nested git repository/);
    assert.equal(await readFile(tracked, "utf8"), "uncommitted edit\n");
  } finally {
    await rm(outer, { recursive: true, force: true });
  }
});
