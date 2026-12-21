import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, link, mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, symlink, truncate, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { assertPathWithin } from "../../pkg/.aihaus/tools/path-safety.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const packageRoot = path.join(root, "pkg");
const setupFile = path.join(packageRoot, "setup.mjs");
const configFile = ".aihaus/config.json";
const historyFile = ".aihaus/history/deliveries.jsonl";
const decisions = ".aihaus/memory/project/decisions.md";
const procedures = ".aihaus/memory/project/procedures.md";
const board = ".aihaus/memory/kanban";
const exec = promisify(execFile);
const native = { mode: "native", provider: null, source: "default" };

function run(command, args, cwd, status = 0, input) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", input });
  if (result.error) throw result.error;
  assert.equal(result.status, status, result.stderr || result.stdout);
  return result;
}

function fixtureTree(repo, entries) {
  return run("git", ["mktree", "-z"], repo, 0, entries.join("\0") + "\0").stdout.trim();
}

function fixtureCommit(repo, entries) {
  const tree = fixtureTree(repo, entries);
  return run("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "-c", "commit.gpgsign=false", "commit-tree", tree, "-m", "Reviewed fixtures"], repo).stdout.trim();
}

async function withRepo(callback) {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), "aihaus-v8-"));
  try {
    const repo = path.join(sandbox, "repo");
    await mkdir(repo);
    run("git", ["init", "-q", "-b", "main"], repo);
    await callback(repo, sandbox);
  } finally {
    await assertPathWithin({ root: os.tmpdir(), candidate: sandbox });
    await rm(sandbox, { recursive: true, force: true, maxRetries: 6, retryDelay: 50 });
  }
}

async function put(repo, relative, text) {
  const file = path.join(repo, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  return file;
}

function setup(repo, args = [], status = 0) {
  return run(process.execPath, [setupFile, "--target", repo, "--json", ...args], repo, status);
}

function tool(repo, name, args, status = 0) {
  return run(process.execPath, [path.join(repo, ".aihaus", "tools", name + ".mjs"), ...args], repo, status);
}

function refresh(repo, args = ["--status"], status = 0) {
  return tool(repo, "refresh", ["--repo", repo, ...args, "--json"], status);
}

function json(result) {
  return JSON.parse(result.stdout);
}

async function missing(repo, relative) {
  await assert.rejects(lstat(path.join(repo, relative)), { code: "ENOENT" });
}

test("A1 installs native by default without creating a config or history", () => withRepo(async (repo) => {
  assert.deepEqual(json(setup(repo, ["--check"])).taskTracker, native);
  await missing(repo, ".aihaus");
  assert.deepEqual(json(setup(repo)).taskTracker, native);
  assert.deepEqual(json(refresh(repo)).status.taskTracker, native);
  assert.deepEqual(json(tool(repo, "task", ["list", "--json"])), { ok: true, tasks: [] });
  await missing(repo, configFile);
  await missing(repo, historyFile);
  assert.equal(json(tool(repo, "task", ["create", "--title", "Native task", "--room", "feature"])).status, "backlog");
}));

test("A1 external providers and aliases share the same resolution without creating a file board", () => withRepo(async (repo) => {
  for (const [key, provider] of [
    ["task_tracker", "linear"],
    ["gestor_tarefas", "jira"],
    ["task_tracker", "github_issues"],
    ["gestor_tarefas", "Custom.service_v2-1"],
  ]) {
    const setting = { mode: "external", provider };
    const source = provider === "github_issues" ? { task_tracker: setting, gestor_tarefas: setting } : { [key]: setting };
    const config = JSON.stringify(source);
    const filename = await put(repo, configFile, config);
    const expected = { ...setting, source: configFile };
    const install = json(setup(repo));
    assert.deepEqual(install.taskTracker, expected);
    assert.equal(install.verification.ok, true);
    assert.ok(!install.verification.required.some((file) => file.startsWith(board)));
    assert.deepEqual(json(refresh(repo)).status.taskTracker, expected);
    assert.deepEqual(json(refresh(repo, [])).taskTracker, expected);
    const packet = JSON.parse(await readFile(path.join(repo, ".aihaus/state/bootstrap/discovery.json"), "utf8"));
    assert.deepEqual(packet.taskTracker, expected);
    const list = json(tool(repo, "task", ["list", "--json"]));
    assert.deepEqual(list.tracker, expected);
    assert.equal(list.legacyReadOnly, true);
    assert.deepEqual(list.tasks, []);
    assert.match(list.notice, /only active queue.*read-only history/);
    for (const args of [
      ["create", "--title", "Blocked", "--room", "feature"],
      ["log", "--title", "Blocked", "--text", "A change"],
      ["move", "T-1", "done"],
      ["question", "T-1", "--text", "Allowed?"],
      ["answer", "T-1", "--question", "Q-1", "--text", "Yes", "--draft-rule", "Choice"],
    ]) {
      const failure = tool(repo, "task", args, 2);
      assert.match(JSON.parse(failure.stderr).error, /file kanban is inactive \(external mode; provider:/);
      assert.ok(JSON.parse(failure.stderr).error.includes(provider));
    }
    assert.equal(await readFile(filename, "utf8"), config);
    await missing(repo, board);
  }
}));

test("A1 legacy authority falls back to decisions then procedures, and explicit native can override it", () => withRepo(async (repo) => {
  const declaration = "# Decisions\n\n## Tracker\n\nStatus: accepted\nTask authority: external (Linear)\n";
  await put(repo, procedures, declaration);
  const legacy = { mode: "external", provider: null, source: procedures };
  assert.deepEqual(json(setup(repo)).taskTracker, legacy);
  assert.deepEqual(json(refresh(repo)).taskTracker, legacy);
  await missing(repo, board);
  const failure = tool(repo, "task", ["create", "--title", "Blocked", "--room", "feature"], 2);
  assert.match(failure.stderr, /file kanban is inactive \(Task authority: external\).*procedures\.md/);
  const readOnly = json(tool(repo, "task", ["list"]));
  assert.deepEqual(readOnly.tasks, []);
  assert.deepEqual(readOnly.tracker, legacy);

  await put(repo, decisions, declaration);
  assert.deepEqual(json(refresh(repo)).taskTracker, { ...legacy, source: decisions });
  await put(repo, configFile, '{"task_tracker":{"mode":"native"},"gestor_tarefas":{"mode":"native","provider":null}}');
  assert.deepEqual(json(setup(repo)).taskTracker, { ...native, source: configFile });
  assert.deepEqual(json(refresh(repo, ["--dry-run"])).taskTracker, { ...native, source: configFile });
  assert.deepEqual(json(tool(repo, "task", ["list"])), { ok: true, tasks: [] });

  const created = json(tool(repo, "task", ["create", "--title", "Historical", "--room", "feature"]));
  const file = path.join(repo, created.file);
  const original = await readFile(file);
  const readme = await put(repo, board + "/README.md", "Project-owned kanban notes\r\n");
  await put(repo, configFile, '{"gestor_tarefas":{"mode":"external","provider":"jira"}}');
  const external = json(setup(repo, ["--force"]));
  assert.deepEqual(external.taskTracker, { mode: "external", provider: "jira", source: configFile });
  const listed = json(tool(repo, "task", ["list"]));
  assert.equal(listed.legacyReadOnly, true);
  assert.deepEqual(listed.tasks.map((task) => task.id), [created.id]);
  assert.deepEqual(await readFile(file), original);
  assert.equal(await readFile(readme, "utf8"), "Project-owned kanban notes\r\n");
}));

test("A1 Windows-1252 project decisions keep the active tracker in setup, refresh and task", () => withRepo(async (repo) => {
  const content = Buffer.from("# Decisões\r\n\r\n## Coordenação\r\nStatus: accepted\r\nTask authority: external\r\n", "latin1");
  await put(repo, decisions, content);
  const expected = { mode: "external", provider: null, source: decisions };
  assert.deepEqual(json(setup(repo)).taskTracker, expected);
  assert.deepEqual(json(refresh(repo)).taskTracker, expected);
  assert.deepEqual(json(tool(repo, "task", ["list"])).tracker, expected);
  assert.deepEqual(await readFile(path.join(repo, decisions)), content);
}));

test("A1 invalid config fails setup preflight, task and refresh without a fallback or write", () => withRepo(async (repo) => {
  const agents = await put(repo, "AGENTS.md", "Project instructions\n");
  const cases = [
    ["{", /invalid UTF-8 JSON/],
    ["null", /JSON object at the root/],
    ["[]", /JSON object at the root/],
    ['{"task_tracker":{"mode":"native"},"gestor_tarefas":{"mode":"external","provider":"jira"}}', /conflicting/],
    ['{"task_tracker":{"mode":"external","provider":"jira"},"gestor_tarefas":{"mode":"external","provider":"linear"}}', /conflicting/],
    ['{"gestor_tarefas":{"mode":"hosted"}}', /mode must be native or external/],
    ['{"task_tracker":null}', /mode must be native or external/],
    ['{"task_tracker":{"mode":"external"}}', /valid provider identifier/],
    ['{"task_tracker":{"mode":"external","provider":"../jira"}}', /valid provider identifier/],
    [JSON.stringify({ task_tracker: { mode: "external", provider: "jira\n" } }), /valid provider identifier/],
    ['{"task_tracker":{"mode":"native","provider":"jira"}}', /null or omitted/],
  ];
  for (const [config, diagnostic] of cases) {
    const file = await put(repo, configFile, config);
    for (const args of [[], ["--check"]]) {
      assert.match(JSON.parse(setup(repo, args, 2).stderr).error, diagnostic);
    }
    await missing(repo, ".aihaus/tools");
    await missing(repo, ".aihaus/state");
    await missing(repo, ".gitignore");
    assert.equal(await readFile(agents, "utf8"), "Project instructions\n");
    assert.equal(await readFile(file, "utf8"), config);
  }
  await put(repo, configFile, "{}");
  setup(repo);
  await put(repo, configFile, "{broken");
  assert.match(JSON.parse(refresh(repo, [], 2).stderr).error, /config\.json.*invalid/);
  assert.match(JSON.parse(tool(repo, "task", ["list"], 2).stderr).error, /config\.json.*invalid/);
  await missing(repo, ".aihaus/state/bootstrap");
}));

test("A1 duplicate config keys fail before setup, task listing, or refresh", () => withRepo(async (repo) => {
  setup(repo);
  const duplicateCases = [
    ['{"task_tracker":{"mode":"external","provider":"linear"},"task_tracker":{"mode":"native"}}', /duplicate JSON key task_tracker/],
    ['{"gestor_tarefas":{"mode":"external","provider":"jira"},"gestor_tarefas":{"mode":"native"}}', /duplicate JSON key gestor_tarefas/],
    ['{"task_tracker":{"mode":"external","mode":"native"}}', /duplicate JSON key mode/],
    [String.raw`{"task_tracker":{"mode":"native","mo\u0064e":"native"}}`, /duplicate JSON key mode/],
    ['{"nested":[{"value":1,"value":2}],"task_tracker":{"mode":"native"}}', /duplicate JSON key at character/],
  ];
  for (const [config, diagnostic] of duplicateCases) {
    await put(repo, configFile, config);
    for (const result of [setup(repo, [], 2), tool(repo, "task", ["list"], 2), refresh(repo, ["--status"], 2)]) {
      assert.match(JSON.parse(result.stderr).error, diagnostic);
    }
    assert.equal(await readFile(path.join(repo, configFile), "utf8"), config);
  }
  await put(repo, configFile, JSON.stringify({
    task_tracker: { mode: "native" },
    metadata: [{ value: '{ "mode": "other" }' }, { value: "mode" }],
  }));
  assert.deepEqual(json(setup(repo)).taskTracker, { ...native, source: configFile });
}));

test("A1 config enforces its byte limit and config and legacy decisions reject hard links", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const config = await put(repo, configFile, Buffer.alloc(256 * 1024 + 1, 0x20));
  assert.match(setup(repo, ["--check"], 2).stderr, /file exceeds 262144 bytes:.*config\.json/);
  assert.match(tool(repo, "task", ["list"], 2).stderr, /file exceeds 262144 bytes/);
  await rm(config);
  const decisionPath = path.join(repo, decisions);
  await rm(decisionPath);
  const file = await put(sandbox, "decision.md", "# Decisions\nNo tracker declaration.\n");
  await link(file, decisionPath);
  assert.match(setup(repo, [], 2).stderr, /hard-linked file:.*decisions\.md/);
  await rm(decisionPath);
  const procedurePath = path.join(repo, procedures);
  await rm(procedurePath);
  await link(file, procedurePath);
  assert.match(tool(repo, "task", ["list"], 2).stderr, /hard-linked file:.*procedures\.md/);
}));

test("A1 large legacy decisions keep tracker authority with bounded refresh reads", () => withRepo(async (repo) => {
  const bytes = 1024 * 1024 + 1;
  const prefix = "# Decisions\r\n\r\n" + "x".repeat(bytes - 600) + "\r\n"
    + "<!--\r\nTask authority: external\r\n-->\r\n"
    + "```markdown\r\nTask authority: external\r\n```\r\n"
    + "~~~~\r\nTask authority: external\r\n~~~\r\n"
    + "## Inactive\r\nStatus: proposed\r\n### Child\r\nTask authority: external\r\n"
    + "## Other\r\n### Status\r\n\r\n- Draft\r\n### Child\r\nTask authority: external\r\n"
    + "## Decisions\r\n### Superseded\r\nTask authority: external\r\nStatus: superseded\r\n"
    + "### Rejected\r\nStatus: rejected\r\nTask authority: external\r\n";
  for (const external of [false, true]) {
    const tail = "\r\n### Accepted\r\n" + (external ? "- **Task authority**: external\r\n" : "Status: accepted\r\n");
    const padding = " ".repeat(bytes - Buffer.byteLength(prefix + tail));
    const exact = prefix + padding + tail;
    assert.equal(Buffer.byteLength(exact), bytes);
    await put(repo, decisions, exact);
    const expected = external ? { mode: "external", provider: null, source: decisions } : native;
    assert.deepEqual(json(setup(repo)).taskTracker, expected);
    const result = json(refresh(repo));
    assert.deepEqual(result.taskTracker, expected);
    const target = result.memory.targets.find((target) => target.path === decisions);
    assert.equal(target.status, "existing");
    assert.equal(target.sha256, null);
    assert.equal(target.hasContent, false);
    assert.equal(target.hasProvenance, false);
    assert.ok(result.preserved.includes(decisions));
    assert.ok(result.warnings.some((warning) => warning.includes("1048576 bytes") && warning.endsWith(decisions)));
    const listed = json(tool(repo, "task", ["list"]));
    if (external) {
      assert.deepEqual(listed.tracker, expected);
      assert.equal(listed.legacyReadOnly, true);
    } else {
      assert.deepEqual(listed, { ok: true, tasks: [] });
    }
  }
}));

test("A1 setup refuses hard-linked entries inside a managed directory", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const roleFile = path.join(repo, ".aihaus/roles/implementer.md");
  const external = await put(sandbox, "role.md", "# External role\n");
  await rm(roleFile);
  await link(external, roleFile);
  for (const args of [[], ["--check"], ["--force"]]) {
    assert.match(setup(repo, args, 2).stderr, /hard-linked managed file:.*implementer\.md/);
    assert.equal(await readFile(roleFile, "utf8"), "# External role\n");
  }
  assert.deepEqual(await readFile(external), await readFile(roleFile));
}));

test("A1 setup preserves a linked AGENTS.override.md without reading it", () => withRepo(async (repo, sandbox) => {
  const content = "# Project override fixture\n";
  const original = await put(sandbox, "instructions.md", content);
  const override = path.join(repo, "AGENTS.override.md");
  await link(original, override);
  for (const args of [["--check"], []]) {
    const report = setup(repo, args);
    assert.ok(json(report).warnings.includes("AGENTS.override.md is hard-linked and was not read"));
    assert.ok(!json(report).instructionWarnings.some(({ path }) => path === "AGENTS.override.md"));
    assert.ok(!report.stdout.includes(content.trim()));
  }
  assert.equal(await readFile(original, "utf8"), content);
  assert.equal(await readFile(override, "utf8"), content);
  assert.equal((await lstat(override)).nlink, 2);
}));

test("A1 refresh excludes hard-linked source and canonical memory content", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const source = await put(sandbox, "outside.md", "# Fixture content\n");
  await link(source, path.join(repo, "README.md"));
  const memory = path.join(repo, ".aihaus/memory/project/knowledge.md");
  await rm(memory);
  await link(source, memory);
  const result = json(refresh(repo));
  assert.equal(result.sources.some(({ path: relative }) => relative === "README.md"), false);
  assert.ok(result.skipped.some(({ path: relative, reason }) => relative === "README.md" && reason === "hard-linked-file"));
  assert.ok(result.warnings.some((warning) => warning.includes("hard-linked") && warning.endsWith("/knowledge.md")));
  const target = result.memory.targets.find(({ path: relative }) => relative.endsWith("/knowledge.md"));
  assert.equal(target.status, "existing");
  assert.equal(target.sha256, null);
  assert.equal(target.hasContent, false);
  assert.equal(target.hasProvenance, false);
  assert.ok(result.preserved.includes(target.path));

  const topic = await put(repo, ".aihaus/memory/project/fixture-topic.md", "# Topic\n\n- Discuss `removed-source.mjs`.\n");
  assert.ok(json(refresh(repo)).status.staleClaims.some((claim) => claim.page.endsWith("/fixture-topic.md")));
  const sibling = path.join(sandbox, "topic.md");
  await link(topic, sibling);
  assert.ok(!json(refresh(repo)).status.staleClaims.some((claim) => claim.page.endsWith("/fixture-topic.md")));
  await unlink(topic);
  await put(repo, ".aihaus/memory/project/fixture-topic.md", (await readFile(sibling, "utf8")) + " ".repeat(1024 * 1024));
  assert.ok(!json(refresh(repo)).status.staleClaims.some((claim) => claim.page.endsWith("/fixture-topic.md")));
}));

test("A1 refresh preserves large and linked topic pages in all modes", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const memory = ".aihaus/memory/project/";
  const operations = memory + "equipes/suporte/plantao.md";
  const linkedTopic = memory + "equipes/turnos/noturno.md";
  const smallTopic = memory + "equipes/turnos/pequena.md";
  const rootTopic = memory + "operacoes.md";
  const index = await put(repo, memory + "README.md",
    "# Project memory\n\n- [Plantão](equipes/suporte/plantao.md)\n- [Turno noturno](equipes/turnos/noturno.md)\n");
  const indexBefore = await readFile(index);
  const note = "# Operações\n\n- Discuss the operating guide.\n";
  const large = await put(repo, operations, note + " ".repeat(1024 * 1024 + 1 - Buffer.byteLength(note)));
  const before = await readFile(large);
  assert.equal(before.length, 1048577);
  const sibling = await put(sandbox, "plantao.md", "# Plantão\n\n- Document the handoff.\n");
  await mkdir(path.dirname(path.join(repo, linkedTopic)), { recursive: true });
  await link(sibling, path.join(repo, linkedTopic));
  const linkedBefore = await readFile(sibling);
  await put(repo, smallTopic, "# Small topic\n\n- Discuss `removed-source.mjs`.\n");
  await put(repo, rootTopic, "# Operations\n");
  const ignored = [
    memory + "equipes/turnos/README.md",
    memory + "equipes/turnos/.hidden.md",
    memory + "equipes/.private/topic.md",
  ];
  for (const page of ignored) await put(repo, page, "# Ignored\n");
  const directoryKind = process.platform === "win32" ? "junction" : "dir";
  const alias = memory + "equipes/turnos/alias";
  await symlink(path.join(repo, memory, "equipes/suporte"), path.join(repo, alias), directoryKind);
  const cycle = memory + "equipes/turnos/cycle";
  await symlink(path.join(repo, memory), path.join(repo, cycle), directoryKind);
  const outside = memory + "equipes/turnos/outside";
  await symlink(sandbox, path.join(repo, outside), directoryKind);
  if (process.platform !== "win32") {
    const fileLink = memory + "equipes/turnos/file-link.md";
    await symlink(large, path.join(repo, fileLink), "file");
    ignored.push(fileLink);
  }

  for (const [args, mode] of [[["--status"], "status"], [["--dry-run"], "dry-run"], [[], "apply"]]) {
    const result = json(refresh(repo, args));
    assert.equal(result.mode, mode);
    assert.equal(result.memory.targets.length, 8);
    for (const relative of [operations, linkedTopic, smallTopic, rootTopic]) {
      assert.ok(result.preserved.includes(relative), mode + ": " + relative);
      assert.ok(!result.memory.targets.some(({ path }) => path === relative));
    }
    assert.ok(result.warnings.includes("topic memory page exceeds 1048576 bytes and was not read: " + operations));
    assert.ok(result.warnings.includes("topic memory page is hard-linked and was not read: " + linkedTopic));
    assert.deepEqual(await readFile(large), before);
    assert.deepEqual(await readFile(sibling), linkedBefore);
    assert.deepEqual(await readFile(path.join(repo, linkedTopic)), linkedBefore);
    assert.deepEqual(await readFile(index), indexBefore);
    assert.ok(!result.preserved.some((relative) =>
      ignored.includes(relative) || [alias, cycle, outside].some((link) => relative.startsWith(link + "/"))));
    if (mode === "status") {
      const stalePages = result.status.staleClaims.map(({ page }) => page);
      assert.ok(stalePages.includes(smallTopic));
      assert.ok(!stalePages.includes(operations) && !stalePages.includes(linkedTopic));
    }
  }
}));

test("A1 refresh never enters sensitive topic directories or reads sensitive pages", () => withRepo(async (repo) => {
  setup(repo);
  const memory = ".aihaus/memory/project/";
  const sensitiveDirectory = memory + "secrets";
  const privatePages = [sensitiveDirectory + "/secret-note.md", memory + "credentials.md"];
  const publicPage = memory + "operations.md";
  const content = "# Test fixture\n\n- Discuss `removed-source.mjs`.\n";
  const privateFiles = await Promise.all(privatePages.map((page) => put(repo, page, content)));
  await put(repo, publicPage, content);
  await put(repo, "README.md", "# Original tracked fixture\n");
  const applicationSource = "src/rule.mjs";
  await put(repo, applicationSource, "export const rule = 1;\n");
  const sensitiveRootFile = ".aws/fixture.json";
  await put(repo, sensitiveRootFile, "{}\n");
  const sensitiveCodeDirectoryFile = "token.js/note.txt";
  await put(repo, sensitiveCodeDirectoryFile, "Synthetic fixture\n");
  const sensitiveEnvDirectoryFile = ".env.d/config.txt";
  await put(repo, sensitiveEnvDirectoryFile, "Synthetic fixture\n");
  const privateEnvPages = [".env.d/README.md", ".env/README.md"];
  const privateEnvFiles = await Promise.all(privateEnvPages.map((page) => put(repo, page, "# Synthetic fixture\n")));
  const envTemplates = [".env.example", ".env.sample", ".env.template"];
  await Promise.all(envTemplates.map((file) => put(repo, file, "MODE=fixture\n")));
  run("git", ["add", "-f", "--", "README.md", applicationSource, privatePages[1],
    sensitiveRootFile, sensitiveCodeDirectoryFile, sensitiveEnvDirectoryFile], repo);
  run("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "-c", "commit.gpgsign=false", "commit", "-qm", "Tracked fixtures"], repo);
  const reviewed = run("git", ["rev-parse", "HEAD"], repo).stdout.trim();
  await put(repo, publicPage, content + "\n- Verified rule. Source: `" + applicationSource + "` (reviewed " + reviewed + ").\n");
  await put(repo, applicationSource, "export const rule = 2;\n");
  await writeFile(privateFiles[1], content + "\nChanged tracked fixture.\n");
  await put(repo, "README.md", "# Updated tracked fixture\n");
  await put(repo, "PROJECT-BRIEF.md", "# Untracked fixture\n");
  const untracked = run("git", ["ls-files", "--others", "--exclude-standard", "-z"], repo).stdout.split("\0");
  assert.ok(untracked.includes(privatePages[0]));

  const rejectAccess = [
    'import childProcess from "node:child_process";',
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import { syncBuiltinESMExports } from "node:module";',
    'function guard(method, denied) {',
    '  const original = fs.promises[method];',
    '  fs.promises[method] = (file, ...args) => {',
    '    if (typeof file === "string" && denied.has(path.resolve(file))) {',
    '      throw new Error("unexpected access to sensitive topic fixture: " + method);',
    '    }',
    '    return original(file, ...args);',
    '  };',
    '}',
    'guard("readdir", new Set(' + JSON.stringify([path.join(repo, sensitiveDirectory)]) + '));',
    'guard("readdir", new Set(' + JSON.stringify(privateEnvFiles.map((file) => path.dirname(file))) + '));',
    'const privateFiles = new Set(' + JSON.stringify(privateFiles) + ');',
    'guard("open", privateFiles);',
    'guard("readFile", privateFiles);',
    'const privateEnvFiles = new Set(' + JSON.stringify(privateEnvFiles) + ');',
    'guard("open", privateEnvFiles);',
    'guard("readFile", privateEnvFiles);',
    'const spawnSync = childProcess.spawnSync;',
    'childProcess.spawnSync = (command, args, options) => {',
    '  const result = spawnSync(command, args, options);',
    '  const recursiveTree = args[2] === "ls-tree" && args[3] === "-r";',
    '  const inventory = args[2] === "ls-files" || recursiveTree ||',
    '    (args[2] === "diff" && ["HEAD", "--no-renames"].includes(args[3]));',
    '  if (command === "git" && args[0] === "-C" && inventory && result.status === 0) {',
    '    const paths = result.stdout.split("\\0");',
    '    if (paths.some((name) => name.startsWith(".aihaus/") || (recursiveTree && name.startsWith(".aws/")))) {',
    '      throw new Error("Git inventory returned an excluded fixture path: " + args.slice(2, 4).join(" "));',
    '    }',
    '    if (recursiveTree && paths.includes(' + JSON.stringify(sensitiveCodeDirectoryFile) + ')) {',
    '      throw new Error("Git recursively listed a sensitive directory with a code extension");',
    '    }',
    '    if (recursiveTree && paths.some((name) => name.startsWith(".env.d/"))) {',
    '      throw new Error("Git recursively listed a sensitive environment directory");',
    '    }',
    '  }',
    '  return result;',
    '};',
    'syncBuiltinESMExports();',
  ].join("\n");
  const hook = "data:text/javascript," + encodeURIComponent(rejectAccess);
  const script = path.join(repo, ".aihaus/tools/refresh.mjs");
  for (const args of [["--status"], ["--dry-run"], []]) {
    const result = json(run(process.execPath, ["--import", hook, script, "--repo", repo, "--json", ...args], repo));
    assert.ok(result.preserved.includes(publicPage));
    assert.equal(result.sources.find(({ path }) => path === "README.md")?.revision, "worktree");
    assert.equal(result.sources.find(({ path }) => path === "PROJECT-BRIEF.md")?.revision, "untracked");
    for (const page of privatePages) {
      assert.ok(!result.preserved.includes(page));
      assert.ok(!result.status?.staleClaims.some((claim) => claim.page === page));
    }
    for (const file of privateEnvPages) {
      assert.deepEqual(result.skipped.find(({ path }) => path === file), { path: file, reason: "sensitive-path" });
      assert.ok(!result.sources.some(({ path }) => path === file));
    }
    for (const file of envTemplates) {
      assert.ok(result.sources.find(({ path }) => path === file)?.kinds.includes("env-template"));
    }
    if (args.includes("--status")) {
      assert.ok(result.status.staleClaims.some((claim) => claim.page === publicPage));
      assert.deepEqual(result.status.staleClaims.find((claim) =>
        claim.page === publicPage && claim.source === applicationSource), {
        page: publicPage, source: applicationSource, reviewed, reason: "source-changed-since-review",
      });
    }
  }
}));

function refreshWithTreeCheck(repo, check) {
  const inspectTree = [
    'import childProcess from "node:child_process";',
    'import assert from "node:assert/strict";',
    'import { syncBuiltinESMExports } from "node:module";',
    'const spawnSync = childProcess.spawnSync;',
    'childProcess.spawnSync = (command, args, options) => {',
    '  const result = spawnSync(command, args, options);',
    '  if (command === "git" && args[0] === "-C" && args[2] === "ls-tree" && args[3] === "-r" && result.status === 0) {',
    '    (' + check.toString() + ')(args.slice(8), result.stdout.split("\\0").filter(Boolean), assert);',
    '  }',
    '  return result;',
    '};',
    'syncBuiltinESMExports();',
  ].join("\n");
  const hook = "data:text/javascript," + encodeURIComponent(inspectTree);
  const script = path.join(repo, ".aihaus/tools/refresh.mjs");
  return json(run(process.execPath, ["--import", hook, script, "--repo", repo, "--status", "--json"], repo));
}

test("A1 refresh never turns a historical root name with a backslash into a recursive selector", () => withRepo(async (repo) => {
  setup(repo);
  const blob = run("git", ["hash-object", "-w", "--stdin"], repo, 0, "Synthetic fixture\n").stdout.trim();
  const tree = fixtureTree(repo, ["100644 blob " + blob + "\trule.mjs"]);
  const reviewed = fixtureCommit(repo, [
    "040000 tree " + tree + "\t.aihaus",
    "040000 tree " + tree + "\tsrc",
    "040000 tree " + tree + "\tsrc\\archive",
    "100644 blob " + blob + "\tsrc\\old.mjs",
  ]);
  const rawEntries = run("git", ["ls-tree", "--name-only", "-z", reviewed], repo).stdout.split("\0");
  assert.ok(rawEntries.includes("src\\old.mjs"));
  assert.ok(rawEntries.includes("src\\archive"));
  const page = ".aihaus/memory/project/operations.md";
  await put(repo, page, "# Test fixture\n\n- Source: `src/rule.mjs` (reviewed " + reviewed + ").\n");

  const result = refreshWithTreeCheck(repo, (selectors, paths, assert) => {
    assert.deepEqual(selectors, [":(literal)src"]);
    assert.ok(paths.includes("src/rule.mjs"));
    assert.ok(!paths.some((name) => name.startsWith(".aihaus/")));
  });
  assert.deepEqual(result.status.staleClaims.find((claim) => claim.page === page), {
    page, source: "src/rule.mjs", reviewed, reason: "source-missing",
  });
}));

test("A1 refresh keeps nested historical Git paths with literal backslashes distinct", () => withRepo(async (repo) => {
  setup(repo);
  const original = "Reviewed fixture\n";
  const blob = run("git", ["hash-object", "-w", "--stdin"], repo, 0, original).stdout.trim();
  const annual = fixtureTree(repo, ["100644 blob " + blob + "\ttotals.md"]);
  const reports = fixtureTree(repo, [
    "100644 blob " + blob + "\tquarter\\totals.md",
    "100644 blob " + blob + "\tannual\\totals.md",
    "040000 tree " + annual + "\tannual",
    "100644 blob " + blob + "\tsummary.md",
  ]);
  const reviewed = fixtureCommit(repo, ["040000 tree " + reports + "\treports"]);
  const newSource = "reports/quarter/totals.md";
  const changedSource = "reports/summary.md";
  const unchangedSource = "reports/annual/totals.md";
  await put(repo, newSource, "New fixture\n");
  await put(repo, changedSource, "Changed fixture\n");
  await put(repo, unchangedSource, original);
  run("git", ["add", "--", newSource, changedSource, unchangedSource], repo);
  const indexOnlyPath = "reports/quarter\\totals.md";
  if (process.platform === "win32") {
    const staged = run("git", ["-c", "core.protectNTFS=false", "update-index", "-z", "--index-info"],
      repo, 0, "100644 " + blob + "\t" + indexOnlyPath + "\0");
    const paths = run("git", ["ls-files", "--cached", "-z"], repo).stdout.split("\0");
    assert.ok(paths.includes(indexOnlyPath), staged.stderr);
  }

  const page = ".aihaus/memory/project/operations.md";
  await put(repo, page, "# Test fixture\n\n" + [newSource, changedSource, unchangedSource].map((source) =>
    "- Source: `" + source + "` (reviewed " + reviewed + ").\n").join("\n"));

  const result = json(refresh(repo));
  assert.deepEqual(result.status.staleClaims.filter((claim) => claim.page === page), [
    { page, source: newSource, reviewed, reason: "source-not-at-review" },
    { page, source: changedSource, reviewed, reason: "source-changed-since-review" },
  ]);
  if (process.platform === "win32") {
    assert.deepEqual(result.skipped.find(({ path }) => path === indexOnlyPath), {
      path: indexOnlyPath, reason: "missing-worktree",
    });
    assert.ok(result.sources.some(({ path }) => path === newSource));
  }
}));

test("A1 refresh tracks sources cited with literal POSIX backslashes", { skip: process.platform === "win32" }, () => withRepo(async (repo) => {
  setup(repo);
  const literalSource = "reports/quarter\\totals.md";
  const nestedSource = "reports/quarter/totals.md";
  const literalPage = ".aihaus/memory/project/knowledge.md";
  const nestedPage = ".aihaus/memory/project/operations.md";
  const commitArgs = ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "-c", "commit.gpgsign=false", "commit", "-qm"];
  const cite = (source, reviewed) => "# Test fixture\n\n- Source: `./" + source + ":1-2` (reviewed " + reviewed + ").\n";
  const claimsFor = (result) => result.status.staleClaims.filter(({ page }) => page === literalPage || page === nestedPage);

  const literalFile = await put(repo, literalSource, "Original literal report\n");
  run("git", ["add", "--", ":(literal)" + literalSource], repo);
  run("git", [...commitArgs, "Review literal report"], repo);
  const literalReview = run("git", ["rev-parse", "HEAD"], repo).stdout.trim();
  await put(repo, literalPage, cite(literalSource, literalReview));
  const stable = json(refresh(repo));

  await put(repo, nestedSource, "Original nested report\n");
  run("git", ["add", "--", nestedSource], repo);
  run("git", [...commitArgs, "Review both reports"], repo);
  const reviewed = run("git", ["rev-parse", "HEAD"], repo).stdout.trim();
  await put(repo, literalPage, cite(literalSource, reviewed));
  await put(repo, nestedPage, cite(nestedSource, reviewed));
  await writeFile(literalFile, "Changed literal report\n");
  const changed = json(refresh(repo));
  await unlink(literalFile);
  const missing = json(refresh(repo));

  assert.deepEqual({
    stable: claimsFor(stable),
    stableProvenance: stable.memory.targets.find(({ path }) => path === literalPage)?.hasProvenance,
    changed: claimsFor(changed),
    missing: claimsFor(missing),
  }, {
    stable: [],
    stableProvenance: true,
    changed: [{ page: literalPage, source: literalSource, reviewed, reason: "source-changed-since-review" }],
    missing: [{ page: literalPage, source: literalSource, reviewed, reason: "source-missing" }],
  });
}));

test("A1 refresh reports redirected sources as missing without probing the external target", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const outside = await put(sandbox, "outside/report.md", "External fixture\n");
  const alias = path.join(repo, "redirected");
  const direct = path.join(repo, "direct.md");
  await put(repo, ".gitignore", "/redirected\n/direct.md\n");
  await symlink(path.dirname(outside), alias, process.platform === "win32" ? "junction" : "dir");
  const sources = ["redirected/report.md"];
  if (process.platform !== "win32") {
    await symlink(outside, direct, "file");
    sources.push("direct.md");
  }
  const page = ".aihaus/memory/project/operations.md";
  const digest = createHash("sha256").update("Original report\n").digest("hex");
  await put(repo, page, "# Test fixture\n\n" + sources.map((source) =>
    "- Source: `" + source + "` (sha256:" + digest + ").\n").join("\n"));

  const preventTargetProbe = [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import { syncBuiltinESMExports } from "node:module";',
    'const blocked = new Set(' + JSON.stringify([outside, path.dirname(outside), path.join(alias, "report.md")]) + ');',
    'const direct = ' + JSON.stringify(direct) + ';',
    'for (const method of ["access", "lstat", "stat", "realpath", "readdir", "readFile", "open"]) {',
    '  const original = fs.promises[method];',
    '  fs.promises[method] = async (file, ...args) => {',
    '    if (typeof file === "string") {',
    '      const candidate = path.resolve(file);',
    '      if (blocked.has(candidate) || (candidate === direct && method !== "lstat")) {',
    '        process.stderr.write("unexpected external source probe: " + method + "\\n");',
    '        if (method === "access") return;',
    '        throw new Error("external source fixture must not be inspected");',
    '      }',
    '    }',
    '    return original(file, ...args);',
    '  };',
    '}',
    'syncBuiltinESMExports();',
  ].join("\n");
  const hook = "data:text/javascript," + encodeURIComponent(preventTargetProbe);
  const script = path.join(repo, ".aihaus/tools/refresh.mjs");
  const output = run(process.execPath, ["--import", hook, script, "--repo", repo, "--status", "--json"], repo);
  assert.deepEqual(json(output).status.staleClaims.filter((claim) => claim.page === page),
    sources.map((source) => ({ page, source, reason: "source-missing" })));
  assert.doesNotMatch(output.stderr, /unexpected external source probe/);
}));

test("A1 refresh matches exact POSIX citations before stripping punctuation", { skip: process.platform === "win32" }, (t) => withRepo(async (repo) => {
  setup(repo);
  const original = "Reviewed fixture\n";
  const blob = run("git", ["hash-object", "-w", "--stdin"], repo, 0, original).stdout.trim();
  const plain = "notes.md";
  const dotted = "notes.md.";
  const colon = "notes.md:10";
  const reviewed = fixtureCommit(repo, [plain, dotted, colon].map((source) => "100644 blob " + blob + "\t" + source));
  await put(repo, plain, original);
  await put(repo, dotted, "Changed dotted fixture\n");
  run("git", ["add", "--", plain, dotted], repo);

  const page = ".aihaus/memory/project/operations.md";
  await put(repo, page, "# Test fixture\n\n" + [dotted, colon, "notes.md:11"].map((source) =>
    "- Source: `" + source + "` (reviewed " + reviewed + ").\n").join("\n"));
  assert.deepEqual(json(refresh(repo)).status.staleClaims.filter((claim) => claim.page === page), [
    { page, source: dotted, reviewed, reason: "source-changed-since-review" },
    { page, source: colon, reviewed, reason: "source-missing" },
  ]);

  await put(repo, colon, "Changed colon fixture\n");
  run("git", ["add", "--", colon], repo);
  for (const [citation, source] of [
    ["./" + dotted, dotted],
    ["./" + colon, colon],
    [dotted + ":1-2", dotted],
    ["./" + dotted + ":1-2", dotted],
  ]) {
    await t.test(citation, async () => {
      await put(repo, page, "# Test fixture\n\n" + [citation, plain].map((name) =>
        "- Source: `" + name + "` (reviewed " + reviewed + ").\n").join("\n"));
      assert.deepEqual(json(refresh(repo)).status.staleClaims.filter((claim) => claim.page === page), [
        { page, source, reviewed, reason: "source-changed-since-review" },
      ]);
    });
  }
}));

test("A1 refresh keeps the identity of a missing literal POSIX source cited by hash", { skip: process.platform === "win32" }, () => withRepo(async (repo) => {
  setup(repo);
  const original = "Matching report bytes\n";
  const digest = createHash("sha256").update(original).digest("hex");
  const literalSource = "reports/quarter\\totals.md";
  const nestedSource = "reports/quarter/totals.md";
  const literalFile = await put(repo, literalSource, original);
  await put(repo, nestedSource, original);
  run("git", ["add", "--", ":(literal)" + literalSource, nestedSource], repo);
  await unlink(literalFile);

  const page = ".aihaus/memory/project/operations.md";
  await put(repo, page, "# Test fixture\n\n- Source: `" + literalSource + "` (sha256:" + digest + ").\n");
  const result = json(refresh(repo));
  assert.ok(result.sources.some(({ path, sha256 }) => path === nestedSource && sha256 === digest));
  assert.deepEqual(result.skipped.find(({ path }) => path === literalSource), {
    path: literalSource, reason: "missing-worktree",
  });
  assert.deepEqual(result.status.staleClaims.filter((claim) => claim.page === page), [
    { page, source: literalSource, reason: "source-missing" },
  ]);
}));

test("A1 refresh recognizes a stable reviewed POSIX root file with a literal backslash", { skip: process.platform === "win32" }, () => withRepo(async (repo) => {
  setup(repo);
  const original = "Reviewed root report\n";
  const source = "weekly\\totals.md";
  const blob = run("git", ["hash-object", "-w", "--stdin"], repo, 0, original).stdout.trim();
  const reviewed = fixtureCommit(repo, ["100644 blob " + blob + "\t" + source]);
  await put(repo, source, original);
  run("git", ["add", "--", ":(literal)" + source], repo);

  const page = ".aihaus/memory/project/operations.md";
  await put(repo, page, "# Test fixture\n\n- Source: `" + source + "` (reviewed " + reviewed + ").\n");
  const result = json(refresh(repo));
  assert.ok(result.sources.some(({ path }) => path === source));
  assert.deepEqual(result.status.staleClaims.filter((claim) => claim.page === page), []);
}));

test("A1 refresh keeps reviewed Git queries bounded with a large historical root", () => withRepo(async (repo) => {
  setup(repo);
  const blob = run("git", ["hash-object", "-w", "--stdin"], repo, 0, "Synthetic fixture\n").stdout.trim();
  const tree = fixtureTree(repo, ["100644 blob " + blob + "\trule.mjs"]);
  const fileNames = Array.from({ length: 660 }, (_, index) =>
    "fixture-document-with-a-long-root-name-" + String(index).padStart(3, "0") + ".md");
  const directoryNames = Array.from({ length: 410 }, (_, index) =>
    "fixture-directory-with-a-long-root-name-" + String(index).padStart(3, "0"));
  const reviewed = fixtureCommit(repo, [
    ...fileNames.map((name) => "100644 blob " + blob + "\t" + name),
    ...directoryNames.map((name) => "040000 tree " + tree + "\t" + name),
  ]);
  const page = ".aihaus/memory/project/operations.md";
  const sources = [fileNames[0], directoryNames[0] + "/rule.mjs", directoryNames.at(-1) + "/rule.mjs"];
  await put(repo, page, "# Test fixture\n\n" + sources.map((source) =>
    "- Source: `" + source + "` (reviewed " + reviewed + ").\n").join("\n"));

  const result = refreshWithTreeCheck(repo, (selectors, _paths, assert) => {
    const length = selectors.reduce((sum, selector) => sum + selector.length + 1, 0);
    assert.ok(length <= 8000, "Git received " + length + " characters of pathspecs");
    assert.ok(selectors.every((selector) => selector.startsWith(":(literal)fixture-directory-")));
  });
  assert.deepEqual(result.status.staleClaims.filter((claim) => claim.page === page), sources.map((source) => ({
    page, source, reviewed, reason: "source-missing",
  })));
}));

test("A1 refresh never reads a linked or oversized discovery packet", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  refresh(repo, []);
  const packet = path.join(repo, ".aihaus/state/bootstrap/discovery.json");
  const sibling = path.join(sandbox, "discovery.json");
  await link(packet, sibling);
  const original = await readFile(sibling);
  for (const args of [["--status"], ["--dry-run"]]) {
    assert.match(refresh(repo, args, 2).stderr, /hard-linked file:.*discovery\.json/);
  }
  assert.deepEqual(await readFile(packet), original);
  assert.deepEqual(await readFile(sibling), original);
  const applied = json(refresh(repo, []));
  assert.equal(applied.packet.action, "updated");
  assert.ok(applied.warnings.some((warning) => warning.includes("hard-linked") && warning.includes("without reading")));
  assert.deepEqual(await readFile(sibling), original);
  assert.equal((await lstat(packet)).nlink, 1);
  await truncate(packet, 16 * 1024 * 1024 + 1);
  assert.match(refresh(repo, ["--status"], 2).stderr, /file exceeds 16777216 bytes:.*discovery\.json/);
  assert.equal((await lstat(packet)).size, 16 * 1024 * 1024 + 1);
}));

test("A1 kanban rejects redirected board and status directories, including internal links", () => withRepo(async (repo) => {
  setup(repo);
  const boardPath = path.join(repo, board);
  const originalBoard = path.join(repo, ".aihaus/memory/old-board");
  const kind = process.platform === "win32" ? "junction" : "dir";
  await rename(boardPath, originalBoard);
  await symlink(originalBoard, boardPath, kind);
  assert.match(tool(repo, "task", ["list"], 2).stderr, /symbolic link:.*kanban/);
  const externalConfig = await put(repo, configFile, '{"task_tracker":{"mode":"external","provider":"jira"}}');
  assert.match(tool(repo, "task", ["list"], 2).stderr, /symbolic link:.*kanban/);
  await rm(externalConfig);
  await unlink(boardPath);
  await rename(originalBoard, boardPath);

  const statusPath = path.join(boardPath, "done");
  const realStatus = path.join(boardPath, "old-status");
  await rename(statusPath, realStatus);
  await symlink(realStatus, statusPath, kind);
  assert.match(tool(repo, "task", ["list"], 2).stderr, /symbolic link:.*done/);
  assert.match(tool(repo, "task", ["log", "--title", "Scoped log", "--text", "checked"], 2).stderr, /symbolic link:.*done/);
  assert.match(tool(repo, "task", ["create", "--title", "Scoped task", "--room", "feature"], 2).stderr, /symbolic link:.*done/);
  assert.deepEqual(await readdir(realStatus), [".gitkeep"]);
}));

test("A1 task room is a simple identifier and has a regular context file", () => withRepo(async (repo) => {
  setup(repo);
  await put(repo, ".aihaus/other/CONTEXT.md", "# Extra fixture\n");
  for (const room of ["../other", "feature/../bugfix", "feature\\..\\bugfix"]) {
    assert.match(tool(repo, "task", ["create", "--title", "Fixture task", "--room", room], 2).stderr, /unknown room/);
  }
  const kind = process.platform === "win32" ? "junction" : "dir";
  await symlink(path.join(repo, ".aihaus/other"), path.join(repo, ".aihaus/rooms/alias"), kind);
  assert.match(tool(repo, "task", ["create", "--title", "Fixture task", "--room", "alias"], 2).stderr, /symbolic link:.*alias/);
  if (process.platform !== "win32") {
    await mkdir(path.join(repo, ".aihaus/rooms/linked"));
    await symlink(path.join(repo, ".aihaus/other/CONTEXT.md"), path.join(repo, ".aihaus/rooms/linked/CONTEXT.md"), "file");
    assert.match(tool(repo, "task", ["create", "--title", "Fixture task", "--room", "linked"], 2).stderr, /symbolic link:.*CONTEXT\.md/);
  }
  assert.deepEqual(json(tool(repo, "task", ["list"])), { ok: true, tasks: [] });
}));

test("A1 task commands isolate a linked card without reading its contents", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const script = path.join(repo, ".aihaus/tools/task.mjs");
  const ordinary = json(tool(repo, "task", ["create", "--title", "Ordinary card", "--room", "feature"]));
  const ordinaryPath = path.join(repo, ordinary.file);
  const ready = (await readFile(ordinaryPath, "utf8"))
    .replace("- [ ] Define executable acceptance evidence.", "- [ ] Test fixture")
    .replace("## Owned files\n", "## Owned files\n\n- fixture.md\n");
  await writeFile(ordinaryPath, ready);
  const id = "T-external";
  const card = path.join(repo, board, "backlog", id + ".md");
  const text = "---\nid: " + id + "\nroom: feature\ncreated: 2026-12-14T12:00:00.000Z\n---\n\n# Goal\n\nExternal fixture\n\n## Acceptance\n\n- [ ] Verify fixture\n\n## Business-rule gaps\n\n### Q-fixture\n\nQuestion: Ready?\n\nAnswer: pending\n\nDraft rule: pending\n";
  const otherProject = await put(sandbox, "other-project/" + id + ".md", text);
  await link(otherProject, card);
  const before = await readFile(otherProject);
  const entries = await readdir(path.dirname(card));

  const withoutCardReads = [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import { syncBuiltinESMExports } from "node:module";',
    'const target = ' + JSON.stringify(card) + ';',
    'const readFile = fs.promises.readFile;',
    'fs.promises.readFile = (file, ...args) => {',
    '  if (typeof file === "string" && path.resolve(file) === target) throw new Error("unexpected card read");',
    '  return readFile(file, ...args);',
    '};',
    'const open = fs.promises.open;',
    'fs.promises.open = async (file, ...args) => {',
    '  const handle = await open(file, ...args);',
    '  if (path.resolve(file) === target) {',
    '    handle.read = handle.readFile = () => { throw new Error("unexpected card read"); };',
    '  }',
    '  return handle;',
    '};',
    'syncBuiltinESMExports();',
  ].join("\n");
  const hook = "data:text/javascript," + encodeURIComponent(withoutCardReads);
  const runGuarded = (args, status = 0) => run(process.execPath, ["--import", hook, script, ...args], repo, status);
  for (const args of [
    ["question", id, "--text", "Fixture question?"],
    ["answer", id, "--question", "Q-fixture", "--text", "Yes", "--draft-rule", "Fixture rule"],
    ["list"],
    ["move", id, "todo"],
  ]) {
    const refused = runGuarded(args, 2);
    assert.match(JSON.parse(refused.stderr).error, /^refusing hard-linked file:/);
    assert.deepEqual(await readFile(card), before);
    assert.deepEqual(await readFile(otherProject), before);
    assert.equal((await lstat(card)).nlink, 2);
    assert.deepEqual(await readdir(path.dirname(card)), entries);
  }

  const asked = json(runGuarded(["question", ordinary.id, "--text", "Continue?"]));
  runGuarded(["answer", ordinary.id, "--question", asked.question, "--text", "Yes", "--draft-rule", "Keep working"]);
  const moved = json(runGuarded(["move", ordinary.id, "todo"]));
  assert.equal(moved.status, "todo");
  const movedCard = path.join(repo, moved.file);
  assert.equal((await lstat(movedCard)).nlink, 1);
  assert.match(await readFile(movedCard, "utf8"), /Draft rule: Keep working/);
  await missing(repo, ordinary.file);
  assert.deepEqual(await readFile(card), before);
  assert.deepEqual(await readFile(otherProject), before);
  assert.equal((await lstat(card)).nlink, 2);
  assert.deepEqual(await readdir(path.join(repo, ".aihaus/state")), []);
}));

test("A1 task creation and updates work without auxiliary state", () => withRepo(async (repo) => {
  setup(repo);
  const script = path.join(repo, ".aihaus/tools/task.mjs");
  const created = await Promise.all(["First fixture", "Second fixture"].map((title) =>
    exec(process.execPath, [script, "create", "--title", title, "--room", "feature"], { cwd: repo }).then(json)));
  const listed = json(tool(repo, "task", ["list"])).tasks;
  assert.deepEqual(listed.map(({ id }) => id).sort(), created.map(({ id }) => id).sort());
  const asked = json(tool(repo, "task", ["question", created[0].id, "--text", "Fixture question?"]));
  tool(repo, "task", ["answer", created[0].id, "--question", asked.question, "--text", "Yes", "--draft-rule", "Fixture rule"]);
  assert.match(await readFile(path.join(repo, created[0].file), "utf8"), /Draft rule: Fixture rule/);
  assert.deepEqual(await readdir(path.join(repo, ".aihaus/state")), []);
}));

test("A1 task completion accepts legacy-sized PASS evidence and refuses linked or oversized artifacts", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const created = json(tool(repo, "task", ["create", "--title", "Fixture task", "--room", "feature"]));
  const card = path.join(repo, created.file);
  const content = (await readFile(card, "utf8"))
    .replace("- [ ] Define executable acceptance evidence.", "- [x] Fixture check")
    .replace("## Owned files\n", "## Owned files\n\n- evidence.json\n")
    .replace("## Log\n", "## Log\n\nDone.\n")
    .replace("## Evidence\n", "## Evidence\n\nArtifact: evidence.json\n");
  await writeFile(card, content);
  const document = JSON.stringify({
    schema: "aihaus.evidence.v1", verdict: "PASS", acceptance: [{
      criterion: "Fixture check", status: "satisfied", executable: true,
      evidence: [{ rung: "ran", source: "tool", command: "node --test", exit_code: 0 }],
    }],
  });
  const sibling = await put(sandbox, "evidence.json", document);
  const evidence = path.join(repo, "evidence.json");
  await link(sibling, evidence);
  const complete = ["move", created.id, "done"];
  assert.match(tool(repo, "task", complete, 2).stderr, /hard-linked file:.*evidence\.json/);
  assert.equal(await readFile(card, "utf8"), content);
  assert.equal(await readFile(sibling, "utf8"), document);
  await unlink(evidence);
  const localEvidence = await put(repo, "actual/evidence.json", document);
  const redirected = path.join(repo, "redirected");
  await symlink(path.dirname(localEvidence), redirected, process.platform === "win32" ? "junction" : "dir");
  await writeFile(card, content.replace("Artifact: evidence.json", "Artifact: redirected/evidence.json"));
  assert.match(tool(repo, "task", complete, 2).stderr, /symbolic link:.*redirected/);
  await writeFile(card, content);
  const maxBytes = 16 * 1024 * 1024;
  await put(repo, "evidence.json", document + " ".repeat(maxBytes + 1 - Buffer.byteLength(document)));
  assert.match(tool(repo, "task", complete, 2).stderr, /file exceeds 16777216 bytes:.*evidence\.json/);
  const legacyBytes = 1024 * 1024 + 1;
  const bomDocument = "\uFEFF" + document;
  await put(repo, "evidence.json", bomDocument + " ".repeat(legacyBytes - Buffer.byteLength(bomDocument)));
  assert.equal((await lstat(evidence)).size, legacyBytes);
  const result = json(tool(repo, "task", complete));
  assert.match(result.file, /[\\/]done[\\/]/);
}));

const appendArgs = (taskId, extra = []) => [
  "append", "--task-id", taskId, "--summary", "Delivered feature", "--sha", "aBc1234",
  "--evidence", "node --test (exit 0)", "--rollback", "Revert aBc1234", ...extra,
];

test("A2 history preserves prior bytes and runs independently of the task queue", () => withRepo(async (repo) => {
  setup(repo);
  assert.deepEqual(json(tool(repo, "history", ["list", "--json"])), []);
  assert.deepEqual(json(tool(repo, "history", ["validate", "--json"])), { ok: true, count: 0, errors: [] });
  for (const help of ["--help", "-h"]) {
    assert.match(tool(repo, "history", [help]).stdout, /Usage:/);
    assert.match(tool(repo, "history", ["list", help], 2).stderr, /Unknown option/);
  }

  const first = json(tool(repo, "history", appendArgs("TASK-1")));
  assert.equal(first.schema, "aihaus.delivery-history.v1");
  assert.equal(first.task_id, "TASK-1");
  assert.equal(first.tracker_mode, "native");
  assert.equal(first.provider, null);
  assert.equal(new Date(first.recorded_at).toISOString(), first.recorded_at);

  const original = Buffer.from(JSON.stringify(first) + "\r\n");
  const history = await put(repo, historyFile, original);
  const boardPath = path.join(repo, board);
  await assertPathWithin({ root: repo, candidate: boardPath });
  await rm(boardPath, { recursive: true });
  await put(repo, configFile, '{"task_tracker":{"mode":"external","provider":"jira"}}');
  setup(repo, ["--force"]);
  assert.deepEqual(await readFile(history), original);
  const before = await lstat(history, { bigint: true });
  const second = json(tool(repo, "history", appendArgs("TASK-2", ["--json"])));
  const after = await lstat(history, { bigint: true });
  assert.equal(after.dev, before.dev);
  assert.equal(after.ino, before.ino);
  assert.equal(second.tracker_mode, "external");
  assert.equal(second.provider, "jira");
  const third = json(tool(repo, "history", appendArgs("TASK-1", ["--tracker-mode", "native"])));
  assert.equal(third.tracker_mode, "native");
  assert.equal(third.provider, null);
  assert.deepEqual((await readFile(history)).subarray(0, original.length), original);
  assert.deepEqual(json(tool(repo, "history", ["list", "--json"])), [first, second, third]);
  assert.deepEqual(json(tool(repo, "history", ["list", "--task-id", "TASK-1"])), [first, third]);
  assert.deepEqual(json(tool(repo, "history", ["validate"])), { ok: true, count: 3, errors: [] });

  await rm(path.join(repo, configFile));
  await put(repo, procedures, "# Procedures\n\nTask authority: external\n");
  const legacy = json(tool(repo, "history", appendArgs("TASK-3")));
  assert.equal(legacy.tracker_mode, "external");
  assert.equal(legacy.provider, null);
  await missing(repo, board);
}));

test("A2 validates required fields, SHA, tracker and every JSONL line", () => withRepo(async (repo) => {
  setup(repo);
  const valid = appendArgs("TASK-1");
  const missingOption = valid.filter((_, index) => index !== 3 && index !== 4);
  for (const [args, error] of [
    [missingOption, /summary/],
    [appendArgs(" "), /task_id/],
    [appendArgs("TASK-1", ["--summary", "bad\nline"]), /summary/],
    [appendArgs("TASK-1", ["--sha", "abc123"]), /sha/],
    [appendArgs("TASK-1", ["--sha", "a".repeat(41)]), /sha/],
    [appendArgs("TASK-1", ["--evidence", ""]), /evidence/],
    [appendArgs("TASK-1", ["--rollback", ""]), /rollback/],
    [appendArgs("TASK-1", ["--tracker-mode", "remote"]), /tracker_mode/],
    [appendArgs("TASK-1", ["--provider", "jira"]), /provider/],
    [appendArgs("TASK-1", ["--tracker-mode", "external"]), /provider/],
  ]) {
    assert.match(JSON.parse(tool(repo, "history", args, 2).stderr).error, error);
  }
  await missing(repo, historyFile);
  const record = json(tool(repo, "history", appendArgs("TASK-1", ["--tracker-mode", "external", "--provider", "custom"])));
  const imported = { ...record, recorded_at: "2026-12-14T10:30:00-03:00" };
  await put(repo, "receipt.jsonl", JSON.stringify(imported));
  assert.deepEqual(json(tool(repo, "history", ["validate", "--file", "receipt.jsonl"])), { ok: true, count: 1, errors: [] });
  await put(repo, "bad.jsonl", [
    JSON.stringify(record),
    "{",
    JSON.stringify({ ...record, recorded_at: "2026-02-30T10:30:00Z", evidence: " " }),
    "",
    JSON.stringify({ ...record, provider: undefined }),
  ].join("\n"));
  const invalid = json(tool(repo, "history", ["validate", "--file", "bad.jsonl", "--json"], 2));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.count, 5);
  assert.deepEqual(invalid.errors.map((error) => error.match(/^line \d+/)[0]), ["line 2", "line 3", "line 4", "line 5"]);
  assert.match(invalid.errors[1], /recorded_at.*evidence/);
  assert.match(invalid.errors[3], /provider/);
}));

test("A1/A2 refuse links and escaped input while preserving other files", () => withRepo(async (repo, sandbox) => {
  setup(repo);
  const outside = await put(sandbox, "outside/config.json", '{"task_tracker":{"mode":"external","provider":"jira"}}');
  await link(outside, path.join(repo, configFile));
  assert.match(setup(repo, [], 2).stderr, /hard-linked file.*config\.json/);
  assert.match(refresh(repo, ["--status"], 2).stderr, /hard-linked file.*config\.json/);
  assert.match(tool(repo, "task", ["list"], 2).stderr, /hard-linked file.*config\.json/);
  await rm(path.join(repo, configFile));

  const original = await readFile(outside);
  const linkedFile = path.join(repo, historyFile);
  await mkdir(path.dirname(linkedFile));
  await link(outside, linkedFile);
  assert.match(tool(repo, "history", appendArgs("TASK-1"), 2).stderr, /hard-linked file/);
  assert.match(tool(repo, "history", ["list"], 2).stderr, /hard-linked file/);
  assert.match(json(tool(repo, "history", ["validate"], 2)).errors[0], /hard-linked file/);
  assert.deepEqual(await readFile(outside), original);
  await rm(linkedFile);
  await rmdir(path.dirname(linkedFile));
  await symlink(path.dirname(outside), path.dirname(linkedFile), process.platform === "win32" ? "junction" : "dir");
  assert.match(tool(repo, "history", appendArgs("TASK-1"), 2).stderr, /symbolic link/);
  assert.match(json(tool(repo, "history", ["validate", "--file", "../outside/config.json"], 2)).errors[0], /outside allowed root/);
  assert.match(json(tool(repo, "history", ["validate", "--file", outside], 2)).errors[0], /repository-relative/);
  if (process.platform !== "win32") {
    await symlink(outside, path.join(repo, configFile));
    assert.match(setup(repo, [], 2).stderr, /symbolic link.*config\.json/);
  }
  assert.deepEqual(await readdir(path.dirname(outside)), ["config.json"]);
}));

test("A2 append reports lock cleanup failure without hiding a committed receipt or the original failure", () => withRepo(async (repo) => {
  setup(repo);
  const script = pathToFileURL(path.join(repo, ".aihaus", "tools", "history.mjs")).href;
  const injectCleanupError = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const unlink = fs.promises.unlink;
    fs.promises.unlink = async (file) => {
      if (file.endsWith("deliveries.jsonl.lock")) {
        throw Object.assign(new Error("fixture lock cleanup failed"), { code: "EIO" });
      }
      return unlink(file);
    };
    syncBuiltinESMExports();
    process.argv.splice(1, 0, "history.mjs");
    await import(${JSON.stringify(script)});
  `;
  const append = (id, status = 0) => run(process.execPath, [
    "--input-type=module", "--eval", injectCleanupError, "--", ...appendArgs(id),
  ], repo, status);
  const success = json(append("TASK-LOCK"));
  assert.equal(success.ok, true);
  assert.equal(success.task_id, "TASK-LOCK");
  assert.match(success.warning, /receipt was recorded.*fixture lock cleanup failed/);
  const receipts = json(tool(repo, "history", ["list", "--task-id", "TASK-LOCK", "--json"]));
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].recorded_at, success.recorded_at);
  assert.ok(!Object.hasOwn(receipts[0], "warning"));
  const lock = path.join(repo, historyFile + ".lock");
  await unlink(lock);

  const broken = await put(repo, historyFile, "{ broken\n");
  const failure = append("TASK-INVALID", 2);
  assert.equal(JSON.parse(failure.stderr).error, "line 1: invalid JSON");
  assert.equal(await readFile(broken, "utf8"), "{ broken\n");
  await unlink(lock);
}));

test("A2 append validates the existing UTF-8 log and leaves prior bytes intact on failure", () => withRepo(async (repo) => {
  setup(repo);
  const record = json(tool(repo, "history", appendArgs("TASK-1")));
  const prefix = Buffer.from(JSON.stringify(record) + "\r\n");
  for (const badLine of [Buffer.from("{ broken\n"), Buffer.from([0xff, 0x0a]), Buffer.from("{}\n")]) {
    const original = Buffer.concat([prefix, badLine]);
    const file = await put(repo, historyFile, original);
    const result = tool(repo, "history", appendArgs("TASK-2"), 2);
    assert.match(JSON.parse(result.stderr).error, /line 2: (invalid JSON|invalid UTF-8|schema must be)/);
    assert.deepEqual(await readFile(file), original);
    assert.deepEqual(await readdir(path.dirname(file)), ["deliveries.jsonl"]);
  }
}));

test("A2 limits history in bytes and enforces the strict receipt schema", () => withRepo(async (repo) => {
  setup(repo);
  const record = json(tool(repo, "history", appendArgs("TASK-1")));
  const cases = [
    [{ task_id: "x".repeat(129) }, /task_id.*128/],
    [{ summary: "x".repeat(2001) }, /summary.*2000/],
    [{ evidence: "check\u0007passed" }, /evidence.*control or bidirectional/],
    [{ rollback: "review\u0080again" }, /rollback.*control or bidirectional/],
    [{ summary: "label\u202evalue" }, /summary.*control or bidirectional/],
    [{ task_id: "ID\u2067" }, /task_id.*control or bidirectional/],
    [{ tracker_mode: "external", provider: "jira\u200f" }, /provider/],
    [{ extra: "unrecognized" }, /unknown field/],
  ];
  for (const [change, diagnostic] of cases) {
    await put(repo, "import.jsonl", JSON.stringify({ ...record, ...change }) + "\n");
    const outcome = json(tool(repo, "history", ["validate", "--file", "import.jsonl"], 2));
    assert.match(outcome.errors[0], diagnostic);
  }
  for (const [args, diagnostic] of [
    [appendArgs("TASK\u061c"), /task_id/],
    [appendArgs("TASK-2", ["--rollback", "bad\u001fvalue"]), /rollback/],
    [appendArgs("TASK-2", ["--evidence", "x".repeat(2001)]), /evidence.*2000/],
    [appendArgs("TASK-2", ["--tracker-mode", "external", "--provider", "jira\u200e"]), /provider/],
  ]) {
    assert.match(tool(repo, "history", args, 2).stderr, diagnostic);
  }

  await put(repo, historyFile, JSON.stringify({ ...record, extra: "unrecognized" }) + "\n");
  assert.match(tool(repo, "history", ["list"], 2).stderr, /line 1: record contains an unknown field/);

  const overlongLine = Buffer.from(" ".repeat(32 * 1024) + JSON.stringify(record) + "\n");
  const file = await put(repo, historyFile, overlongLine);
  assert.match(json(tool(repo, "history", ["validate"], 2)).errors[0], /line 1: line exceeds 32768 bytes/);
  assert.match(tool(repo, "history", appendArgs("TASK-2"), 2).stderr, /line 1: line exceeds 32768 bytes/);
  assert.deepEqual(await readFile(file), overlongLine);

  await truncate(file, 16 * 1024 * 1024 + 1);
  assert.match(tool(repo, "history", ["list"], 2).stderr, /file exceeds 16777216 bytes/);
  assert.match(json(tool(repo, "history", ["validate"], 2)).errors[0], /file exceeds 16777216 bytes/);
  assert.match(tool(repo, "history", appendArgs("TASK-2"), 2).stderr, /file exceeds 16777216 bytes/);
  assert.equal((await lstat(file)).size, 16 * 1024 * 1024 + 1);
}));

test("A2 concurrent append preserves 60 of 60 receipts across 20 rounds of three writers", () => withRepo(async (repo) => {
  setup(repo);
  const first = json(tool(repo, "history", appendArgs("TASK-1")));
  const original = Buffer.from(JSON.stringify(first));
  const history = await put(repo, historyFile, original);
  const script = path.join(repo, ".aihaus/tools/history.mjs");
  const ids = [];
  for (let round = 1; round <= 20; round++) {
    const batch = ["A", "B", "C"].map((suffix) => "TASK-" + round + suffix);
    ids.push(...batch);
    const outcomes = await Promise.allSettled(batch.map((id) => exec(process.execPath, [script, ...appendArgs(id)], { cwd: repo })));
    for (const [index, result] of outcomes.entries()) {
      assert.equal(result.status, "fulfilled", batch[index] + ": " + (result.reason?.stderr || result.reason?.message || ""));
      assert.equal(JSON.parse(result.value.stdout).task_id, batch[index]);
    }
  }
  const bytes = await readFile(history);
  assert.deepEqual(bytes.subarray(0, original.length), original);
  assert.equal(bytes[original.length], 0x0a);
  const listed = json(tool(repo, "history", ["list"]));
  assert.equal(listed[0].task_id, first.task_id);
  assert.deepEqual(listed.map((record) => record.task_id).sort(), [first.task_id, ...ids].sort());
  assert.deepEqual(json(tool(repo, "history", ["validate"])), { ok: true, count: 61, errors: [] });
  assert.deepEqual(await readdir(path.dirname(history)), ["deliveries.jsonl"]);
}));

function packageText(relative) {
  return readFile(path.join(packageRoot, relative), "utf8");
}

function section(text, name) {
  const start = text.indexOf("## " + name + "\n");
  assert.notEqual(start, -1, name);
  return text.slice(start + 3).split(/^## /m)[0];
}

test("A2 completion requires a receipt and rollback prepares task authority before installation", async () => {
  for (const relative of [".aihaus/contracts/harness.md", ".aihaus/contracts/evidence.md", ".aihaus/roles/orchestrator.md"]) {
    const text = (await packageText(relative)).replace(/\s+/g, " ");
    assert.match(text, /(?:Completion requires one append-only receipt per delivery|Every completed delivery requires one receipt|Complete each delivery only after one receipt)/, relative);
    assert.match(text, /\.aihaus\/history\/deliveries\.jsonl/, relative);
    assert.match(text, /node \.aihaus\/tools\/history\.mjs append/, relative);
  }
  const recovery = (await packageText(".aihaus/contracts/evidence.md")).replace(/\s+/g, " ");
  assert.match(recovery, /Before retrying.*?node \.aihaus\/tools\/history\.mjs list --task-id <id> --json/);
  const notes = (await readFile(path.join(root, "docs/v1.19.0-compatibility.md"), "utf8")).replace(/\r\n/g, "\n");
  const limits = section(notes, "Safe read limits");
  assert.match(limits, /config\.json.*256 KiB/);
  assert.match(limits, /Memory pages.*1 MiB/);
  for (const entry of ["deliveries.jsonl", "discovery.json", "Completion evidence artifact"]) {
    const row = limits.split("\n").find((line) => line.includes(entry));
    assert.match(row ?? "", /16 MiB/);
  }
  const rollback = section(notes, "Roll back");
  assert.match(rollback, /1\.[\s\S]*Task authority: external[\s\S]*before\s+running the v1\.18\.0 installer[\s\S]*2\. Run the previous pinned installer/);
  assert.match(rollback, /v1\.18\.0 still\s+seeds \x60memory\/kanban\/README\.md\x60/);
  assert.match(rollback, /v1\.17\.x does not\s+recognize \x60Task authority: external\x60/);
  assert.match(rollback, /3\. Run the restored[\s\S]*effective queue[\s\S]*4\. Confirm that[\s\S]*\.aihaus\/config\.json[\s\S]*\.aihaus\/history\/deliveries\.jsonl[\s\S]*legacy task records[\s\S]*5\. Resume task writers only after both checks pass/);
});

test("A3 contract routes product and owner blockers before worktree creation and pauses affected execution only", async () => {
  const harness = (await packageText(".aihaus/contracts/harness.md")).replace(/\r\n/g, "\n");
  const refinement = section(harness, "Read-only refinement and decision gates");
  assert.match(refinement, /relevant code and \x60\.aihaus\/\x60 in\nread-only mode before creating a worktree or coding/);
  for (const [gate, scenario] of [
    ["Peneira 1", /PO \/ Product.*product behavior, UX,\s+business rules, and acceptance criteria/],
    ["Peneira 2", /Owner \/ Stakeholder.*security,\s+authority and permissions, spending, credentials, critical infrastructure,\s+or migrations that risk downtime or data loss/],
  ]) {
    assert.match(refinement.split("\n- ").find((text) => text.startsWith("**" + gate)), scenario);
  }
  assert.match(refinement, /blocking refinement question keeps the affected task from opening a\s+worktree or starting code until its gate records a decision/);
  assert.match(refinement, /Anti-Chute \(No-Guessing\).*pauses only the affected work[\s\S]*applicable gate decides\. Continue independent,\s+authorized work/);
  const decisions = section(harness, "Working style");
  assert.match(decisions, /Assumed decisions\.[\s\S]*only for minor, reversible\s+ambiguities with a reasonable reading outside Peneira 2/);
  assert.match(decisions, /Record on the task\s+each decision assumed[\s\S]*reviewer checks each\s+decision/);
  const lead = await packageText(".aihaus/roles/orchestrator.md");
  assert.match(lead, /Before creating a worktree or coding, perform read-only refinement/);
  assert.match(lead, /Anti-Chute \(No-Guessing\)[\s\S]*applicable Peneira decides/);
});

test("A4 upgrading simulated 1.17.x and 1.18.x installs preserves canonical entry points and project data", async () => {
  const roles = ["implementer.md", "orchestrator.md", "planner.md", "researcher.md", "reviewer.md", "verifier.md"];
  for (const version of ["1.17.0", "1.18.0"]) {
    await withRepo(async (repo) => {
      await put(repo, ".aihaus/VERSION", version + "\n");
      for (const role of roles) await put(repo, ".aihaus/roles/" + role, "# Older " + role + "\n");
      await put(repo, ".aihaus/tools/refresh.mjs", "// older tool stub\n");
      await put(repo, "AGENTS.md", "Project instructions\n\n<!-- AIHAUS:START -->\nOld router\n<!-- AIHAUS:END -->\n");
      const project = "# Project\n\nAccepted project fact.\r\n";
      await put(repo, ".aihaus/memory/project/project.md", project);
      const legacy = version === "1.18.0";
      if (legacy) await put(repo, decisions, "# Decisions\n\nTask authority: external\n");
      const task = "# Goal\n\nEarlier delivery\n";
      const historical = await put(repo, board + "/done/T-earlier.md", task);
      const history = JSON.stringify({
        schema: "aihaus.delivery-history.v1", recorded_at: "2026-12-14T00:00:00Z",
        task_id: "T-earlier", summary: "Imported receipt", sha: "1234567", evidence: "Checks passed",
        rollback: "Revert 1234567", tracker_mode: "native", provider: null,
      }) + "\n";
      const ledger = await put(repo, historyFile, history);

      const upgraded = json(setup(repo));
      assert.equal(upgraded.taskTracker.mode, legacy ? "external" : "native");
      assert.deepEqual(await readdir(path.join(repo, ".aihaus/roles")), roles);
      assert.match(await readFile(path.join(repo, ".aihaus/roles/orchestrator.md"), "utf8"), /Tech Lead.*orchestrator/);
      assert.match(await readFile(path.join(repo, ".aihaus/roles/implementer.md"), "utf8"), /Dev.*implementer/);
      const router = await readFile(path.join(repo, "AGENTS.md"), "utf8");
      assert.match(router, /^Project instructions/);
      assert.match(router, /orchestrator\.md\x60 \(Tech Lead\)/);
      assert.match(router, /Dev loads\s+\x60\.aihaus\/roles\/implementer\.md\x60/);
      const oldTasks = json(tool(repo, "task", ["list"]));
      assert.equal(oldTasks.tasks[0].id, "T-earlier");
      assert.equal(oldTasks.legacyReadOnly, legacy ? true : undefined);
      assert.equal(json(refresh(repo)).taskTracker.mode, upgraded.taskTracker.mode);
      assert.deepEqual(json(tool(repo, "history", ["validate"])), { ok: true, count: 1, errors: [] });
      assert.equal(await readFile(path.join(repo, ".aihaus/memory/project/project.md"), "utf8"), project);
      assert.equal(await readFile(historical, "utf8"), task);
      assert.equal(await readFile(ledger, "utf8"), history);
      assert.equal(json(setup(repo, ["--check"])).changesRequired, false);
    });
  }
});

test("A5 P0.2 gives only the Tech Lead task resource ownership and preserves other work", async () => {
  for (const file of [".aihaus/roles/orchestrator.md", ".aihaus/contracts/harness.md", ".aihaus/contracts/ops-safety.md"]) {
    const text = (await packageText(file)).replace(/\s+/g, " ").split("P0.2")[1];
    for (const requirement of [
      /exclusiv[e].*Tech Lead/i, /creat.*remov/, /worktrees, branches, and disposable containers/,
      /unmerged work/, /resources outside the task/, /Scrum Master only close administrative records/,
    ]) {
      assert.match(text, requirement, file);
    }
  }
});

async function packageFiles(directory = packageRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await packageFiles(full));
    else {
      assert.ok(entry.isFile(), full);
      files.push(full);
    }
  }
  return files;
}

test("A6 package uses no runtime dependencies and has no operational host coupling", async () => {
  const manifest = JSON.parse(await packageText("package.json"));
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies", "bundleDependencies", "bundledDependencies"]) {
    assert.deepEqual(Object.keys(manifest[key] ?? {}), [], key);
  }
  assert.equal(manifest.engines.node, ">=22");
  const forbidden = /\bopenbot\.|\b(?:openbot channels?|canais? (?:do )?openbot|channels? (?:in |on )?openbot|sqlite)\b/i;
  for (const file of (await packageFiles()).sort()) {
    const name = path.relative(packageRoot, file).split(path.sep).join("/");
    let content = await packageText(name);
    if (name === "README.md") content = content.replace("generated SQLite artifacts", "generated artifacts");
    if (name === "CHANGELOG.md") {
      content = content.replace("generated SQLite", "generated database").replace("SQLite kanban, Notion core,", "kanban database, Notion core,");
    }
    assert.doesNotMatch(content, forbidden, name);
  }
});

test("A6 candidate notes distinguish inspection and execution in exactly the six supported host routes", async () => {
  const notes = await readFile(path.join(root, "docs/v1.19.0-compatibility.md"), "utf8");
  const matrix = notes.split("## Compatibility matrix")[1];
  assert.match(matrix, /Host route \(documentary inspection\).*Executed validation/);
  assert.deepEqual(
    [...matrix.matchAll(/^\| (.*?) \| .+ \| (?:Installer and wrapper file in contract suite|Portable Node commands only) \|$/gm)]
      .map(([, host]) => host),
    ["Codex CLI", "Claude Code", "Cursor", "Antigravity", "Paseo", "OpenBot"],
  );
  assert.match(matrix, /OpenBot-specific adapters belong outside the \x60\.aihaus\/\x60 core/);
  assert.match(notes, /Upgrade from 1\.17\.x or 1\.18\.x/);
  assert.match(notes, /## Roll back/);
  for (const file of ["README.md", "docs/architecture.md", "pkg/CHANGELOG.md"]) {
    assert.match(await readFile(path.join(root, file), "utf8"), /v1\.19\.0-compatibility\.md/, file);
  }
});
