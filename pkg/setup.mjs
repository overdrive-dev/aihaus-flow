#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manifestPath, versionPath, queueDirectories, queueRoot, templates,
  installationManifest, readInstallationManifest, readInstalledVersion } from "./.aihaus/tools/install-manifest.mjs";
import { assertDirectoryWithin, assertPathWithin, assertRegularFileWithin,
  readSafeFile, replaceSafeFile } from "./.aihaus/tools/path-safety.mjs";
import { resolveTaskTracker } from "./.aihaus/tools/tracker-config.mjs";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const sourceCheckoutRoot = path.resolve(packageRoot, "..");
const sourceRoot = path.join(packageRoot, ".aihaus");
const managedDirectories = ["roles", "rooms", "contracts", "tools", "artifacts"];
const managedFiles = ["MAP.md", "conventions.md", "REFRESH.md", "THIRD-PARTY-NOTICES.md"];
const sourceVersionPath = path.join(packageRoot, "VERSION");
const minimumNodeMajor = 22;
const retiredArtifacts = [
  ".aih-graph-consent",
  ".aihaus/INIT.md",
  ".aihaus/bin/aih-graph",
  ".aihaus/bin/aih-graph.exe",
  ".aihaus/bin/aih-graph.install.json",
  ".aihaus/state/aih-graph.db",
  ".aihaus/state/aih-graph.db-shm",
  ".aihaus/state/aih-graph.db-wal",
  ".aihaus/state/aih-graph.db-journal",
];
const retiredHostSkills = [
  ".claude/skills/aih-init/SKILL.md",
  ".agents/skills/aih-init/SKILL.md",
];
const requiredSurface = [
  manifestPath,
  ...Object.values(templates),
  ".aihaus/MAP.md",
  ".aihaus/REFRESH.md",
  ".aihaus/contracts/harness.md",
  ".aihaus/contracts/project-bootstrap.md",
  ".aihaus/roles/orchestrator.md",
  ".aihaus/rooms/feature/CONTEXT.md",
  ".aihaus/tools/refresh.mjs",
  ".aihaus/tools/history.mjs",
  ".aihaus/tools/install-manifest.mjs",
  ".aihaus/tools/tracker-config.mjs",
];
const memoryFiles = [
  "project/README.md",
  "project/project.md",
  "project/business-rules.md",
  "project/decisions.md",
  "project/knowledge.md",
  "project/environment.md",
  "project/procedures.md",
  "project/deployment.md",
  "project/glossary.md",
  "kanban/README.md",
];
const kanbanDirectories = queueDirectories.map((status) => `${queueRoot}/${status}`);
const kanbanMarkers = queueDirectories.map((status) => `kanban/${status}/.gitkeep`);
const startMarker = "<!-- AIHAUS:START -->";
const endMarker = "<!-- AIHAUS:END -->";
const hostAdapterMarker = "<!-- AIHAUS-MANAGED: repository-local-host-adapter-v1 -->";
const hostSkillAdapters = [
  {
    host: "claudeCode",
    source: path.join(packageRoot, "adapters", "claude", "skills", "aih-refresh", "SKILL.md"),
    relative: ".claude/skills/aih-refresh/SKILL.md",
    capability: {
      invoke: "/aih-refresh",
      menu: "/",
      restartMayBeRequired: true,
    },
  },
  {
    host: "codex",
    source: path.join(packageRoot, "adapters", "codex", "skills", "aih-refresh", "SKILL.md"),
    relative: ".agents/skills/aih-refresh/SKILL.md",
    capability: {
      invoke: "$aih-refresh",
      menu: "/skills",
      customSlash: false,
      restartMayBeRequired: true,
    },
  },
];

async function exists(target) {
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
}

async function entryKind(target) {
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink()) return "symbolic-link";
    if (info.isFile()) return "file";
    if (info.isDirectory()) return "directory";
    return "other";
  } catch (error) {
    if (error.code === "ENOENT") return "missing";
    throw error;
  }
}

function normalizeLf(text) {
  return text.replace(/\r\n/g, "\n");
}

function canonicalBytes(buffer) {
  if (buffer.includes(0)) return buffer;
  const text = buffer.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(buffer)) return buffer;
  return Buffer.from(normalizeLf(text), "utf8");
}

function digest(value) {
  return createHash("sha256").update(canonicalBytes(value)).digest("hex");
}

async function treeManifest(root, relative = "", guard = null) {
  const entries = await readdir(root, { withFileTypes: true });
  const manifest = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
    const child = path.join(root, entry.name);
    guard?.(childRelative, entry);
    if (entry.isDirectory()) {
      manifest.push({ path: childRelative, type: "directory" });
      manifest.push(...await treeManifest(child, childRelative, guard));
    } else if (entry.isFile()) {
      const info = await lstat(child);
      if (!info.isFile()) throw new Error(`refusing non-regular entry in managed directory: ${child}`);
      if (info.nlink !== 1) throw new Error(`refusing hard-linked managed file: ${child}`);
      manifest.push({ path: childRelative, type: "file", sha256: digest(await readFile(child)) });
    } else {
      throw new Error(`refusing non-regular entry in managed directory: ${child}`);
    }
  }
  return manifest;
}

async function filesEqual(source, destination) {
  const [left, right] = await Promise.all([readFile(source), readFile(destination)]);
  return canonicalBytes(left).equals(canonicalBytes(right));
}

async function directoriesEqual(source, destination, upgrading) {
  const incoming = await treeManifest(source);
  const directory = path.basename(destination);
  const artifacts = directory === "artifacts";
  const official = new Map(incoming.map((entry) => [entry.path, entry]));
  const guard = upgrading || artifacts ? (relative, entry) => {
    const known = official.get(relative);
    const retiredTool = directory === "tools" && ["init.mjs", "graph.mjs"].includes(relative) && entry.isFile();
    if (retiredTool) return;
    if (!known || entry.isDirectory() !== (known.type === "directory")) {
      throw new Error(`upgrade collision in .aihaus/${directory}/${relative}; move project content outside managed directories first`);
    }
  } : null;
  const installed = await treeManifest(destination, "", guard);
  // These names became package-owned in 1.20. An existing identical file is safe.
  for (const entry of installed) {
    if ((artifacts || (upgrading && directory === "tools" && entry.path === "install-manifest.mjs")) &&
        entry.sha256 !== official.get(entry.path)?.sha256) {
      throw new Error(`upgrade collision in .aihaus/${directory}/${entry.path}; move project content outside managed directories first`);
    }
  }
  return JSON.stringify(incoming) === JSON.stringify(installed);
}

async function assertDirectoryPath(root, directory) {
  if (directory !== root) await assertDirectoryWithin({ root, candidate: directory });
}

async function validatePackageSource() {
  for (const directory of managedDirectories) {
    const candidate = path.join(sourceRoot, directory);
    await assertDirectoryWithin({ root: packageRoot, candidate });
    await treeManifest(candidate);
  }
  const files = new Set([
    ...managedFiles.map((file) => path.join(sourceRoot, file)),
    sourceVersionPath,
    ...[...memoryFiles, ...kanbanMarkers].map((file) => path.join(sourceRoot, "memory", file)),
    ...requiredSurface.filter((file) => file !== manifestPath).map((file) => path.join(packageRoot, file)),
    path.join(packageRoot, "adapters", "router.md"),
    ...hostSkillAdapters.map((adapter) => adapter.source),
  ]);
  for (const file of files) {
    if (!(await readSafeFile(packageRoot, file))) throw new Error(`missing package source: ${file}`);
  }
}

async function planManagedFile({ source, destination, root, check, force }) {
  await assertPathWithin({ root, candidate: destination });
  await assertDirectoryPath(root, path.dirname(destination));
  const kind = await entryKind(destination);
  if (!["missing", "file"].includes(kind)) {
    throw new Error(`refusing non-regular managed file: ${destination}`);
  }
  if (kind === "file" && (await lstat(destination)).nlink > 1) {
    throw new Error(`refusing hard-linked managed file: ${destination}`);
  }
  const status = kind === "missing"
    ? "created"
    : !force && await filesEqual(source, destination) ? "unchanged" : "refreshed";
  if (!check && status !== "unchanged") {
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(source, destination, { force: true });
  }
  return status;
}

async function planManagedDirectory({ source, destination, root, check, force, upgrading }) {
  await assertPathWithin({ root, candidate: destination });
  const kind = await entryKind(destination);
  if (!["missing", "directory"].includes(kind)) {
    throw new Error(`refusing non-directory managed surface: ${destination}`);
  }
  await assertDirectoryWithin({ root, candidate: destination });
  const same = kind === "directory" && await directoriesEqual(source, destination, upgrading);
  const status = kind === "missing" ? "created" : !force && same ? "unchanged" : "refreshed";
  if (!check && status !== "unchanged") {
    if (kind === "directory") await rm(destination, { recursive: true, force: true });
    await cp(source, destination, { recursive: true });
  }
  return status;
}

function samePath(left, right) {
  return process.platform === "win32"
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function assertNodeRuntime() {
  const major = Number.parseInt(process.versions.node.split(".")[0], 10);
  if (!Number.isInteger(major) || major < minimumNodeMajor) {
    throw new Error(`Node.js ${minimumNodeMajor}+ is required; found ${process.versions.node}`);
  }
  return process.versions.node;
}

function gitVersion() {
  const result = spawnSync("git", ["--version"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Git is required: ${(result.stderr || result.stdout || "").trim()}`);
  }
  return result.stdout.trim();
}

function gitOutput(target, args) {
  const result = spawnSync("git", ["--no-optional-locks", "-C", target, ...args], { encoding: "utf8" });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

function gitTopLevel(target) {
  const result = spawnSync("git", ["-C", target, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`target must be a git repository: ${(result.stderr || "").trim()}`);
  }
  return result.stdout.trim();
}

async function assertRepositoryRoot(target) {
  const requested = await realpath(target).catch((error) => {
    throw error.code === "ENOENT" ? new Error(`target does not exist: ${target}`) : error;
  });
  const top = await realpath(gitTopLevel(target));
  if (!samePath(requested, top)) {
    throw new Error(`target must be the repository root: ${top}`);
  }
  return requested;
}

async function sourceRepositoryRoot() {
  const top = gitOutput(sourceCheckoutRoot, ["rev-parse", "--show-toplevel"]);
  if (!top) return null;
  const [checkout, repository] = await Promise.all([
    realpath(sourceCheckoutRoot),
    realpath(top),
  ]);
  return samePath(checkout, repository) ? repository : null;
}

async function releaseProvenance(version) {
  const file = await readSafeFile(packageRoot, path.join(packageRoot, "RELEASE.json"), { maxBytes: 4096 });
  if (!file) return null;

  let release;
  try {
    release = JSON.parse(file.bytes.toString("utf8"));
  } catch (error) {
    throw new Error(`invalid RELEASE.json: ${error.message}`);
  }
  if (release.schema !== "aihaus.release.v1") {
    throw new Error("invalid RELEASE.json schema");
  }
  if (release.distribution !== "github-release") {
    throw new Error("invalid RELEASE.json distribution");
  }
  if (release.version !== version || release.tag !== `v${version}`) {
    throw new Error("RELEASE.json version and tag do not match pkg/VERSION");
  }
  if (!/^[0-9a-f]{40}$/i.test(release.commit)) {
    throw new Error("invalid RELEASE.json commit");
  }
  return {
    distribution: release.distribution,
    version,
    commit: release.commit.toLowerCase(),
    branch: null,
    ref: release.tag,
    pinned: true,
    dirty: false,
  };
}

async function sourceProvenance() {
  const version = (await readFile(sourceVersionPath, "utf8")).trim();
  const release = await releaseProvenance(version);
  if (release) return release;

  const repository = await sourceRepositoryRoot();
  if (!repository) {
    return {
      distribution: "source",
      version,
      commit: null,
      branch: null,
      ref: null,
      pinned: false,
      dirty: null,
    };
  }

  const tags = (gitOutput(repository, ["tag", "--points-at", "HEAD"]) || "")
    .split(/\r?\n/)
    .filter(Boolean);
  const releaseTags = [`v${version}`, `aihaus-v${version}`];
  const ref = releaseTags.find((tag) => tags.includes(tag)) ?? null;
  return {
    distribution: "git",
    version,
    commit: gitOutput(repository, ["rev-parse", "HEAD"]),
    branch: gitOutput(repository, ["branch", "--show-current"]) || null,
    ref,
    pinned: ref !== null,
    dirty: (gitOutput(repository, ["status", "--porcelain"]) || "").length > 0,
  };
}

async function cleanupState(repositoryRoot) {
  const [target, source] = await Promise.all([
    realpath(repositoryRoot),
    realpath(sourceCheckoutRoot),
  ]);
  const expectedDownload = path.join(target, ".aihaus-download");
  return samePath(source, expectedDownload)
    ? { path: ".aihaus-download", pending: true }
    : { path: null, pending: false };
}

async function removeRetiredArtifacts(repositoryRoot, { check = false } = {}) {
  const matches = [];
  for (const relative of retiredArtifacts) {
    const candidate = path.join(repositoryRoot, ...relative.split("/"));
    await assertPathWithin({ root: repositoryRoot, candidate });
    const kind = await entryKind(candidate);
    if (kind === "missing") continue;
    if (kind !== "file") {
      throw new Error(`refusing non-regular retired artifact: ${candidate}`);
    }
    await assertRegularFileWithin({ root: repositoryRoot, candidate });
    matches.push(relative);
    if (!check) await rm(candidate);
  }
  return matches;
}

async function removeRetiredHostSkills(repositoryRoot, { check = false } = {}) {
  const matches = [];
  for (const relative of retiredHostSkills) {
    const candidate = path.join(repositoryRoot, ...relative.split("/"));
    await assertPathWithin({ root: repositoryRoot, candidate });
    const kind = await entryKind(candidate);
    if (kind !== "file") continue;
    // Only aihaus-managed skills are removed; user-owned files stay untouched.
    const skill = await readSafeFile(repositoryRoot, candidate);
    if (!skill?.bytes.toString("utf8").includes(hostAdapterMarker)) continue;
    matches.push(relative);
    if (!check) {
      await rm(candidate);
      try {
        await rmdir(path.dirname(candidate));
      } catch {}
    }
  }
  return matches;
}

function findGitIgnoredPaths(repositoryRoot, relatives) {
  if (relatives.length === 0) return new Set();
  const result = spawnSync("git", ["-C", repositoryRoot, "check-ignore", "-z", "--stdin"], {
    encoding: "utf8",
    input: `${relatives.join("\0")}\0`,
  });
  if (result.error || ![0, 1].includes(result.status)) return new Set();
  return new Set(result.stdout.split("\0").filter(Boolean).map((entry) => entry.replaceAll("\\", "/")));
}

async function verifyInstalledSurface(repositoryRoot, expectedDirectories, expectedMemory) {
  const missing = [];
  const required = [
    ...requiredSurface,
    ...expectedMemory.map((file) => `.aihaus/memory/${file}`),
    ...expectedDirectories,
  ];
  for (const relative of required) {
    const kind = await entryKind(path.join(repositoryRoot, relative));
    const expected = expectedDirectories.includes(relative) ? "directory" : "file";
    if (kind !== expected) missing.push(relative);
  }
  return { ok: missing.length === 0, required, missing };
}

async function readManagedText(file) {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new Error(`refusing non-regular managed block file: ${file}`);
  }
  if (info.nlink > 1) {
    throw new Error(`refusing hard-linked managed block file: ${file}`);
  }
  const raw = await readFile(file);
  const current = raw.toString("utf8");
  // a UTF-8 rewrite would corrupt UTF-16 or legacy code-page files
  if (raw.includes(0) || !Buffer.from(current, "utf8").equals(raw)) {
    throw new Error(`refusing to rewrite ${file}: not UTF-8 text; convert it to UTF-8 first`);
  }
  const start = current.indexOf(startMarker);
  const end = current.indexOf(endMarker);
  if (
    (start >= 0) !== (end >= 0) ||
    (start >= 0 && (end < start || current.indexOf(startMarker, start + startMarker.length) >= 0)) ||
    (end >= 0 && current.indexOf(endMarker, end + endMarker.length) >= 0)
  ) {
    throw new Error(`refusing malformed managed block in ${file}`);
  }
  return { current, start, end };
}

async function upsertManagedBlock(file, body, { check = false } = {}) {
  if (!(await exists(file))) {
    const block = `${startMarker}\n${normalizeLf(body.trim())}\n${endMarker}`;
    if (!check) await writeFile(file, `${block}\n`, "utf8");
    return check ? "would-create" : "created";
  }

  const { current, start, end } = await readManagedText(file);
  const eol = current.includes("\r\n") ? "\r\n" : "\n";
  const block = `${startMarker}${eol}${normalizeLf(body.trim()).replaceAll("\n", eol)}${eol}${endMarker}`;
  if (start < 0) {
    const separator = current.endsWith(eol) ? eol : current.endsWith("\n") ? "\n" : `${eol}${eol}`;
    if (!check) await writeFile(file, `${current}${separator}${block}${eol}`, "utf8");
    return check ? "would-append" : "appended";
  }

  const next = `${current.slice(0, start)}${block}${current.slice(end + endMarker.length)}`;
  if (normalizeLf(next) === normalizeLf(current)) return "unchanged";
  if (!check) await writeFile(file, next, "utf8");
  return check ? "would-update" : "updated";
}

// Claude Code reads AGENTS.md itself unless a CLAUDE.md, .claude/CLAUDE.md, or
// CLAUDE.local.md exists; only then does CLAUDE.md need the @AGENTS.md import.
async function syncClaudeImport(repositoryRoot, { check = false } = {}) {
  const file = path.join(repositoryRoot, "CLAUDE.md");
  await assertPathWithin({ root: repositoryRoot, candidate: file });
  const otherClaudeFile =
    (await exists(path.join(repositoryRoot, ".claude", "CLAUDE.md"))) ||
    (await exists(path.join(repositoryRoot, "CLAUDE.local.md")));
  if (!otherClaudeFile) {
    if (!(await exists(file))) return "not-needed";
    const { current, start, end } = await readManagedText(file);
    if (start >= 0 && `${current.slice(0, start)}${current.slice(end + endMarker.length)}`.trim() === "") {
      if (!check) await rm(file);
      return check ? "would-remove" : "removed";
    }
  }
  return upsertManagedBlock(file, "@AGENTS.md", { check });
}

async function installHostSkill(repositoryRoot, specification, { check = false, force = false } = {}) {
  const destination = path.join(repositoryRoot, ...specification.relative.split("/"));
  await assertPathWithin({ root: repositoryRoot, candidate: destination });
  await assertDirectoryPath(repositoryRoot, path.dirname(destination));
  const desired = await readFile(specification.source, "utf8");

  if (!(await exists(destination))) {
    if (!check) {
      await mkdir(path.dirname(destination), { recursive: true });
      await assertPathWithin({ root: repositoryRoot, candidate: destination });
      await writeFile(destination, desired, "utf8");
    }
    return { status: check ? "would-create" : "created", conflict: null };
  }

  const info = await lstat(destination);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink > 1) {
    return {
      status: "preserved",
      conflict: {
        type: "host-skill-collision",
        path: specification.relative,
        message:
          info.nlink > 1
            ? "Existing host skill is hard-linked and cannot be safely refreshed; preserved."
            : "Existing host skill is not a regular aihaus-managed file; preserved.",
      },
    };
  }
  const current = await readFile(destination, "utf8");
  if (!current.includes(hostAdapterMarker)) {
    return {
      status: "preserved",
      conflict: {
        type: "host-skill-collision",
        path: specification.relative,
        message: "Existing user-owned host skill was preserved.",
      },
    };
  }
  if (normalizeLf(current) === normalizeLf(desired) && !force) return { status: "unchanged", conflict: null };
  if (!check) {
    const eol = current.includes("\r\n") ? "\r\n" : "\n";
    await writeFile(destination, normalizeLf(desired).replaceAll("\n", eol), "utf8");
  }
  return { status: check ? "would-refresh" : "refreshed", conflict: null };
}

async function install(target, { check = false, force = false, cachedPreflight = null, cachedSource = null } = {}) {
  const preflight = cachedPreflight ?? {
    node: assertNodeRuntime(),
    git: gitVersion(),
  };
  const repositoryRoot = await assertRepositoryRoot(path.resolve(target));
  const source = cachedSource ?? await sourceProvenance();
  const cleanup = await cleanupState(repositoryRoot);
  const taskTracker = await resolveTaskTracker(repositoryRoot);
  const external = taskTracker.mode === "external";
  const expectedMemory = external ? memoryFiles.filter((file) => file !== "kanban/README.md") : [...memoryFiles, ...kanbanMarkers];
  const expectedDirectories = external ? [".aihaus/state"] : [...kanbanDirectories, ".aihaus/state"];
  const previousVersion = await readInstalledVersion(repositoryRoot);
  const upgrading = previousVersion !== source.version;
  const currentManifest = await readInstallationManifest(repositoryRoot);
  if (currentManifest.status === "invalid") {
    throw new Error(`upgrade collision at ${manifestPath}; preserve the existing file elsewhere before retrying`);
  }
  const expectedManifest = Buffer.from(JSON.stringify(installationManifest(source.version, taskTracker.mode), null, 2) + "\n");
  const manifestStatus = currentManifest.status === "missing" ? "created"
    : !force && canonicalBytes(expectedManifest).equals(canonicalBytes(currentManifest.bytes)) ? "unchanged" : "refreshed";
  const destinationRoot = path.join(repositoryRoot, ".aihaus");
  await assertPathWithin({ root: repositoryRoot, candidate: destinationRoot });
  const destinationExists = await assertDirectoryWithin({ root: repositoryRoot, candidate: destinationRoot });
  if (!check && !destinationExists) await mkdir(destinationRoot, { recursive: true });

  const installed = [
    ...managedFiles.map((file) => `.aihaus/${file}`),
    versionPath,
    manifestPath,
    ...managedDirectories.map((directory) => `.aihaus/${directory}/`),
  ];
  const managedStatus = new Map();

  for (const directory of managedDirectories) {
    const source = path.join(sourceRoot, directory);
    const destination = path.join(destinationRoot, directory);
    managedStatus.set(
      `.aihaus/${directory}/`,
      await planManagedDirectory({
        source,
        destination,
        root: destinationRoot,
        check,
        force,
        upgrading,
      }),
    );
  }
  for (const file of managedFiles) {
    const destination = path.join(destinationRoot, file);
    managedStatus.set(
      `.aihaus/${file}`,
      await planManagedFile({
        source: path.join(sourceRoot, file),
        destination,
        root: destinationRoot,
        check,
        force,
      }),
    );
  }
  const retiredCleanup = [
    ...await removeRetiredArtifacts(repositoryRoot, { check }),
    ...await removeRetiredHostSkills(repositoryRoot, { check }),
  ];

  const missingDirectories = [];
  for (const relative of expectedDirectories) {
    const destination = path.join(repositoryRoot, relative);
    await assertPathWithin({ root: repositoryRoot, candidate: destination });
    await assertDirectoryPath(repositoryRoot, path.dirname(destination));
    if (!(await assertDirectoryWithin({ root: repositoryRoot, candidate: destination }))) {
      missingDirectories.push(relative);
      if (!check) await mkdir(destination, { recursive: true });
    }
  }

  const seeded = [];
  const wouldSeed = [];
  const preserved = [];
  if (external && await entryKind(path.join(destinationRoot, "memory/kanban/README.md")) === "file") {
    preserved.push("memory/kanban/README.md");
  }
  for (const relative of expectedMemory) {
    const source = path.join(sourceRoot, "memory", relative);
    const destination = path.join(destinationRoot, "memory", relative);
    await assertPathWithin({ root: destinationRoot, candidate: destination });
    await assertDirectoryPath(destinationRoot, path.dirname(destination));
    const kind = await entryKind(destination);
    if (!["missing", "file"].includes(kind)) {
      throw new Error(`refusing non-regular project memory: ${destination}`);
    }
    const existing = await assertRegularFileWithin({ root: repositoryRoot, candidate: destination });
    if (!existing) {
      if (check) {
        wouldSeed.push(`memory/${relative}`);
      } else {
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(source, destination);
        seeded.push(`memory/${relative}`);
      }
    } else if (!relative.endsWith("/.gitkeep")) {
      preserved.push(`memory/${relative}`);
    }
  }
  const router = await readFile(path.join(packageRoot, "adapters", "router.md"), "utf8");
  const adapters = {};
  const agentsFile = path.join(repositoryRoot, "AGENTS.md");
  await assertPathWithin({ root: repositoryRoot, candidate: agentsFile });
  adapters["AGENTS.md"] = await upsertManagedBlock(agentsFile, router, { check });
  adapters["CLAUDE.md"] = await syncClaudeImport(repositoryRoot, { check });
  await assertPathWithin({ root: repositoryRoot, candidate: path.join(repositoryRoot, ".gitignore") });
  adapters[".gitignore"] = await upsertManagedBlock(
    path.join(repositoryRoot, ".gitignore"),
    "/.aihaus-download/\n.aihaus/state/\n.aihaus/runtime/\n.aihaus/backups/",
    { check },
  );

  const conflicts = [];
  const hostCapabilities = {
    universal: {
      invoke: "node .aihaus/tools/refresh.mjs --repo . --json",
    },
  };
  for (const specification of hostSkillAdapters) {
    const installedHostSkill = await installHostSkill(repositoryRoot, specification, { check, force });
    if (installedHostSkill.conflict) conflicts.push(installedHostSkill.conflict);
    hostCapabilities[specification.host] = {
      adapter: specification.relative,
      status: installedHostSkill.status,
      available:
        installedHostSkill.conflict === null && installedHostSkill.status !== "would-create",
      ...specification.capability,
    };
  }
  managedStatus.set(manifestPath, manifestStatus);
  const versionStatus = previousVersion === null ? "created"
    : !force && await filesEqual(sourceVersionPath, path.join(repositoryRoot, versionPath)) ? "unchanged" : "refreshed";
  managedStatus.set(versionPath, versionStatus);
  const warnings = [];
  const instructionWarnings = [];
  const override = path.join(repositoryRoot, "AGENTS.override.md");
  const overrideInfo = await lstat(override).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const maximumOverrideBytes = 1024 * 1024;
  if (overrideInfo?.isSymbolicLink()) {
    warnings.push("AGENTS.override.md is a symbolic link and was not read");
  } else if (overrideInfo?.isFile()) {
    if (overrideInfo.nlink > 1) {
      warnings.push("AGENTS.override.md is hard-linked and was not read");
    } else if (overrideInfo.size > maximumOverrideBytes) {
      warnings.push("AGENTS.override.md exceeds " + maximumOverrideBytes + " bytes and was not read");
    } else {
      const instructions = await readSafeFile(repositoryRoot, override, { maxBytes: maximumOverrideBytes });
      if (instructions?.bytes.toString("utf8").trim()) {
        instructionWarnings.push({
          path: "AGENTS.override.md",
          reason: "Codex loads this non-empty override instead of AGENTS.md; the installed aihaus router is shadowed.",
        });
        warnings.push("AGENTS.override.md shadows the aihaus router in AGENTS.md; review the override instructions.");
      }
    }
  }
  if (!source.pinned) {
    warnings.push(
      `source checkout is not pinned to a release tag (v${source.version} or aihaus-v${source.version})`,
    );
  }
  if (source.dirty) warnings.push("source checkout has uncommitted changes");
  for (const conflict of conflicts) {
    warnings.push(`user-owned host skill preserved at ${conflict.path}`);
  }
  const checkableHostSkills = hostSkillAdapters
    .filter((specification) =>
      hostCapabilities[specification.host]?.available !== false ||
      hostCapabilities[specification.host]?.status === "would-create",
    )
    .map((specification) => specification.relative);
  const ignoredHostSkills = findGitIgnoredPaths(repositoryRoot, checkableHostSkills);
  for (const relative of checkableHostSkills) {
    if (ignoredHostSkills.has(relative)) {
      instructionWarnings.push({
        path: relative,
        reason: "Git ignore rules exclude this host skill; clones and worktrees will not receive it.",
      });
      warnings.push(`${relative} is ignored by Git; clones and worktrees will not receive it.`);
    }
  }

  const plannedCreated = installed.filter((relative) => managedStatus.get(relative) === "created");
  const plannedRefreshed = installed.filter((relative) => managedStatus.get(relative) === "refreshed");
  const unchanged = installed.filter((relative) => managedStatus.get(relative) === "unchanged");
  const adapterChanges = Object.values(adapters).some((status) => !["unchanged", "not-needed"].includes(status));
  const hostChanges = Object.values(hostCapabilities).some(
    (capability) => capability.status && !["unchanged", "preserved"].includes(capability.status),
  );
  const changesRequired =
    plannedCreated.length > 0 ||
    plannedRefreshed.length > 0 ||
    seeded.length > 0 ||
    wouldSeed.length > 0 ||
    missingDirectories.length > 0 ||
    retiredCleanup.length > 0 ||
    adapterChanges ||
    hostChanges;
  if (!check && manifestStatus !== "unchanged") {
    await replaceSafeFile(repositoryRoot, path.join(repositoryRoot, manifestPath), expectedManifest);
  }
  const verification = await verifyInstalledSurface(repositoryRoot, expectedDirectories, expectedMemory);
  if (!check && !verification.ok) {
    throw new Error(`installed surface verification failed: ${verification.missing.join(", ")}`);
  }

  // VERSION is the last write, including when the manifest or verification fails.
  const installedVersion = path.join(repositoryRoot, versionPath);
  if (!check && versionStatus !== "unchanged") {
    await replaceSafeFile(repositoryRoot, installedVersion, source.version + "\n");
  }
  verification.required.unshift(versionPath);
  if (check && previousVersion === null) {
    verification.missing.unshift(versionPath);
    verification.ok = false;
  }

  return {
    ok: true,
    scope: "repository-local",
    mode: check ? "check" : "apply",
    forced: force,
    changesRequired,
    target: repositoryRoot,
    preflight,
    source,
    taskTracker,
    installed,
    created: check ? [] : plannedCreated,
    refreshed: check ? [] : plannedRefreshed,
    unchanged,
    wouldCreate: check ? plannedCreated : [],
    wouldRefresh: check ? plannedRefreshed : [],
    seeded,
    wouldSeed,
    createdDirectories: check ? [] : missingDirectories,
    wouldCreateDirectories: check ? missingDirectories : [],
    removed: check ? [] : retiredCleanup,
    wouldRemove: check ? retiredCleanup : [],
    preserved,
    adapters,
    hostCapabilities,
    conflicts,
    instructionWarnings,
    verification,
    bootstrap: {
      command: "node .aihaus/tools/refresh.mjs --repo . --json",
      dryRun: "node .aihaus/tools/refresh.mjs --repo . --dry-run --json",
      status: "node .aihaus/tools/refresh.mjs --repo . --status --json",
      instruction: ".aihaus/REFRESH.md",
      contract: ".aihaus/contracts/project-bootstrap.md",
    },
    cleanup,
    warnings,
  };
}

function parseArgs(args) {
  const options = { target: process.cwd(), json: false, check: false, force: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--target") options.target = args[++index] ?? "";
    else if (arg === "--json") options.json = true;
    else if (arg === "--check") options.check = true;
    else if (arg === "--force") options.force = true;
    else if (arg === "-h" || arg === "--help") options.help = true;
    else throw new Error(`unknown option: ${arg}`);
  }
  if (!options.target) throw new Error("--target requires a path");
  if (options.check && options.force) throw new Error("--check and --force cannot be combined");
  return options;
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(
        "Usage: node pkg/setup.mjs [--target <git-root>] [--check | --force] [--json]\n",
      );
      return;
    }
    await validatePackageSource();
    const preview = await install(options.target, { ...options, check: true });
    const result = options.check
      ? preview
      : await install(options.target, {
          ...options,
          cachedPreflight: preview.preflight,
          cachedSource: preview.source,
        });
    process.stdout.write(`${JSON.stringify(result, null, options.json ? 2 : 0)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, error: error.message })}\n`);
    process.exitCode = 2;
  }
}

await main();
