#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tests = [
  "tests/contracts/package-layout.test.mjs",
  "tests/contracts/run-contract-tests.test.mjs",
  "tests/contracts/setup.test.mjs",
  "tests/contracts/icm.test.mjs",
  "tests/contracts/autonomy.test.mjs",
  "tests/contracts/parallelism.test.mjs",
  "tests/contracts/branches.test.mjs",
  "tests/contracts/testing.test.mjs",
  "tests/contracts/flow-optimizations.test.mjs",
  "tests/contracts/evidence-reuse.test.mjs",
  "tests/contracts/scope-check.test.mjs",
  "tests/contracts/task-tool.test.mjs",
  "tests/contracts/architecture-v8.test.mjs",
  "tests/contracts/evidence-validate.test.mjs",
  "tests/contracts/assignments.test.mjs",
  "tests/contracts/online-action-gate.test.mjs",
  "tests/contracts/path-safety.test.mjs",
  "tests/lab/agent-install.test.mjs",
  "tests/lab/project-bootstrap.test.mjs",
  "tests/lab/lab-controller.test.mjs",
  "tests/lab/release-package.test.mjs",
].map((file) => path.join(root, file));

// --docker reruns this suite on Linux (node:22) from a copy without generated lab state.
// Import the linked checkout’s commit history so the copied tree has its real HEAD.
const dockerScript = [
  "mkdir /w && tar -C /src --exclude=./.aihaus-lab -cf - . | tar -C /w --no-same-owner -xf - && cd /w",
  "if [ -f .git ]; then rm .git && git init -q && git config core.filemode false && " +
    "cat > /tmp/checkout.bundle && git fetch --no-auto-maintenance -q /tmp/checkout.bundle HEAD && git reset -q --mixed FETCH_HEAD; fi",
  "node --version && uname -srm && git rev-parse HEAD 'HEAD^{tree}'",
  "node tools/run-contract-tests.mjs",
].join(" && ");
export function getCommand(argv) {
  if (!argv.includes("--docker")) return [process.execPath, ["--test", ...tests]];
  return ["docker", ["run", "--rm", "-i", "-v", `${root}:/src:ro`, "node:22", "sh", "-c", dockerScript]];
}

export function runTests(argv, spawn = spawnSync) {
  const [command, args] = getCommand(argv);
  const options = { cwd: root, stdio: "inherit" };
  if (command === "docker" && lstatSync(path.join(root, ".git")).isFile()) {
    options.input = execFileSync("git", ["bundle", "create", "-", "HEAD"], {
      cwd: root, maxBuffer: 32 * 1024 * 1024,
    });
    options.stdio = ["pipe", "inherit", "inherit"];
  }
  const result = spawn(command, args, options);

  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.env.AIHAUS_RUNNER_NO_RUN === undefined) {
  process.exitCode = runTests(process.argv.slice(2));
}
