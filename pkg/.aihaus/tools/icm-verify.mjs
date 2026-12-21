#!/usr/bin/env node

import { opendir, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectOwned } from "./install-manifest.mjs";
import { assertDirectoryWithin, assertRegularFileWithin, readSafeFile } from "./path-safety.mjs";

const roles = ["implementer", "orchestrator", "planner", "researcher", "reviewer", "verifier"];
const maxEntries = 128;
const maxFileBytes = 128 * 1024;

export function markdownLines(text) {
  return text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
}

function prose(text) {
  let fence;
  return markdownLines(text).filter((line) => {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined;
      }
      return false;
    }
    if (marker) {
      fence = marker[1];
      return false;
    }
    return true;
  });
}

function sections(text) {
  return prose(text).flatMap((line, index) => {
    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    return heading ? [{ level: heading[1].length, title: heading[2], index }] : [];
  });
}

function slug(title) {
  return title.toLowerCase().replace(/[^\p{Letter}\p{Number} _-]/gu, "").replaceAll(" ", "-");
}

function table(text, section, columns) {
  const lines = prose(text);
  const headings = sections(text).filter(({ level }) => level <= 2);
  const index = headings.findIndex(({ level, title }) => level === 2 && title === section);
  const body = lines.slice(headings[index].index + 1, headings[index + 1]?.index).filter((line) => line.trim());
  const cells = (line = "") => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
  if (cells(body[0]).join("|") !== columns ||
      cells(body[1]).length !== columns.split("|").length ||
      !cells(body[1]).every((cell) => /^:?-{3,}:?$/.test(cell))) {
    throw new Error("expected " + columns + " table under " + section);
  }
  const end = body.findIndex((line, i) => i >= 2 && !line.startsWith("|"));
  const rows = body.slice(2, end === -1 ? body.length : end).map(cells);
  if (!rows.length || rows.some((row) => row.length !== columns.split("|").length || row.some((cell) => !cell))) {
    throw new Error("invalid or empty " + section + " rows");
  }
  return rows;
}

function inlineTargets(text) {
  const lines = prose(text.replace(/<!--[\s\S]*?-->/g, (comment) =>
    comment.replace(/[^\r\n]/g, "")));
  const targets = [];
  for (const line of lines) {
    const visible = line.replace(/\x60+[^\x60]*\x60+/g, "");
    for (const [, inline, reference] of visible.matchAll(/(?:\]\(\s*<?([^\s)>]+)>?|\]:\s*<?([^\s>]+)>?)/g)) {
      targets.push(inline ?? reference);
    }
    const imported = /^\s*@(\S+)\s*$/.exec(visible);
    if (imported) targets.push(imported[1]);
  }
  return targets;
}

export async function verifyIcm(requestedRoot, { packageLayout = false } = {}) {
  const root = await realpath(requestedRoot);
  const prefix = packageLayout ? "pkg/.aihaus/" : ".aihaus/";
  const errors = [];
  const documents = new Map();
  const graph = new Map();

  async function read(relative, limit, optional = false) {
    const file = await readSafeFile(root, path.join(root, relative), { maxBytes: maxFileBytes });
    if (!file && optional) return null;
    if (!file) throw new Error("missing file");
    const text = file.bytes.toString("utf8");
    if (file.bytes.includes(0) || !Buffer.from(text).equals(file.bytes)) throw new Error("expected UTF-8 text");
    if (limit && markdownLines(text).length > limit) errors.push(relative + ": exceeds " + limit + " lines");
    return text;
  }

  async function list(relative) {
    const directory = path.join(root, relative);
    if (!(await assertDirectoryWithin({ root, candidate: directory }))) throw new Error("missing directory");
    const names = [];
    for await (const entry of await opendir(directory)) {
      if (names.length >= maxEntries) throw new Error("too many entries");
      if (entry.isSymbolicLink()) errors.push(relative + "/" + entry.name + ": refusing symbolic link");
      names.push(entry.name);
    }
    return names.sort();
  }

  async function check(relative, operation) {
    try {
      await operation();
    } catch (error) {
      errors.push(relative + ": " + error.message);
    }
  }

  async function add(relative, level, limit, optional) {
    await check(relative, async () => {
      const content = await read(relative, limit, optional);
      if (content !== null) documents.set(relative, { level, content });
    });
  }

  await add("AGENTS.md", 0, 50);
  await check("CLAUDE.md", async () => {
    const text = await read("CLAUDE.md", 1, true);
    if (text !== null && markdownLines(text)[0] !== "@AGENTS.md") {
      throw new Error("must contain only @AGENTS.md");
    }
  });
  await add(prefix + "MAP.md", 1, 50);
  for (const [dir, level, limit] of [["rooms", 1, 80], ["roles", 2], ["guides", 2], ["contracts", 3, 200]]) {
    await check(prefix + dir, async () => {
      const entries = await list(prefix + dir);
      if (dir === "roles" && entries.filter((name) => name.endsWith(".md")).length !== roles.length) {
        errors.push(prefix + "roles: expected six role documents");
      }
      if (dir === "rooms" && entries.length === 0) throw new Error("no rooms");
      if (dir === "contracts" && !entries.includes("harness.md")) throw new Error("missing harness.md");
      const files = dir === "roles" ? roles.map((role) => role + ".md")
        : dir === "rooms" ? entries.map((name) => name + "/CONTEXT.md")
          : entries.filter((name) => name.endsWith(".md"));
      for (const file of files) await add(prefix + dir + "/" + file, level, limit);
    });
  }
  for (const area of projectOwned) {
    const relative = prefix + area.slice(".aihaus/".length);
    await check(relative, () => assertDirectoryWithin({ root, candidate: path.join(root, relative) }));
  }

  async function edge(from, rawTarget, requiredSection = null, repoRelative = false) {
    if (!repoRelative && /^https?:\/\//i.test(rawTarget)) return;
    const [encoded, fragment = ""] = rawTarget.split("#");
    const file = decodeURIComponent(encoded);
    if (/[\\:\u0000-\u001f]/.test(file) || file.startsWith("/")) throw new Error("unsafe target " + rawTarget);
    const resolved = file ? path.posix.normalize(path.posix.join(repoRelative ? "" : path.posix.dirname(from), file)) : from;
    const target = packageLayout && repoRelative && resolved.startsWith(".aihaus/") ? "pkg/" + resolved : resolved;
    if (target === ".." || target.startsWith("../")) throw new Error("target escapes root: " + rawTarget);
    if (from === "AGENTS.md" && /^\.claude\/aihaus-flow-legacy\/(before|after)\.md$/.test(target)) {
      if (!(await assertRegularFileWithin({ root, candidate: path.join(root, target) }))) {
        throw new Error("missing project instruction import " + target);
      }
      return;
    }
    const source = documents.get(from);
    const destination = documents.get(target);
    const history = target.startsWith(prefix + "history/");
    if (projectOwned.some((area) => (".aihaus/" + target.slice(prefix.length) + "/").startsWith(area + "/")) &&
        target.startsWith(prefix)) throw new Error("project-owned area cannot be an ICM dependency: " + target);
    if (!destination) {
      if (!history) throw new Error("unknown ICM target " + target);
      if (!(await assertRegularFileWithin({ root, candidate: path.join(root, target) }))) {
        throw new Error("missing historical target " + target);
      }
    }
    const heading = requiredSection?.replace(/^#/, "") || decodeURIComponent(fragment);
    if (heading) {
      if (!destination) throw new Error("historical output cannot supply a heading or anchor: " + target);
      const matches = sections(destination.content).filter(({ title }) => title === heading || slug(title) === heading);
      if (matches.length !== 1) throw new Error("missing or ambiguous heading " + heading + " in " + target);
    }
    if (!file) {
      if (!heading) throw new Error("empty ICM target");
      return;
    }
    const targets = graph.get(from) ?? new Set();
    targets.add(target);
    graph.set(from, targets);
    const next = history ? 4 : destination.level;
    const mapToRoom = from === prefix + "MAP.md" && target.startsWith(prefix + "rooms/");
    if (requiredSection && history) throw new Error("historical output cannot be a role input: " + target);
    if (!mapToRoom && !(source.level < 3 && (next === source.level + 1 || (source.level === 2 && next === 4)))) {
      throw new Error((next <= source.level ? "DAG return" : "DAG jump") + " L" + source.level + " -> L" + next + ": " + target);
    }
  }

  for (const [relative, { content }] of documents) {
    for (const target of inlineTargets(content)) await check(relative, () => edge(relative, target));
    if (!relative.startsWith(prefix + "roles/")) continue;
    await check(relative, async () => {
      const headings = sections(content).filter(({ level }) => level === 2).map(({ title }) => title);
      const required = ["Inputs", "Process", "Outputs"];
      if (required.some((title, i) => headings.indexOf(title) !== i || headings.lastIndexOf(title) !== i)) {
        throw new Error("expected unique ordered ## Inputs, ## Process and ## Outputs headings");
      }
      table(content, "Outputs", "Artifact|Location|Format");
      for (const [, file, heading] of table(content, "Inputs", "Source|File|Section|Why")) {
        await check(relative, () => edge(relative, file.replace(/^\x60|\x60$/g, ""), heading.replace(/^\x60|\x60$/g, ""), true));
      }
    });
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(node) {
    if (visiting.has(node)) {
      errors.push("DAG cycle: " + [...visiting, node].join(" -> "));
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    for (const target of graph.get(node) ?? []) visit(target);
    visiting.delete(node);
    visited.add(node);
  }
  for (const node of graph.keys()) visit(node);
  return { ok: errors.length === 0, checked: [...documents.keys()], errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    const packageLayout = args.includes("--package");
    const positional = args.filter((arg) => arg !== "--package" && arg !== "--json");
    if (positional.length > 0 && (positional.length !== 2 || positional[0] !== "--repo")) {
      throw new Error("usage: icm-verify.mjs [--repo <root>] [--package] [--json]");
    }
    const result = await verifyIcm(positional[1] ?? process.cwd(), { packageLayout });
    process.stdout.write(JSON.stringify(result) + "\n");
    if (!result.ok) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(JSON.stringify({ ok: false, errors: [error.message] }) + "\n");
    process.exitCode = 2;
  }
}
