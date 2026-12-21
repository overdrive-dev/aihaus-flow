import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
    await set("README.md", "# Consumer project\n");
    await set("AGENTS.md", "# Root\n[Map](.aihaus/MAP.md)\n[Project](README.md)\n");
    await set("CLAUDE.md", "@AGENTS.md\n");
    const local = "# Local role with project-specific instructions\n";
    await set(".aihaus/roles/local.md", local);
    const good = await verifyIcm(repo);
    assert.equal(good.ok, true, good.errors.join("\n"));
    assert.match(good.warnings.join("\n"), /roles\/local\.md: local role preserved/);
    assert.equal(await readFile(path.join(repo, ".aihaus/roles/local.md"), "utf8"), local);

    const content = (file) => readFile(path.join(repo, file), "utf8");
    const map = ".aihaus/MAP.md";
    const contract = ".aihaus/contracts/harness.md";
    assert.equal(await content("CLAUDE.md"), "@AGENTS.md\n");
    assert.match(await content("AGENTS.md"), /\]\(\.aihaus\/MAP\.md\)/);
    for (const [room, role] of [["bugfix", "implementer"], ["feature", "implementer"], ["research", "researcher"]]) {
      const context = "rooms/" + room + "/CONTEXT.md";
      assert.ok((await content(map)).includes("](" + context + ")"));
      assert.ok((await content(".aihaus/" + context)).includes("](../../roles/" + role + ".md)"));
      const roleText = await content(".aihaus/roles/" + role + ".md");
      const section = /\| \x60\.aihaus\/contracts\/harness\.md\x60 \| ([^|]+) \|/.exec(roleText)?.[1].trim();
      assert.ok(section && (await content(contract)).includes("## " + section));
    }

    await rm(path.join(repo, "CLAUDE.md"));
    assert.match((await verifyIcm(repo)).errors.join("\n"), /CLAUDE\.md: missing file/);
    await set("CLAUDE.md", "@AGENTS.md\n");
    const normative = "Keep the current reviewed acceptance evidence with its exact commit and tree each time an approved delivery moves to a later stage so reviewers can confirm provenance.";
    const mapText = await content(map);
    const harnessText = await content(contract);
    await set(map, mapText + "\n" + normative + "\n");
    await set(contract, harnessText + "\n" + normative.replace("evidence with", "evidence\nwith") + "\n");
    const duplicatedRoute = await verifyIcm(repo);
    assert.equal(duplicatedRoute.ok, false);
    assert.match(duplicatedRoute.errors.join("\n"), /duplicate normative paragraph: \.aihaus\/MAP\.md and \.aihaus\/contracts\/harness\.md/);
    await set(map, mapText);
    const other = ".aihaus/contracts/peer.md";
    await set(other, "# Peer contract\n\n" + normative + "\n");
    const duplicatedContract = await verifyIcm(repo);
    assert.equal(duplicatedContract.ok, false);
    assert.match(duplicatedContract.errors.join("\n"), /duplicate normative paragraph: \.aihaus\/contracts\/harness\.md and \.aihaus\/contracts\/peer\.md/);
    assert.ok(!duplicatedContract.errors.join("\n").includes(repo));
    await rm(path.join(repo, other));
    await set(contract, harnessText);

    for (const [file, contents, expected] of [
      ["AGENTS.md", "\n".repeat(51), /AGENTS\.md: exceeds 50/],
      ["AGENTS.md", (text) => text + "x".repeat(3201), /exceeds 800 estimated tokens/],
      ["AGENTS.md", "# Entry without a map\n", /Cold Walk missing route to \.aihaus\/MAP\.md/],
      ["AGENTS.md", (text) => text + "\n[Missing](docs/missing.md)\n", /missing project target docs\/missing\.md/],
      [".aihaus/MAP.md", "\n".repeat(51), /MAP\.md: exceeds 50/],
      [".aihaus/rooms/feature/CONTEXT.md", "\n".repeat(81), /CONTEXT\.md: exceeds 80/],
      [".aihaus/rooms/feature/CONTEXT.md", (text) => text + "x".repeat(1801), /exceeds 450 estimated tokens/],
      [".aihaus/rooms/research/CONTEXT.md", "# Room without role links\n", /Cold Walk missing route to a managed L2 role/],
      [".aihaus/MAP.md", (text) => text.replace(/^.*rooms\/bugfix\/CONTEXT\.md.*\n/m, ""), /Cold Walk missing route to \.aihaus\/rooms\/bugfix/],
      [".aihaus/contracts/harness.md", "\n".repeat(201), /harness\.md: exceeds 200/],
      ["CLAUDE.md", "# Copied L0\n[Map](.aihaus/MAP.md)\n", /only @AGENTS.md/],
      [".aihaus/roles/implementer.md", "# Missing tables\n", /unique ordered/],
      [".aihaus/roles/implementer.md", (text) => text.replace("| Execution |", "| Missing anchor |"), /missing or ambiguous heading/],
      [".aihaus/roles/implementer.md", (text) => text.replace("| Execution |", "| public-stage |"), /missing or ambiguous heading/],
      [".aihaus/contracts/harness.md", "\n## Execution\n\n## Execution\n", /ambiguous heading Execution/],
      [".aihaus/contracts/harness.md", (text) => text + "\n[Back](../roles/implementer.md)\n", /DAG cycle/],
      [".aihaus/contracts/harness.md", (text) => text + "\n[Back](../../AGENTS.md)\n", /DAG return L3 -> L0/],
      [".aihaus/MAP.md", (text) => text + "\n[Skip](contracts/harness.md)\n", /DAG jump L1 -> L3/],
      ["AGENTS.md", (text) => text + "\nOpen \x60.aihaus/contracts/harness.md\x60 first.\n", /DAG jump L0 -> L3/],
      [".aihaus/rooms/bugfix/CONTEXT.md", (text) => text + "\nSkip to \x60../../contracts/harness.md\x60.\n", /DAG jump L1 -> L3/],
      [".aihaus/contracts/harness.md", (text) => text + "\nGo back to \x60.aihaus/roles/implementer.md\x60.\n", /DAG return L3 -> L2/],
      [".aihaus/contracts/harness.md", (text) => text + "\nOpen \x60.aihaus/contracts/ops-safety.md\x60.\n", /DAG return L3 -> L3/],
      [".aihaus/contracts/harness.md", (text) => text + "\nGo back to \x60../../AGENTS.md\x60.\n", /DAG return L3 -> L0/],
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
    const room = ".aihaus/rooms/feature/CONTEXT.md";
    const roomText = await content(room);
    for (const [reference, expected] of [
      ["\x60contracts/evidence.md\x60", /DAG jump L1 -> L3/],
      ["\x60../../contracts/evidence.md\x60", /DAG jump L1 -> L3/],
      ["[Evidence](contracts/evidence.md)", /DAG jump L1 -> L3/],
      ["\x60contracts/missing.md\x60", /unknown ICM target \.aihaus\/contracts\/missing\.md/],
      ["\x60MAP.md\x60", /DAG return L1 -> L1/],
    ]) {
      await set(room, roomText + "\n" + reference + "\n");
      const result = spawnSync(process.execPath,
        [path.join(repo, ".aihaus/tools/icm-verify.mjs"), "--repo", repo, "--json"], { encoding: "utf8" });
      assert.ifError(result.error);
      assert.equal(result.status, 2, result.stderr || result.stdout);
      assert.match(JSON.parse(result.stdout).errors.join("\n"), expected);
    }
    await set(room, roomText.replace("../../roles/implementer.md", "roles/implementer.md"));
    assert.equal((await verifyIcm(repo)).ok, true);
    await set(room, roomText);

    const agents = await content("AGENTS.md");
    await mkdir(path.join(repo, "docs"));
    await set("AGENTS.md", agents + "\n[Directory](docs/)\n[Directory](docs)\n");
    assert.equal((await verifyIcm(repo)).ok, true);
    const symlinkType = process.platform === "win32" ? "junction" : "dir";
    await symlink(path.join(repo, "docs"), path.join(repo, "linked-inside"), symlinkType);
    await symlink(path.dirname(repo), path.join(repo, "linked-outside"), symlinkType);
    for (const [target, expected] of [
      ["missing-dir/", /missing project target missing-dir/],
      ["linked-inside/", /refusing symbolic link: linked-inside/],
      ["linked-outside", /refusing symbolic link: linked-outside/],
      ["docs/../docs", /target escapes root/],
      [".aihaus/", /unknown ICM target \.aihaus/],
      [".aihaus/memory/project/", /project-owned area/],
    ]) {
      await set("AGENTS.md", agents + "\n[Directory](" + target + ")\n");
      assert.match((await verifyIcm(repo)).errors.join("\n"), expected);
    }
    await rmdir(path.join(repo, "docs"));
    await set("AGENTS.md", agents + "\n~~~md\n[Example](.aihaus/contracts/harness.md)\n\x60.aihaus/contracts/harness.md\x60\n~~~\n");
    assert.equal((await verifyIcm(repo)).ok, true);
    await symlink(path.dirname(repo), path.join(repo, "docs"), process.platform === "win32" ? "junction" : "dir");
    await set("AGENTS.md", agents + "\n[Outside](docs/readme.md)\n");
    assert.match((await verifyIcm(repo)).errors.join("\n"), /refusing symbolic link: docs/);
    await set("AGENTS.md", agents);

    await mkdir(path.join(repo, ".aihaus/history"));
    await set(".aihaus/history/delivery.md", "# Historical only\n");
    const role = ".aihaus/roles/implementer.md";
    const original = await readFile(path.join(repo, role), "utf8");
    for (const target of ["../contracts/harness.md", "contracts/harness.md"]) {
      await set(role, original.replace(".aihaus/contracts/harness.md", target));
      const result = await verifyIcm(repo);
      assert.equal(result.ok, true, result.errors.join("\n"));
    }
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
