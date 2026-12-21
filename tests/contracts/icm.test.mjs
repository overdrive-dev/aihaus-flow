import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, rm, rmdir, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyIcm } from "../../pkg/.aihaus/tools/icm-verify.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const sources = path.join(root, "pkg/.aihaus");

test("ICM verifies installed and source layouts and rejects boundary violations", async (t) => {
  const repo = await mkdtemp(path.join(os.tmpdir(), "aihaus-icm-contract-"));
  const set = (relative, content) => writeFile(path.join(repo, relative), content);
  try {
    assert.equal((await verifyIcm(root, { packageLayout: true })).ok, true);
    await cp(sources, path.join(repo, ".aihaus"), { recursive: true });
    await set("AGENTS.md", "# Root\n[Map](.aihaus/MAP.md)\n");
    await set("CLAUDE.md", "@AGENTS.md\n");
    const good = await verifyIcm(repo);
    assert.equal(good.ok, true, good.errors.join("\n"));

    for (const [file, contents, expected] of [
      ["AGENTS.md", "\n".repeat(51), /AGENTS\.md: exceeds 50/],
      [".aihaus/MAP.md", "\n".repeat(51), /MAP\.md: exceeds 50/],
      [".aihaus/rooms/feature/CONTEXT.md", "\n".repeat(81), /CONTEXT\.md: exceeds 80/],
      [".aihaus/contracts/harness.md", "\n".repeat(201), /harness\.md: exceeds 200/],
      ["CLAUDE.md", "# Copied L0\n[Map](.aihaus/MAP.md)\n", /only @AGENTS.md/],
      [".aihaus/roles/implementer.md", "# Missing tables\n", /unique ordered/],
      [".aihaus/roles/implementer.md", (text) => text.replace("| Execution |", "| Missing anchor |"), /missing or ambiguous heading/],
      [".aihaus/roles/implementer.md", (text) => text.replace("| Execution |", "| public-stage |"), /missing or ambiguous heading/],
      [".aihaus/contracts/harness.md", "\n## Execution\n\n## Execution\n", /ambiguous heading Execution/],
      [".aihaus/contracts/harness.md", (text) => text + "\n[Back](../roles/implementer.md)\n", /DAG cycle/],
      [".aihaus/contracts/harness.md", (text) => text + "\n[Back](../../AGENTS.md)\n", /DAG return L3 -> L0/],
      [".aihaus/MAP.md", (text) => text + "\n[Skip](contracts/harness.md)\n", /DAG jump L1 -> L3/],
      ["AGENTS.md", "[Escape](../outside.md)\n", /target escapes root/],
      ["AGENTS.md", "[Escape](%2e%2e/outside.md)\n", /target escapes root/],
      [".aihaus/roles/implementer.md", (text) => text + "\n[Project](../memory/project/project.md)\n", /project-owned area/],
    ]) {
      await t.test(file + " rejects " + expected, async () => {
        const original = await readFile(path.join(repo, file), "utf8");
        try {
          await set(file, typeof contents === "function" ? contents(original) : contents);
          const result = await verifyIcm(repo);
          assert.equal(result.ok, false);
          assert.match(result.errors.join("\n"), expected);
        } finally {
          await set(file, original);
        }
      });
    }
    await mkdir(path.join(repo, ".aihaus/history"));
    await set(".aihaus/history/delivery.md", "# Historical only\n");
    const role = ".aihaus/roles/implementer.md";
    const original = await readFile(path.join(repo, role), "utf8");
    await set(role, original + "\n[Audit log](../history/delivery.md)\n");
    assert.equal((await verifyIcm(repo)).ok, true);
    await set(role, original.replace(".aihaus/contracts/harness.md", ".aihaus/history/delivery.md"));
    assert.match((await verifyIcm(repo)).errors.join("\n"), /historical output/);

    const feature = path.join(repo, ".aihaus/rooms/feature");
    await rm(path.join(feature, "CONTEXT.md"));
    // A directory junction exercises Windows as well as POSIX symlink protection.
    await rmdir(feature);
    await symlink(path.dirname(repo), feature, process.platform === "win32" ? "junction" : "dir");
    assert.match((await verifyIcm(repo)).errors.join("\n"), /symbolic link/);
  } finally {
    assert.equal(path.dirname(repo), os.tmpdir());
    await rm(repo, { recursive: true, force: true });
  }
});
