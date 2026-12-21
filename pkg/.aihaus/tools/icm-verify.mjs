#!/usr/bin/env node

import { opendir, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectOwned } from "./install-manifest.mjs";
import { assertDirectoryWithin, assertFileOrDirectoryWithin, assertRegularFileWithin, readSafeFile } from "./path-safety.mjs";

const roles = ["implementer", "orchestrator", "planner", "researcher", "reviewer", "verifier"];
const rooms = ["bugfix", "feature", "research"];
const maxEntries = 128;
const maxFileBytes = 128 * 1024;
const layerPath = /^(?:MAP\.md$|(?:rooms|roles|guides|contracts)(?:\/|$))/;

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

function references(text) {
  const lines = prose(text.replace(/<!--[\s\S]*?-->/g, (comment) =>
    comment.replace(/[^\r\n]/g, "")));
  const targets = [];
  for (const line of lines) {
    const visible = line.replace(/(\x60+)([^\x60]*?)\1/g, (_, _delimiters, code) => {
      if (/^(?:[^\s<>]+\.md(?:#[^\s]+)?|(?:[^\s<>]*\/)?roles\/?)$/i.test(code) ||
          /^(?:pkg\/)?\.aihaus\/[^\s<>]+$/.test(code) ||
          (/^[^\s<>]+$/.test(code) && layerPath.test(code.replace(/^(?:\.{1,2}\/)+/, "").split("#")[0]))) {
        targets.push({ raw: code, code: true });
      }
      return "";
    });
    for (const [, angle, plain] of visible.matchAll(/(?:\]\(\s*|\]:\s*)(?:<([^>]+)>|([^\s)>]+))/g)) {
      targets.push({ raw: angle ?? plain, link: true });
    }
    const imported = /^\s*@(\S+)\s*$/.exec(visible);
    if (imported) targets.push({ raw: imported[1] });
  }
  return targets;
}

function normativeParagraphs(content) {
  return prose(content.replace(/<!--[\s\S]*?-->/g, "")).join("\n")
    .split(/\n\s*\n|\n(?= {0,3}(?:[-*+]|\d+\.)\s)/)
    .map((block) => block.split("\n").filter((line) => !/^\s*(?:#|[|>])/.test(line)).join(" ")
      .replace(/(?:^|\s)(?:[-*+]|\d+\.)\s+/g, " ").replace(/\s+/g, " ").trim().toLowerCase())
    .filter((block) => block.length >= 120 && block.split(" ").length >= 16);
}

export async function verifyIcm(requestedRoot, { packageLayout = false } = {}) {
  const root = await realpath(requestedRoot);
  const prefix = packageLayout ? "pkg/.aihaus/" : ".aihaus/";
  const errors = [];
  const warnings = [];
  const documents = new Map();
  const graph = new Map();

  async function read(relative, lineLimit, tokenLimit) {
    const file = await readSafeFile(root, path.join(root, relative), { maxBytes: maxFileBytes });
    if (!file) throw new Error("missing file");
    const text = file.bytes.toString("utf8");
    if (file.bytes.includes(0) || !Buffer.from(text).equals(file.bytes)) throw new Error("expected UTF-8 text");
    if (lineLimit && markdownLines(text).length > lineLimit) errors.push(relative + ": exceeds " + lineLimit + " lines");
    if (tokenLimit) {
      const estimated = Math.ceil(text.replace(/\r\n?/g, "\n").length / 4);
      if (estimated > tokenLimit) errors.push(relative + ": exceeds " + tokenLimit + " estimated tokens (" + estimated + ")");
    }
    return text;
  }

  async function list(relative, directoriesOnly = false) {
    const directory = path.join(root, relative);
    if (!(await assertDirectoryWithin({ root, candidate: directory }))) throw new Error("missing directory");
    const names = [];
    let entries = 0;
    for await (const entry of await opendir(directory)) {
      if (++entries > maxEntries) throw new Error("too many entries");
      if (entry.isSymbolicLink()) errors.push(relative + "/" + entry.name + ": refusing symbolic link");
      if (!directoriesOnly || entry.isDirectory()) names.push(entry.name);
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

  async function add(relative, level, lineLimit, tokenLimit) {
    await check(relative, async () => {
      documents.set(relative, { level, content: await read(relative, lineLimit, tokenLimit) });
    });
  }

  const map = prefix + "MAP.md";
  const canonicalRoles = roles.map((role) => prefix + "roles/" + role + ".md");
  const canonicalRooms = rooms.map((room) => prefix + "rooms/" + room + "/CONTEXT.md");
  await add("AGENTS.md", 0, 50, 800);
  await check("CLAUDE.md", async () => {
    const text = await read("CLAUDE.md");
    if (!["@AGENTS.md", "@AGENTS.md\n", "@AGENTS.md\r\n"].includes(text)) throw new Error("must contain only @AGENTS.md");
    documents.set("CLAUDE.md", { level: 0, content: text });
  });
  await add(map, 1, 50);
  for (const [dir, level, lineLimit, tokenLimit] of [
    ["rooms", 1, 80, 450], ["roles", 2], ["guides", 2], ["contracts", 3, 200],
  ]) {
    await check(prefix + dir, async () => {
      const entries = await list(prefix + dir, dir === "rooms");
      if (dir === "roles") {
        for (const name of entries.filter((file) => file.endsWith(".md") && !canonicalRoles.includes(prefix + dir + "/" + file))) {
          warnings.push(prefix + dir + "/" + name + ": local role preserved; managed role checks skipped");
        }
      }
      if (dir === "contracts" && !entries.includes("harness.md")) throw new Error("missing harness.md");
      const files = dir === "roles" ? canonicalRoles
        : dir === "rooms" ? [...new Set([...canonicalRooms, ...entries.map((name) => prefix + dir + "/" + name + "/CONTEXT.md")])]
          : entries.filter((name) => name.endsWith(".md")).map((name) => prefix + dir + "/" + name);
      for (const file of files) await add(file, level, lineLimit, tokenLimit);
    });
  }
  for (const area of projectOwned) {
    const relative = prefix + area.slice(".aihaus/".length);
    await check(relative, () => assertDirectoryWithin({ root, candidate: path.join(root, relative) }));
  }

  async function edge(from, rawTarget, { section, code = false, link = false } = {}) {
    if (!section && /^(?:https?:\/\/|mailto:)/i.test(rawTarget)) return;
    const hash = rawTarget.indexOf("#");
    const file = decodeURIComponent(hash < 0 ? rawTarget : rawTarget.slice(0, hash));
    const fragment = hash < 0 ? "" : rawTarget.slice(hash + 1);
    if (/[\\:\u0000-\u001f]/.test(file) || file.startsWith("/")) throw new Error("unsafe target " + rawTarget);
    const explicitIcm = file.startsWith(".aihaus/") || file.startsWith("pkg/.aihaus/");
    const fromIcm = from.startsWith(prefix);
    const fromDirectory = explicitIcm ? "" : path.posix.dirname(from);
    const local = file ? path.posix.normalize(path.posix.join(fromDirectory, file)).replace(/\/$/, "") : from;
    // Prefer a document-relative route. Managed documents can also name a layer from the ICM root.
    const resolved = fromIcm && layerPath.test(file) && !documents.has(local)
      ? path.posix.normalize(prefix + file).replace(/\/$/, "") : local;
    const target = packageLayout && (resolved === ".aihaus" || resolved.startsWith(".aihaus/"))
      ? "pkg/" + resolved : resolved;
    if (target === ".." || target.startsWith("../") || (from === "AGENTS.md" && file.split("/").includes(".."))) {
      throw new Error("target escapes root: " + rawTarget);
    }
    const source = documents.get(from);
    const destination = documents.get(target);
    const history = target.startsWith(prefix + "history/");
    const roleDirectory = from === map && target === prefix + "roles";
    const boundaryTarget = process.platform === "win32" ? target.toLowerCase() : target;
    const projectArea = projectOwned.some((area) => boundaryTarget === prefix + area.slice(".aihaus/".length) ||
      boundaryTarget.startsWith(prefix + area.slice(".aihaus/".length) + "/"));
    if (projectArea) throw new Error("project-owned area cannot be an ICM dependency: " + target);
    if (from === "AGENTS.md" && boundaryTarget !== prefix.slice(0, -1) && !boundaryTarget.startsWith(prefix) && !destination) {
      const inspect = link ? assertFileOrDirectoryWithin : assertRegularFileWithin;
      if (!(await inspect({ root, candidate: path.join(root, target) }))) {
        throw new Error("missing project target " + target);
      }
      return;
    }
    if (!destination && !roleDirectory) {
      if (history) {
        if (section) throw new Error("historical output cannot be a role input: " + target);
        if (!(await assertRegularFileWithin({ root, candidate: path.join(root, target) }))) {
          throw new Error("missing historical target " + target);
        }
      } else {
        // A code span can name a tool, data file or catalog label without making it an instruction route.
        // Explicit links, role inputs and paths in the instruction layers still require real targets.
        const layerEntry = /^(?:MAP\.md|(?:rooms|roles|guides|contracts)\/[^/]+(?:\/CONTEXT\.md)?)$/;
        const layered = (target.startsWith(prefix) && layerEntry.test(target.slice(prefix.length))) ||
          ((fromIcm || explicitIcm) &&
            layerPath.test(file.replace(/^(?:(?:\.{1,2}\/)+|(?:pkg\/)?\.aihaus\/)/, "")));
        const catalogLabel = ["REFRESH.md", "conventions.md", "procedures.md"].includes(file);
        if (code && (catalogLabel || !layered)) return;
        throw new Error("unknown ICM target " + target);
      }
    }
    if (section && destination?.level !== 3) throw new Error("role input must reference a contract: " + target);
    const heading = section?.replace(/^#/, "") || decodeURIComponent(fragment);
    if (heading) {
      if (!destination) throw new Error("historical output cannot supply a heading or anchor: " + target);
      const matches = sections(destination.content).filter(({ title }) => title === heading || slug(title) === heading);
      if (matches.length !== 1) throw new Error("missing or ambiguous heading " + heading + " in " + target);
    }
    if (!file) {
      if (!heading) throw new Error("empty ICM target");
      return;
    }
    // A bare peer contract filename in L3 cites the source of a rule without routing the reader upward.
    if (code && source.level === 3 && destination?.level === 3 && !file.includes("/") && !fragment) return;
    const targets = graph.get(from) ?? new Set();
    targets.add(target);
    graph.set(from, targets);
    const next = history ? 4 : roleDirectory ? 2 : destination.level;
    const mapToRoom = from === map && target.startsWith(prefix + "rooms/");
    const claudeToAgents = from === "CLAUDE.md" && target === "AGENTS.md";
    if (!mapToRoom && !claudeToAgents &&
        !(source.level < 3 && (next === source.level + 1 || (source.level === 2 && next === 4)))) {
      throw new Error((next <= source.level ? "DAG return" : "DAG jump") + " L" + source.level + " -> L" + next + ": " + target);
    }
  }

  for (const [relative, { content }] of documents) {
    for (const { raw, code, link } of references(content)) await check(relative, () => edge(relative, raw, { code, link }));
    if (!canonicalRoles.includes(relative)) continue;
    await check(relative, async () => {
      const headings = sections(content).filter(({ level }) => level === 2).map(({ title }) => title);
      const required = ["Inputs", "Process", "Outputs"];
      if (required.some((title, i) => headings.indexOf(title) !== i || headings.lastIndexOf(title) !== i)) {
        throw new Error("expected unique ordered ## Inputs, ## Process and ## Outputs headings");
      }
      table(content, "Outputs", "Artifact|Location|Format");
      for (const [, file, heading] of table(content, "Inputs", "Source|File|Section|Why")) {
        await check(relative, () => edge(relative, file.replace(/^\x60|\x60$/g, ""),
          { section: heading.replace(/^\x60|\x60$/g, "") }));
      }
    });
  }

  function requireRoute(from, targets, label) {
    if (!targets.some((target) => graph.get(from)?.has(target))) {
      errors.push(from + ": Cold Walk missing route to " + label);
    }
  }
  requireRoute("CLAUDE.md", ["AGENTS.md"], "AGENTS.md");
  requireRoute("AGENTS.md", [map], map);
  for (const room of canonicalRooms) requireRoute(map, [room], room);
  requireRoute(map, [prefix + "roles", ...canonicalRoles], prefix + "roles/");
  for (const room of [...documents.keys()].filter((name) => name.startsWith(prefix + "rooms/"))) {
    requireRoute(room, canonicalRoles, "a managed L2 role");
  }

  const paragraphs = new Map();
  for (const [file, { level, content }] of documents) {
    if (level === 2) continue;
    for (const paragraph of new Set(normativeParagraphs(content))) {
      const matches = paragraphs.get(paragraph) ?? [];
      for (const prior of matches) {
        if (level === 3 || prior.level === 3) {
          errors.push("duplicate normative paragraph: " + prior.file + " and " + file);
        }
      }
      matches.push({ file, level });
      paragraphs.set(paragraph, matches);
    }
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
  return { ok: errors.length === 0, checked: [...documents.keys()], errors, warnings };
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
