#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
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
// A linked worktree's .git file points at a host path, so the copy gets a snapshot repository.
// Bind mounts can synthesize executable bits. Restore the tracked modes from the host index.
const dockerScript = [
  "mkdir /w && tar -C /src --exclude=./.aihaus-lab -cf - . | tar -C /w --no-same-owner -xf - && cd /w",
  "if [ -f .git ]; then rm .git && git init -q && git config core.filemode false && git add -A && " +
    "printf '%s' \"$AIHAUS_EXECUTABLE_PATHS\" | base64 -d | xargs -0r git update-index --chmod=+x -- && " +
    "git -c user.name=aihaus -c user.email=aihaus@local.invalid commit -qm snapshot; fi",
  "node --version && uname -srm && git rev-parse 'HEAD^{tree}'",
  "node tools/run-contract-tests.mjs",
].join(" && ");
export function getCommand(argv) {
  if (!argv.includes("--docker")) return [process.execPath, ["--test", ...tests]];
  const index = execFileSync("git", ["ls-files", "--stage", "-z"], { cwd: root, encoding: "utf8" });
  const executablePaths = index.split("\0").filter((entry) => entry.startsWith("100755 ") && entry.includes(" 0\t"))
    .map((entry) => entry.slice(entry.indexOf("\t") + 1) + "\0").join("");
  const executableEnv = "AIHAUS_EXECUTABLE_PATHS=" + Buffer.from(executablePaths).toString("base64");
  return ["docker", ["run", "--rm", "--env", executableEnv, "-v", `${root}:/src:ro`, "node:22", "sh", "-c", dockerScript]];
}

export function runTests(argv, spawn = spawnSync) {
  const [command, args] = getCommand(argv);
  const result = spawn(command, args, { cwd: root, stdio: "inherit" });

  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.env.AIHAUS_RUNNER_NO_RUN === undefined) {
  process.exitCode = runTests(process.argv.slice(2));
}
