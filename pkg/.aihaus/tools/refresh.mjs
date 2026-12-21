#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, chmod, lstat, mkdir, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertDirectoryWithin, assertPathWithin, assertRegularFileWithin, readSafeFile, sameFile } from "./path-safety.mjs";
import { manifestPath, readInstallationManifest, readInstalledVersion } from "./install-manifest.mjs";
import { resolveTaskTracker } from "./tracker-config.mjs";

const minimumNodeMajor = 22;
const packetRelative = ".aihaus/state/bootstrap/discovery.json";
const maximumHashedBytes = 1024 * 1024;
const maximumPacketBytes = 16 * 1024 * 1024;
const sourcePathspec = ["--", ".", ":(top,exclude).aihaus"];
const hostAdapterPaths = new Set([
  ".agents/skills/aih-refresh/SKILL.md",
  ".claude/skills/aih-refresh/SKILL.md",
  // retired adapter paths from pre-rename installs stay excluded from evidence
  ".agents/skills/aih-init/SKILL.md",
  ".claude/skills/aih-init/SKILL.md",
]);
const managedBlockStart = "<!-- AIHAUS:START -->";
const managedBlockEnd = "<!-- AIHAUS:END -->";
const templateHashes = new Map([
  ["business-rules.md", "3dc7797922a4ad520187db053ca088196d6dc6d1aebcd6106731bc8bd5c5a73d"],
  ["decisions.md", "506547082113998a90403338337932a7864a55c74e821635a5d8db587967d98d"],
  ["deployment.md", "64645877c22c3ae527d6b9ce90e4cac6deb56c7ff21482973e8a07dd258c978b"],
  ["environment.md", "ace7cfe77a918d4d6e5fc28f86abdc10e4e6e437a136a15b31e5e183b85f01ac"],
  ["glossary.md", "0ef984b0bd9598b21a10dc98456f2fc69f9b6823d663da7d8340a301ff9b9694"],
  ["knowledge.md", "e72d76cf91aea2b1ca8091427f8ac78b3af378f9c4ddf410d78f7e9fbb0024d6"],
  ["procedures.md", "9b50f0c8e957a56e652e98df6f39ef473bd76e7a455c86c3296ccf6e2652596e"],
  ["project.md", "78d8f965d07e7f764618e3911f797b24b5f1b4f1866f6ef57fd262e3ac4f918e"],
]);
const memorySpecs = [
  {
    name: "project.md",
    kinds: ["adapter", "readme", "manifest", "architecture", "document", "application-source"],
    instruction: "Summarize purpose, users, boundaries, layout, constraints, and Definition of Done from explicit evidence.",
  },
  {
    name: "business-rules.md",
    kinds: ["adapter", "readme", "architecture", "decision", "document"],
    instruction: "Record only explicit accepted behavioral rules; keep inferred candidates as unresolved gaps.",
  },
  {
    name: "decisions.md",
    kinds: ["decision", "architecture", "migration", "document"],
    instruction: "Record accepted ADRs and documented conventions with consequences; do not infer decisions from code shape.",
  },
  {
    name: "knowledge.md",
    kinds: ["adapter", "readme", "architecture", "test-config", "document", "application-source"],
    instruction: "Record verified facts, behavior locks, recurring gotchas, and useful code analogs.",
  },
  {
    name: "environment.md",
    kinds: ["manifest", "lockfile", "ci", "container", "deployment", "env-template"],
    instruction: "Describe local and hosted topology plus credential locations without copying credential values.",
  },
  {
    name: "procedures.md",
    kinds: ["manifest", "readme", "ci", "test-config", "deployment", "document"],
    instruction: "Record commands and procedures that are explicitly documented or actually verified.",
  },
  {
    name: "deployment.md",
    kinds: ["deployment", "ci", "container", "architecture", "document"],
    instruction: "Record build, promotion, smoke, approval, stop, and rollback evidence without executing deployment.",
  },
  {
    name: "glossary.md",
    kinds: ["readme", "architecture", "document"],
    instruction: "Record domain terms only when an authoritative source supplies a defensible meaning.",
  },
];
const manifestNames = new Map([
  ["package.json", "node"],
  ["pyproject.toml", "python"],
  ["cargo.toml", "rust"],
  ["go.mod", "go"],
  ["pom.xml", "maven"],
  ["build.gradle", "gradle"],
  ["build.gradle.kts", "gradle"],
  ["composer.json", "php"],
  ["gemfile", "ruby"],
  ["mix.exs", "elixir"],
  ["deno.json", "deno"],
  ["deno.jsonc", "deno"],
]);
const lockfileNames = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "uv.lock",
  "poetry.lock",
  "cargo.lock",
  "go.sum",
  "composer.lock",
  "gemfile.lock",
]);
const ignoredSegments = new Set([
  ".git",
  ".aihaus",
  ".aihaus-download",
  "node_modules",
  "vendor",
  "dist",
  "build",
  "coverage",
  "target",
  ".venv",
  "venv",
  "__pycache__",
  ".cache",
]);
const sensitiveSegments = new Set([
  ".aws",
  ".azure",
  ".gcloud",
  ".kube",
  ".ssh",
  ".terraform",
]);
const sourceRootNames = new Set([
  "src",
  "app",
  "apps",
  "packages",
  "lib",
  "cmd",
  "internal",
  "frontend",
  "backend",
  "server",
  "client",
]);
const testRootNames = new Set(["test", "tests", "spec", "specs", "__tests__"]);
const authoritativeKinds = new Set([
  "adapter",
  "architecture",
  "ci",
  "container",
  "decision",
  "deployment",
  "manifest",
  "migration",
  "readme",
  "test-config",
]);
const codeExtensions = new Set([
  ".c", ".cc", ".cjs", ".clj", ".cljs", ".cpp", ".cs", ".dart", ".ex", ".exs",
  ".fs", ".fsx", ".go", ".h", ".hpp", ".java", ".js", ".jsx", ".kt", ".kts",
  ".mjs", ".php", ".py", ".rb", ".rs", ".scala", ".svelte", ".swift", ".ts",
  ".tsx", ".vue",
]);
const applicationExtensions = new Set([...codeExtensions, ".sh", ".sql"]);

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function markdownText(value) {
  return value.toString("utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

function hasMemoryContent(text) {
  // Structural guard only; accepted/verified claims still require agent review.
  const unresolved = /^(?:(?:status|state):\s*)?(?:unresolved|unreviewed|unknown|pending|draft|todo|tbd|inferred candidate|gap|not yet verified)\b/i;
  let unresolvedHeading = null;
  for (const block of text.replace(/<!--[\s\S]*?-->/g, "").split(/\n\s*\n|\n(?=#{1,6}\s)/)) {
    const lines = block.split("\n").map((line) => line.trim().replace(/^(?:[-*+] |\d+\. )/, "").replace(/\*\*/g, ""));
    const heading = /^(#{1,6})\s+(.+)/.exec(lines[0]);
    if (heading) {
      if (unresolvedHeading && heading[1].length <= unresolvedHeading) unresolvedHeading = null;
      if (/\b(?:unresolved|unreviewed|pending|draft|gaps?|open questions?|inferred candidates?)\b/i.test(heading[2])) {
        unresolvedHeading = heading[1].length;
      }
    }
    if (unresolvedHeading || lines.some((line) => unresolved.test(line))) continue;
    if (lines.some((line) => line && !/^(?:#|[-=_|: ]+$|```|source:|reviewed\b)/i.test(line))) return true;
  }
  return false;
}

function normalize(relative) {
  return relative.replaceAll("\\", "/").replace(/^\.\//, "");
}

function samePath(left, right) {
  return process.platform === "win32"
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function assertNodeRuntime() {
  const major = Number.parseInt(process.versions.node.split(".")[0], 10);
  if (!Number.isInteger(major) || major < minimumNodeMajor) {
    throw new Error("Node.js " + minimumNodeMajor + "+ is required; found " + process.versions.node);
  }
}

function git(repository, args, allowFailure = false, input = undefined) {
  const result = spawnSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    input,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (allowFailure) return null;
    throw new Error("git " + args.join(" ") + " failed: " + (result.stderr || result.stdout).trim());
  }
  return result.stdout;
}

function gitPaths(repository, args, allowFailure = false) {
  const output = git(repository, args, allowFailure);
  return output === null ? [] : output.split("\0").filter(Boolean);
}

async function repositoryRoot(requested) {
  const resolved = await realpath(path.resolve(requested));
  const topOutput = git(resolved, ["rev-parse", "--show-toplevel"]);
  const top = await realpath(topOutput.trim());
  if (!samePath(resolved, top)) {
    throw new Error("--repo must resolve to the Git repository root: " + top);
  }
  for (const required of [
    ".aihaus/MAP.md",
    ".aihaus/contracts/harness.md",
    ".aihaus/memory/project",
  ]) {
    const candidate = path.join(resolved, ...required.split("/"));
    await assertPathWithin({ root: resolved, candidate });
    if (!(await exists(candidate))) {
      throw new Error("repository-local aihaus is incomplete; missing " + required);
    }
  }
  return resolved;
}

function isInternal(relative) {
  return normalize(relative)
    .toLowerCase()
    .split("/")
    .some((segment) => ignoredSegments.has(segment));
}

function isSensitiveSegment(segment, directory) {
  const alwaysSensitiveToken = /(^|[-_.])(secret|secrets|credential|credentials|private[-_]?keys?)([-_.]|$)/;
  const dataSensitiveToken = /(^|[-_.])(secret|secrets|credential|credentials|password|passwords|token|tokens|private[-_]?keys?|test[-_]?users?)([-_.]|$)/;
  if (sensitiveSegments.has(segment)) return true;
  if ((segment === ".env" || segment.startsWith(".env.")) && !/^\.env\.(?:example|sample|template)$/.test(segment)) {
    return true;
  }
  if ([".npmrc", ".pypirc", ".netrc", "_netrc", "kubeconfig", "auth.json"].includes(segment)) {
    return true;
  }
  if (/\.(pem|key|p8|p12|pfx|jks|keystore|tfvars)$/.test(segment)) return true;
  if (/^terraform\.tfstate(?:\.|$)/.test(segment)) return true;
  if (/(?:play[-_]?store[-_]?key|service[-_]?account).*\.json$/.test(segment)) return true;
  const ext = path.posix.extname(segment);
  return !directory && codeExtensions.has(ext) ? alwaysSensitiveToken.test(segment) : dataSensitiveToken.test(segment);
}

function isSensitive(relative) {
  const segments = normalize(relative).toLowerCase().split("/");
  return segments.slice(0, -1).some((segment) => isSensitiveSegment(segment, true)) ||
    isSensitiveSegment(segments.at(-1) ?? "", false);
}

function stripAihausManagedBlock(text) {
  const start = text.indexOf(managedBlockStart);
  const end = text.indexOf(managedBlockEnd);
  if (start < 0 || end < start) return text;
  return text.slice(0, start) + text.slice(end + managedBlockEnd.length);
}

function isGeneratedAihausAdapter(relative, text) {
  const normalized = normalize(relative);
  const lower = normalized.toLowerCase();
  // The root Claude import points to AGENTS.md, which discovery classifies separately.
  if (lower === "claude.md" && /^@AGENTS\.md(?:\r?\n)?$/.test(text)) return true;
  if (["agents.md", "agents.override.md", "claude.md"].includes(lower)) {
    return text.includes(managedBlockStart) && stripAihausManagedBlock(text).trim() === "";
  }
  return false;
}

function isAuthoritativeSource(source) {
  if (source.kinds.some((kind) => authoritativeKinds.has(kind))) return true;
  if (!source.kinds.includes("document")) return false;
  const base = path.posix.basename(source.path.toLowerCase());
  return /^(project-brief|project-overview|product|requirements|specification|contributing|development|roadmap|runbook|operations)\.md$/.test(base);
}

function isApplicationSource(relative) {
  const normalized = normalize(relative).toLowerCase();
  const segments = normalized.split("/");
  if (segments.some((segment) => segment.startsWith("."))) return false;
  return applicationExtensions.has(path.posix.extname(normalized));
}

function classify(relative) {
  const value = normalize(relative);
  const lower = value.toLowerCase();
  const base = path.posix.basename(lower);
  const segments = lower.split("/");
  const kinds = new Set();
  if (["agents.md", "agents.override.md", "claude.md"].includes(base)) kinds.add("adapter");
  if (isApplicationSource(relative)) kinds.add("application-source");
  if (/^readme(?:\..+)?$/.test(base)) kinds.add("readme");
  if (manifestNames.has(base)) kinds.add("manifest");
  if (lockfileNames.has(base)) kinds.add("lockfile");
  if (
    lower.startsWith(".github/workflows/") ||
    lower === ".gitlab-ci.yml" ||
    lower === "azure-pipelines.yml" ||
    lower === "jenkinsfile" ||
    lower === ".circleci/config.yml" ||
    lower.startsWith(".buildkite/")
  ) {
    kinds.add("ci");
  }
  if (/^dockerfile(?:\..+)?$/.test(base) || /^(docker-)?compose(?:\..+)?\.ya?ml$/.test(base)) {
    kinds.add("container");
  }
  if (/^\.env\.(?:example|sample|template)$/.test(base)) {
    kinds.add("env-template");
  }
  if (
    segments.some((segment) => ["migrations", "migration", "db-migrate", "db-migrations"].includes(segment))
  ) {
    kinds.add("migration");
  }
  if (
    segments.some((segment) => ["adr", "adrs", "architecture", "decisions", "rfcs"].includes(segment)) ||
    /(architecture|architectural|decision|conventions?|design|rfc)/.test(base)
  ) {
    kinds.add("architecture");
  }
  if (segments.some((segment) => ["adr", "adrs", "decisions", "rfcs"].includes(segment))) {
    kinds.add("decision");
  }
  if (/(deploy|deployment|release|rollback|runbook|operations|smoke|infrastructure)/.test(lower)) {
    kinds.add("deployment");
  }
  if (
    /(^|\.)(test|spec)\.(config|setup)\./.test(base) ||
    /^(jest|vitest|playwright|cypress|pytest|phpunit|karma)\./.test(base)
  ) {
    kinds.add("test-config");
  }
  if (base.endsWith(".md") && !kinds.has("adapter") && !kinds.has("readme")) {
    kinds.add("document");
  }
  return [...kinds].sort();
}

function tomlProjectName(text, sections) {
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
    if (sectionMatch) {
      section = sectionMatch[1].toLowerCase();
      continue;
    }
    if (!sections.includes(section)) continue;
    const nameMatch = /^name\s*=\s*["']([^"']+)["']/.exec(line);
    if (nameMatch) return nameMatch[1];
  }
  return null;
}

function parseManifest(source, text, warnings) {
  const base = path.posix.basename(source.path.toLowerCase());
  const fact = { path: source.path, type: manifestNames.get(base), projectName: null };
  try {
    if (base === "package.json") {
      const value = JSON.parse(text);
      fact.projectName = typeof value.name === "string" ? value.name : null;
      fact.private = value.private === true;
      fact.scriptNames =
        value.scripts && typeof value.scripts === "object"
          ? Object.keys(value.scripts).sort()
          : [];
      fact.engines =
        value.engines && typeof value.engines === "object"
          ? Object.fromEntries(
              Object.entries(value.engines)
                .filter(([, requirement]) => typeof requirement === "string")
                .sort(([left], [right]) => left.localeCompare(right)),
            )
          : {};
    } else if (base === "pyproject.toml") {
      fact.projectName = tomlProjectName(text, ["project", "tool.poetry"]);
    } else if (base === "cargo.toml") {
      fact.projectName = tomlProjectName(text, ["package", "workspace.package"]);
    } else if (base === "go.mod") {
      fact.projectName = /^\s*module\s+([^\s]+)\s*$/m.exec(text)?.[1] ?? null;
    } else if (base === "pom.xml") {
      const project = text.replace(/<parent\b[\s\S]*?<\/parent>/, "");
      fact.projectName = /<artifactId>\s*([^<]+)\s*<\/artifactId>/.exec(project)?.[1] ?? null;
    } else if (base === "composer.json") {
      const value = JSON.parse(text);
      fact.projectName = typeof value.name === "string" ? value.name : null;
    }
  } catch (error) {
    warnings.push("could not parse manifest " + source.path + ": " + error.message);
  }
  return fact;
}

function layoutFacts(paths) {
  const topLevelDirectories = new Set();
  const sourceRoots = new Set();
  const testRoots = new Set();
  for (const relative of paths) {
    const segments = normalize(relative).split("/");
    if (segments.length < 2) continue;
    topLevelDirectories.add(segments[0]);
    if (sourceRootNames.has(segments[0].toLowerCase())) sourceRoots.add(segments[0]);
    if (testRootNames.has(segments[0].toLowerCase())) testRoots.add(segments[0]);
  }
  return {
    topLevelDirectories: [...topLevelDirectories].sort(),
    sourceRoots: [...sourceRoots].sort(),
    testRoots: [...testRoots].sort(),
  };
}

function sourcePaths(sources, kind) {
  return sources.filter((source) => source.kinds.includes(kind)).map((source) => source.path);
}

function identityConflicts(manifests) {
  const candidates = manifests
    .filter((manifest) => !manifest.path.includes("/") && manifest.projectName)
    .map((manifest) => ({ source: manifest.path, value: manifest.projectName }));
  const values = new Set(candidates.map((candidate) => candidate.value.toLowerCase()));
  return values.size > 1
    ? [{
        id: "project-identity",
        message: "Root manifests declare different project identities; agent review is required.",
        candidates,
      }]
    : [];
}

async function memoryTargets(repository, sources, warnings) {
  const targets = [];
  for (const spec of memorySpecs) {
    const relative = ".aihaus/memory/project/" + spec.name;
    const file = path.join(repository, ...relative.split("/"));
    await assertPathWithin({ root: repository, candidate: file });
    let status = "missing";
    let currentDigest = null;
    let hasContent = false;
    let hasProvenance = false;
    const info = await lstat(file).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (info?.isFile() && !info.isSymbolicLink() && (info.nlink > 1 || info.size > maximumHashedBytes)) {
      status = "existing";
      if (info.nlink > 1) {
        warnings.push("canonical memory target is hard-linked and was not read: " + relative);
      } else {
        warnings.push("canonical memory target exceeds " + maximumHashedBytes + " bytes and was not read: " + relative);
      }
    } else if (info) {
      const content = await readSafeFile(repository, file, { maxBytes: maximumHashedBytes });
      if (!content) throw new Error("canonical memory target changed during refresh: " + relative);
      currentDigest = digest(content.bytes);
      const text = markdownText(content.bytes);
      status = templateHashes.get(spec.name) === digest(text) ? "template" : "existing";
      hasContent = status === "existing" && hasMemoryContent(text);
      hasProvenance = hasSourceProvenance(text, sources);
    } else {
      warnings.push("canonical memory target is missing: " + relative);
    }
    const candidates = sources
      .filter((source) => source.kinds.some((kind) => spec.kinds.includes(kind)))
      .map((source) => source.path);
    targets.push({
      path: relative,
      status,
      sha256: currentDigest,
      hasContent,
      hasProvenance,
      candidateSources: candidates,
      instruction: spec.instruction,
      provenanceRequired: true,
    });
  }
  return targets;
}

function readinessFor(sources, targets) {
  const authoritativeSources = sources.filter((source) => source.bytes > 0 && source.sha256 && isAuthoritativeSource(source));
  const applicationSources = sources.filter((source) => source.bytes > 0 && source.sha256 && source.kinds.includes("application-source"));
  const evidenceSignals = authoritativeSources.length + applicationSources.length;
  const readyForSynthesis = evidenceSignals > 0;
  const evidenceLevel = evidenceSignals === 0
    ? "insufficient"
    : evidenceSignals === 1 ? "limited" : "sufficient";
  const existingTargets = targets.filter((target) => target.hasContent).length;
  const completeTargets = targets.filter((target) => target.hasContent && target.hasProvenance).length;
  const memoryReadiness = !readyForSynthesis || existingTargets === 0
    ? "uninitialized"
    : completeTargets === targets.length ? "ready" : "partial";
  return {
    readyForSynthesis,
    evidenceLevel,
    memoryReadiness,
    evidence: {
      authoritativeSources: authoritativeSources.map((source) => source.path),
      applicationSourceCount: applicationSources.length,
      applicationSourceExamples: applicationSources.slice(0, 25).map((source) => source.path),
    },
    blockers: readyForSynthesis
      ? []
      : [{
          id: "no-authoritative-project-sources",
          message: "Add a README, PROJECT-BRIEF.md, manifest, or application source before synthesis.",
        }],
  };
}

function memoryGapsFor(packet) {
  if (!packet.readiness.readyForSynthesis) return [];
  return packet.memoryTargets
    .filter((target) => (!target.hasContent || !target.hasProvenance) && target.candidateSources.length > 0)
    .map((target) => ({
      target: target.path,
      status: target.status,
      reason: !target.hasContent ? "missing-memory-content" : "missing-review-provenance",
      candidateSourceCount: target.candidateSources.length,
      candidateExamples: target.candidateSources.slice(0, 3),
      instruction: target.instruction,
    }));
}

// shortcut: bare legacy paths are tokenized and checked against Git/discovery;
// use backticks for paths containing spaces, one source per hash citation.
const pathTokenPattern = /[A-Za-z0-9_.-]+(?:[\\/][A-Za-z0-9_.-]+)*/g;
const provenanceKeywordPattern = /\b(?:review(?:ed|s)?|verified|(?<!\breverted\s+)(?:at\s+)?commit)\b/gi;
const commitTokenPattern = /\b[0-9a-f]{7,40}\b/gi;
const blockSplitPattern = /\n\s*\n|\n(?=\s*(?:[-*+]|\d+\.)\s)/;

function resolveCitedPath(token, knownPaths = null) {
  const unprefixed = token.replace(/^(?:\.\/)+/, "");
  const withoutLine = unprefixed.replace(/:\d+(?:-\d+)?$/, "");
  const withoutTrailingDot = unprefixed.replace(/\.$/, "");
  const withoutTrailingDotAndLine = withoutTrailingDot.replace(/:\d+(?:-\d+)?$/, "");
  const withoutTrailingDots = unprefixed.replace(/\.+$/, "");
  const withoutTrailingDotsAndLine = withoutTrailingDots.replace(/:\d+(?:-\d+)?$/, "");
  const cleaned = withoutLine.replace(/\.+$/, "");
  if (knownPaths) {
    for (const candidate of [
      token,
      unprefixed,
      withoutLine,
      withoutTrailingDot,
      withoutTrailingDotAndLine,
      withoutTrailingDots,
      withoutTrailingDotsAndLine,
      withoutLine.replace(/\.$/, ""),
      cleaned,
    ]) {
      if (knownPaths.has(candidate)) return candidate;
    }
  }
  return normalize(cleaned).replace(/^(?:\.\/)+/, "");
}

function isSafeCitedPath(token) {
  const normalized = normalize(token);
  return Boolean(token) && !token.includes("*") && !token.includes("?") &&
    !path.isAbsolute(token) && !path.win32.isAbsolute(normalized) && !normalized.split("/").includes("..");
}

function citedPaths(text, knownPaths = null) {
  return [...new Set([
    ...[...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]),
    ...(text.replace(/`[^`\n]+`/g, " ").match(pathTokenPattern) ?? []),
  ].map((token) => resolveCitedPath(token, knownPaths)).filter(isSafeCitedPath))];
}

function extractProvenanceTokens(text) {
  const withoutSha256 = text
    .replace(/\r\n?/g, "\n")
    .replace(/\bsha256:\s*[0-9a-f]{64}\b/gi, " ")
    .replace(/\(\s*reverted\b[^)\n]*\)?/gi, " ");
  const tokens = new Set();
  for (const segment of withoutSha256.split(/\n\s*\n|\n(?=\s*(?:#{1,6}\s|(?:[-*+]|\d+\.)\s))/)) {
    for (const match of segment.matchAll(provenanceKeywordPattern)) {
      const clause = segment.slice(match.index, match.index + 160);
      for (const token of clause.match(commitTokenPattern) ?? []) {
        tokens.add(token.toLowerCase());
      }
    }
  }
  return [...tokens];
}

function hasSourceProvenance(text, sources) {
  if (extractProvenanceTokens(text).length === 0 && !/\bsha256:\s*[0-9a-f]{64}\b/i.test(text)) return false;
  const knownPaths = new Set(sources.map((candidate) => candidate.path));
  return citedPaths(text, knownPaths).some((source) => knownPaths.has(source));
}

function primeCommitCache(repository, tokens, cache) {
  const pending = [...new Set(tokens)].filter((token) => !cache.has(token));
  if (pending.length === 0) return;
  const input = pending.map((token) => `${token}^{commit}`).join("\n") + "\n";
  const output = git(repository, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], true, input);
  const lines = output ? output.trimEnd().split(/\r?\n/) : [];
  for (const [index, token] of pending.entries()) {
    const match = /^([0-9a-f]{40}) commit$/i.exec((lines[index] ?? "").trim());
    cache.set(token, match ? match[1].toLowerCase() : null);
  }
}

function citedCommits(repository, text, cache) {
  const tokens = extractProvenanceTokens(text);
  primeCommitCache(repository, tokens, cache);
  return [...new Set(tokens.map((token) => cache.get(token)).filter(Boolean))];
}

function blockDeclaredSources(block, knownPaths) {
  const declared = [...block.matchAll(/\bsource:\s*(?:`([^`]+)`|([^\s(),;]+))/gi)]
    .map((match) => resolveCitedPath(match[1] ?? match[2], knownPaths)).filter(isSafeCitedPath);
  return [...new Set([...citedPaths(block, knownPaths).filter((source) => knownPaths.has(source)), ...declared])]
    .filter((source) => !isInternal(source) && !isSensitive(source));
}

async function topicMemoryFiles(repository, canonicalPaths, warnings) {
  const projectRoot = path.join(repository, ".aihaus", "memory", "project");
  const files = [];
  const visited = new Set();

  async function visit(directory) {
    const info = await assertDirectoryWithin({ root: repository, candidate: directory });
    if (!info) return;
    const identity = `${info.dev}:${info.ino}`;
    if (visited.has(identity)) return;
    visited.add(identity);

    const names = (await readdir(directory)).sort((left, right) => left.localeCompare(right));
    if (!sameFile(info, await assertDirectoryWithin({ root: repository, candidate: directory }))) {
      throw new Error("topic memory directory changed during refresh: " + path.relative(repository, directory));
    }
    for (const name of names) {
      if (name.startsWith(".") || name.toLowerCase() === "readme.md") continue;
      const file = path.join(directory, name);
      const entry = await lstat(file).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!entry || entry.isSymbolicLink()) continue;
      const relative = normalize(path.relative(repository, file));
      await assertPathWithin({ root: projectRoot, candidate: file });
      if (entry.isDirectory()) {
        if (isSensitive(relative + "/probe.md")) continue;
        await visit(file);
        continue;
      }
      if (!entry.isFile() || !name.toLowerCase().endsWith(".md")) continue;
      if (isSensitive(relative)) continue;
      if (canonicalPaths.some((canonical) => samePath(canonical, relative))) continue;

      const reason = entry.nlink > 1 ? "is hard-linked"
        : entry.size > maximumHashedBytes ? "exceeds " + maximumHashedBytes + " bytes" : null;
      if (reason) warnings.push("topic memory page " + reason + " and was not read: " + relative);
      files.push({ relative, file, readable: !reason });
    }
  }

  await visit(projectRoot);
  return files;
}

async function topicMemoryPages(repository, sources, files) {
  const pages = [];
  for (const { relative, file, readable } of files) {
    if (!readable) continue;
    const content = await readSafeFile(repository, file, { maxBytes: maximumHashedBytes });
    if (!content) continue;
    const text = markdownText(content.bytes);
    pages.push({
      target: {
        path: relative,
        hasContent: hasMemoryContent(text),
        hasProvenance: hasSourceProvenance(text, sources),
      },
      text,
    });
  }
  return pages;
}

function reviewedPaths(repository, reviewed) {
  const paths = new Set();
  const allowedTopTrees = [];
  const rootEntries = git(repository, ["ls-tree", "-z", reviewed], true) ?? "";
  for (const record of rootEntries.split("\0")) {
    const separator = record.indexOf("\t");
    if (separator < 0) continue;
    const header = record.slice(0, separator).match(/^[0-7]{6} (tree|blob|commit) [0-9a-f]{40}(?:[0-9a-f]{24})?$/);
    const rawName = record.slice(separator + 1);
    if (!header || !rawName || rawName === "." || rawName === ".." || rawName.includes("/")) continue;
    if (isInternal(rawName) || isSensitive(rawName)) continue;
    if (header[1] === "tree") {
      if (!rawName.includes("\\") && !isSensitive(rawName + "/_")) allowedTopTrees.push(rawName);
    } else {
      paths.add(rawName);
    }
  }

  // Leave room for Git's fixed arguments and Windows quoting.
  const maximumBatchLength = 8000;
  const batches = [];
  let batch = [];
  let batchLength = 0;
  for (const rawName of allowedTopTrees) {
    const selector = ":(literal)" + rawName;
    const selectorLength = selector.length + 3;
    if (batch.length && batchLength + selectorLength > maximumBatchLength) {
      batches.push(batch);
      batch = [];
      batchLength = 0;
    }
    batch.push(selector);
    batchLength += selectorLength;
  }
  if (batch.length) batches.push(batch);

  for (const selectors of batches) {
    for (const relative of gitPaths(repository, ["ls-tree", "-r", "--name-only", "-z", reviewed, "--", ...selectors], true)) {
      if (!isInternal(relative) && !isSensitive(relative)) paths.add(relative);
    }
  }
  return paths;
}

async function sourceExists(repository, relative) {
  if (process.platform === "win32" && relative.includes("\\")) return false;
  const candidate = path.join(repository, ...relative.split("/"));
  try {
    return Boolean(await assertRegularFileWithin({ root: repository, candidate, rejectHardLinks: false }));
  } catch {
    return false;
  }
}

async function staleClaimsFor(repository, packet, topicFiles) {
  const claims = [];
  const commitCache = new Map();
  const reviewCache = new Map();
  const currentSources = new Map(packet.sources.map((source) => [source.path, source]));
  const knownWorkingPaths = new Set(currentSources.keys());
  for (const { path, reason } of packet.excluded ?? []) {
    if (
      (reason === "missing-worktree" || reason === "symbolic-link" || reason === "hard-linked-file") &&
      !isInternal(path) &&
      !isSensitive(path)
    ) {
      knownWorkingPaths.add(path);
    }
  }
  const pages = [];
  const allTokens = [];
  for (const target of packet.memoryTargets) {
    if (target.status !== "existing" || !target.sha256) continue;
    const file = path.join(repository, ...target.path.split("/"));
    const content = await readSafeFile(repository, file, { maxBytes: maximumHashedBytes });
    if (!content) continue;
    const text = markdownText(content.bytes);
    allTokens.push(...extractProvenanceTokens(text));
    pages.push({ target, text });
  }
  for (const page of await topicMemoryPages(repository, packet.sources, topicFiles)) {
    allTokens.push(...extractProvenanceTokens(page.text));
    pages.push(page);
  }
  primeCommitCache(repository, allTokens, commitCache);

  for (const { target, text } of pages) {
    const allPageCommits = citedCommits(repository, text, commitCache);
    const knownPaths = new Set(knownWorkingPaths);
    for (const reviewed of allPageCommits) {
      if (!reviewCache.has(reviewed)) {
        reviewCache.set(reviewed, {
          paths: reviewedPaths(repository, reviewed),
          changed: new Set(gitPaths(repository, ["diff", "--no-renames", "--name-only", "-z", reviewed, ...sourcePathspec], true)),
        });
      }
      for (const source of reviewCache.get(reviewed).paths) knownPaths.add(source);
    }
    const firstSectionIndex = text.search(/^##\s+/m);
    const preambleText = firstSectionIndex < 0 ? text : text.slice(0, firstSectionIndex);
    const preambleBlocks = preambleText.split(blockSplitPattern);
    const blocks = text.split(blockSplitPattern);
    const pageLevelCommits = new Set();
    for (const block of preambleBlocks) {
      if (
        !/^\s*(?:[-*+]|\d+\.)\s/.test(block) &&
        blockDeclaredSources(block, knownPaths).length === 0 &&
        !/\bsource:\s*\S/i.test(block) &&
        !citedPaths(block, knownPaths).some((token) => isSensitive(token) || isInternal(token)) &&
        ![...block.matchAll(/`([^`\n]+)`/g)].some(([, token]) => !/^[0-9a-f]{7,40}$/i.test(token.trim()))
      ) {
        for (const commit of citedCommits(repository, block, commitCache)) pageLevelCommits.add(commit);
      }
    }
    const pageCommits = [...pageLevelCommits];
    const reported = new Set();
    const report = (source, reason, reviewed) => {
      if (reported.has(source)) return;
      reported.add(source);
      claims.push({ page: target.path, ...(source ? { source } : {}), ...(reviewed ? { reviewed } : {}), reason });
    };
    for (const block of blocks) {
      const sources = blockDeclaredSources(block, knownPaths);
      const ownCommits = citedCommits(repository, block, commitCache);
      const reviewedCommits = ownCommits.length ? ownCommits : pageCommits;
      const ambiguous = !ownCommits.length && pageCommits.length > 1;
      const hashes = [...block.matchAll(/\bsha256:\s*([0-9a-f]{64})\b/gi)].map((match) => match[1].toLowerCase());
      for (const source of sources) {
        if (hashes.length) {
          if (hashes.length !== 1 || sources.length !== 1) {
            report(source, "ambiguous-review-provenance");
          } else if (currentSources.get(source)?.sha256 !== hashes[0]) {
            report(source, await sourceExists(repository, source) ? "source-changed-since-review" : "source-missing");
          }
          continue;
        }
        if (!reviewedCommits.length || /\(\s*(?:worktree|untracked)\b/i.test(block)) {
          report(source, "missing-review-provenance");
          continue;
        }
        for (const reviewed of reviewedCommits) {
          const review = reviewCache.get(reviewed);
          if (!review.paths.has(source)) {
            if (!ambiguous) report(source, "source-not-at-review", reviewed);
          }
          else if (review.changed.has(source)) {
            report(source, await sourceExists(repository, source) ? "source-changed-since-review" : "source-missing", reviewed);
          }
        }
        if (ambiguous) report(source, "ambiguous-review-provenance");
      }
    }
    if (target.hasContent && !target.hasProvenance && !reported.size) report(null, "missing-review-provenance");
  }
  return claims;
}

async function discover(repository, taskTracker) {
  const warnings = [];
  const commit = git(repository, ["rev-parse", "--verify", "HEAD"], true)?.trim() || null;
  const branch = git(repository, ["branch", "--show-current"], true)?.trim() || null;
  const tracked = new Set(gitPaths(repository, ["ls-files", "--cached", "-z", ...sourcePathspec]));
  const untracked = new Set(gitPaths(repository, ["ls-files", "--others", "--exclude-standard", "-z", ...sourcePathspec]));
  const changed = commit
    ? new Set(gitPaths(repository, ["diff", "HEAD", "--name-only", "-z", ...sourcePathspec]))
    : new Set();
  const all = [...new Set([...tracked, ...untracked])].sort();
  const safePaths = all.filter((relative) => !isInternal(relative) && !isSensitive(relative));
  const excluded = all
    .filter((relative) => !isInternal(relative) && isSensitive(relative))
    .map((relative) => ({ path: relative, reason: "sensitive-path" }));
  const sources = [];
  const sourceText = new Map();
  const checkedDirectories = new Map([[repository, Promise.resolve()]]);
  const ensureParentWithin = (file) => {
    const dir = path.dirname(file);
    if (!checkedDirectories.has(dir)) {
      checkedDirectories.set(dir, assertPathWithin({ root: repository, candidate: dir, allowRoot: true }));
    }
    return checkedDirectories.get(dir);
  };

  const candidates = [];
  for (const relative of safePaths) {
    if (hostAdapterPaths.has(normalize(relative))) {
      excluded.push({ path: relative, reason: "host-skill-adapter" });
      continue;
    }
    const kinds = classify(relative);
    if (kinds.length > 0) candidates.push({ relative, kinds });
  }

  const batchSize = 64;
  for (let offset = 0; offset < candidates.length; offset += batchSize) {
    const batch = candidates.slice(offset, offset + batchSize);
    const outcomes = await Promise.all(batch.map(async ({ relative, kinds }) => {
      if (process.platform === "win32" && relative.includes("\\")) {
        return { excluded: { path: relative, reason: "missing-worktree" } };
      }
      const file = path.join(repository, ...relative.split("/"));
      await ensureParentWithin(file);
      let info;
      try {
        info = await lstat(file);
      } catch (error) {
        if (error.code === "ENOENT") return { excluded: { path: relative, reason: "missing-worktree" } };
        throw error;
      }
      if (info.isSymbolicLink()) return { excluded: { path: relative, reason: "symbolic-link" } };
      if (!info.isFile()) return null;
      if (info.nlink !== 1) return { excluded: { path: relative, reason: "hard-linked-file" } };
      let sha256 = null;
      let text = null;
      let warning = null;
      if (info.size <= maximumHashedBytes) {
        const content = await readSafeFile(repository, file, { maxBytes: maximumHashedBytes });
        if (!content) return { excluded: { path: relative, reason: "missing-worktree" } };
        text = content.bytes.toString("utf8");
        if (isGeneratedAihausAdapter(relative, text)) {
          return { excluded: { path: relative, reason: "aihaus-managed-adapter" } };
        }
        sha256 = digest(content.bytes);
      } else {
        warning = "source exceeds hash limit and was not read: " + relative;
      }
      return {
        source: {
          path: relative,
          kinds,
          bytes: info.size,
          sha256,
          tracked: tracked.has(relative),
          revision: tracked.has(relative)
            ? !commit || changed.has(relative) ? "worktree" : commit
            : "untracked",
        },
        text,
        warning,
      };
    }));
    for (const outcome of outcomes) {
      if (!outcome) continue;
      if (outcome.excluded) {
        excluded.push(outcome.excluded);
        continue;
      }
      if (outcome.warning) warnings.push(outcome.warning);
      if (outcome.text !== null) sourceText.set(outcome.source.path, outcome.text);
      sources.push(outcome.source);
    }
  }

  sources.sort((left, right) => left.path.localeCompare(right.path));
  excluded.sort((left, right) => left.path.localeCompare(right.path));
  const manifests = sources
    .filter((source) => source.kinds.includes("manifest"))
    .map((source) => parseManifest(source, sourceText.get(source.path) ?? "", warnings));
  const conflicts = identityConflicts(manifests);
  const layout = layoutFacts(safePaths.filter((relative) => !hostAdapterPaths.has(normalize(relative))));
  const targets = await memoryTargets(repository, sources, warnings);
  const topicFiles = await topicMemoryFiles(repository, targets.map(({ path }) => path), warnings);
  const readiness = readinessFor(sources, targets);
  if (!commit) warnings.push("repository has no reviewed Git commit; provenance is worktree-only");
  if (sourcePaths(sources, "adapter").length === 0) {
    warnings.push("no AGENTS.md or CLAUDE.md adapter source was found");
  }
  if (sources.length === 0) warnings.push("no safe bootstrap sources were discovered");
  if (!readiness.readyForSynthesis) {
    warnings.push("insufficient authoritative repository evidence; semantic synthesis must not run");
  }
  if (conflicts.length > 0) warnings.push("discovered evidence contains unresolved conflicts");

  const packet = {
    schema: "aihaus.bootstrap.discovery.v1",
    taskTracker,
    repository: {
      root: repository,
      name: path.basename(repository),
      commit,
      branch,
    },
    safety: {
      networkAccess: false,
      uploaded: false,
      readsSensitivePaths: false,
      writesOutsideRepository: false,
    },
    sources,
    excluded,
    facts: {
      adapters: sourcePaths(sources, "adapter"),
      readmes: sourcePaths(sources, "readme"),
      manifests,
      lockfiles: sourcePaths(sources, "lockfile"),
      ci: sourcePaths(sources, "ci"),
      containers: sourcePaths(sources, "container"),
      migrations: sourcePaths(sources, "migration"),
      architecture: sourcePaths(sources, "architecture"),
      deployment: sourcePaths(sources, "deployment"),
      layout,
    },
    conflicts,
    memoryTargets: targets,
    readiness,
    nextStep: {
      action: readiness.readyForSynthesis
        ? "synthesize-project-memory"
        : "add-authoritative-project-source",
      instruction: ".aihaus/REFRESH.md",
      contract: ".aihaus/contracts/project-bootstrap.md",
      canonicalMemory: ".aihaus/memory/project/",
    },
  };
  return { packet, warnings, topicFiles };
}

async function packetState(repository, packet, mode, warnings) {
  const file = path.join(repository, ...packetRelative.split("/"));
  await assertPathWithin({ root: repository, candidate: file });
  const next = JSON.stringify(packet, null, 2) + "\n";
  if (Buffer.byteLength(next) > maximumPacketBytes) throw new Error("new discovery packet exceeds " + maximumPacketBytes + " bytes");
  let current;
  let replaceLinkedPacket = false;
  try {
    current = await readSafeFile(repository, file, { maxBytes: maximumPacketBytes });
  } catch (error) {
    if (error.code !== "AIHAUS_HARD_LINK" || mode !== "apply") throw error;
    // Keep the legacy apply behavior without reading through the shared inode.
    replaceLinkedPacket = true;
    warnings.push("discovery packet is hard-linked and will be replaced without reading it: " + packetRelative);
  }
  return {
    file,
    next,
    present: replaceLinkedPacket || current !== null,
    same: current?.bytes.toString("utf8") === next,
    digest: digest(next),
  };
}

function baseResult(repository, mode, packet, warnings, state, topicFiles) {
  const preserved = packet.memoryTargets
    .filter((target) => target.status !== "missing")
    .map((target) => target.path)
    .concat(topicFiles.map(({ relative }) => relative));
  if (state.present && state.same) preserved.push(packetRelative);
  return {
    schema: "aihaus.bootstrap.result.v1",
    ok: true,
    repo: repository,
    mode,
    taskTracker: packet.taskTracker,
    commit: packet.repository.commit,
    created: [],
    updated: [],
    preserved,
    skipped: packet.excluded,
    conflicts: packet.conflicts,
    warnings,
    sources: packet.sources,
    readyForSynthesis: packet.readiness.readyForSynthesis,
    evidenceLevel: packet.readiness.evidenceLevel,
    memoryReadiness: packet.readiness.memoryReadiness,
    memory: {
      targets: packet.memoryTargets,
      instruction: packet.nextStep.instruction,
      contract: packet.nextStep.contract,
      readiness: packet.readiness,
    },
    packet: {
      path: packetRelative,
      action: state.present ? state.same ? "unchanged" : "updated" : "created",
      sha256: state.digest,
    },
  };
}

// Replace by rename so a hard link at the packet path never redirects the write.
async function replaceFile(file, content) {
  const mode = await stat(file).then((info) => info.mode & 0o7777, () => null);
  const temporary = path.join(path.dirname(file), "." + path.basename(file) + "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    if (mode !== null) await chmod(temporary, mode);
    await rename(temporary, file);
  } catch (error) {
    if (error.code !== "EEXIST") await rm(temporary, { force: true });
    throw error;
  }
}

async function execute(options) {
  assertNodeRuntime();
  const repository = await repositoryRoot(options.repo);
  const taskTracker = await resolveTaskTracker(repository);
  const manifest = await readInstallationManifest(repository);
  let manifestStatus = manifest.status;
  if (manifest.status === "valid") {
    const version = await readInstalledVersion(repository);
    if (manifest.data.flow_version !== version || manifest.data.tracker_mode !== taskTracker.mode) {
      manifestStatus = "stale";
    }
  }
  const { packet, warnings, topicFiles } = await discover(repository, taskTracker);
  if (manifestStatus !== "valid") {
    warnings.unshift(`installation manifest is ${manifestStatus}: ${manifestPath}; review setup --check`);
  }
  const mode = options.status ? "status" : options.dryRun ? "dry-run" : "apply";
  const state = await packetState(repository, packet, mode, warnings);
  const result = baseResult(repository, mode, packet, warnings, state, topicFiles);
  result.installationManifest = { path: manifestPath, status: manifestStatus };

  if (options.status) {
    result.packet.action = state.present ? state.same ? "unchanged" : "stale" : "missing";
    result.status = {
      taskTracker,
      discoveryInitialized: state.present,
      initialized: state.present && packet.readiness.memoryReadiness === "ready",
      readyForSynthesis: packet.readiness.readyForSynthesis,
      evidenceLevel: packet.readiness.evidenceLevel,
      memoryReadiness: packet.readiness.memoryReadiness,
      stale: state.present ? !state.same : null,
      memoryGaps: memoryGapsFor(packet),
      staleClaims: await staleClaimsFor(repository, packet, topicFiles),
    };
    return result;
  }

  if (options.dryRun) {
    result.packet.action = state.present
      ? state.same ? "unchanged" : "would-update"
      : "would-create";
    result.wouldCreate = state.present ? [] : [packetRelative];
    result.wouldUpdate = state.present && !state.same ? [packetRelative] : [];
    return result;
  }

  if (!state.same) {
    await assertPathWithin({ root: repository, candidate: state.file });
    await mkdir(path.dirname(state.file), { recursive: true });
    await assertPathWithin({ root: repository, candidate: state.file });
    await replaceFile(state.file, state.next);
    if (state.present) result.updated.push(packetRelative);
    else result.created.push(packetRelative);
  }
  return result;
}

function parseArgs(args) {
  const options = {
    repo: process.cwd(),
    dryRun: false,
    status: false,
    json: false,
    help: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--repo") options.repo = args[++index] ?? "";
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--status") options.status = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error("unknown option: " + arg);
  }
  if (!options.repo) throw new Error("--repo requires a path");
  if (options.dryRun && options.status) {
    throw new Error("--dry-run and --status are mutually exclusive");
  }
  return options;
}

function usage() {
  return [
    "Usage:",
    "  node .aihaus/tools/refresh.mjs --repo <git-root> [--json]",
    "  node .aihaus/tools/refresh.mjs --repo <git-root> --dry-run [--json]",
    "  node .aihaus/tools/refresh.mjs --repo <git-root> --status [--json]",
    "",
    "Discovers local repository evidence without network access and writes only",
    packetRelative + ". Read .aihaus/REFRESH.md for the agent synthesis phase.",
  ].join("\n");
}

async function main() {
  let options = { json: false };
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(usage() + "\n");
      return;
    }
    const result = await execute(options);
    if (options.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else if (options.status) {
      const { memoryGaps, staleClaims } = result.status;
      process.stdout.write(
        `packet=${result.packet.action} memory=${result.memoryReadiness}` +
        ` sources=${result.sources.length} conflicts=${result.conflicts.length}` +
        ` warnings=${result.warnings.length} gaps=${memoryGaps.length} staleClaims=${staleClaims.length}\n`,
      );
      for (const [label, items] of [
        ["conflict", result.conflicts.map(({ message, candidates }) =>
          `${message} ${candidates.map(({ source, value }) => `${source}=${JSON.stringify(value)}`).join(", ")}`)],
        ["warning", result.warnings],
        ["gap", memoryGaps.map((item) => `${item.target}: ${item.reason}`)],
        ["stale claim", staleClaims.map((item) => `${item.page}${item.source ? ` (${item.source})` : ""}: ${item.reason}`)],
      ]) {
        for (const item of items.slice(0, 5)) {
          process.stdout.write(`${label}: ${item.replace(/[\r\n]+/g, " ")}\n`);
        }
        if (items.length > 5) process.stdout.write(`+${items.length - 5} more ${label}s\n`);
      }
      process.stdout.write("Details: node .aihaus/tools/refresh.mjs --repo . --status --json\n");
    } else {
      process.stdout.write(
        "aihaus bootstrap " + result.mode + ": " + result.packet.action +
        ", sources=" + result.sources.length +
        ", conflicts=" + result.conflicts.length + "\n",
      );
      if (result.installationManifest.status !== "valid") process.stdout.write("warning: " + result.warnings[0] + "\n");
      process.stdout.write("Next: read " + result.memory.instruction + "\n");
    }
  } catch (error) {
    process.stderr.write(
      JSON.stringify({
        schema: "aihaus.bootstrap.result.v1",
        ok: false,
        error: error.message,
      }) + "\n",
    );
    process.exitCode = 2;
  }
}

await main();
