#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants, realpathSync } from "node:fs";
import { access, chmod, mkdir, open, readdir, realpath, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  assertDirectoryWithin, assertPathWithin, assertRegularFileWithin, readFileSnapshot, readSafeFile, sameFile, withSafeFile,
} from "./path-safety.mjs";
import { validateEvidenceDocument } from "./evidence-validate.mjs";
import { resolveTaskTracker } from "./tracker-config.mjs";

export async function hasExternalTaskAuthority(repo) {
  return (await resolveTaskTracker(repo)).mode === "external";
}

const usage = [
  "Usage: node .aihaus/tools/task.mjs <command> [--json]",
  "Help: --help or -h as the only argument.",
  "  create --title <title> --room <room> [--external-id <id>]",
  "  log --title <title> --text <text> [--room <room>]",
  "  move <task-id> <backlog|todo|doing|review|done>",
  "  question <task-id> --text <question>",
  "  answer <task-id> --question <question-id> --text <answer> --draft-rule <rule>",
  "  list (default)",
].join("\n");

export const statuses = ["backlog", "todo", "doing", "review", "done"];

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function gitRoot() {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("run task.mjs inside a git repository");
  return result.stdout.trim();
}

function slug(value) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return normalized || "task";
}

function dateStamp(now = new Date()) {
  return now.toISOString().slice(2, 10).replaceAll("-", "");
}

async function taskBoard(repo, { allowMissing = false } = {}) {
  const board = path.join(repo, ".aihaus", "memory", "kanban");
  const info = await assertDirectoryWithin({ root: repo, candidate: board });
  if (!info) {
    if (allowMissing) return null;
    throw new Error("aihaus file kanban is not installed");
  }
  for (const status of statuses) await statusDirectory(repo, board, status);
  return { repo, board };
}

async function roomExists(repo, room) {
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(room) || /\s/u.test(room) || room.includes("..")) {
    return false;
  }
  const rooms = path.join(repo, ".aihaus", "rooms");
  const context = path.join(rooms, room, "CONTEXT.md");
  const info = await assertRegularFileWithin({ root: repo, candidate: context });
  await assertPathWithin({ root: rooms, candidate: context });
  return Boolean(info);
}

async function statusDirectory(repo, board, status) {
  const directory = path.join(board, status);
  await assertPathWithin({ root: board, candidate: directory });
  const info = await assertDirectoryWithin({ root: repo, candidate: directory });
  return { directory, exists: Boolean(info) };
}

const taskOriginsPath = ".aihaus/state/task-origins.json";
const maxOriginsBytes = 256 * 1024;
const maxLinkedCardBytes = 1024 * 1024;
const exclusiveWrite = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);

async function readTaskOrigins(repo) {
  const file = await readSafeFile(repo, path.join(repo, taskOriginsPath), { maxBytes: maxOriginsBytes });
  if (!file) return {};
  const origins = JSON.parse(file.bytes.toString("utf8"));
  if (!origins || typeof origins !== "object" || Array.isArray(origins)) throw new Error("invalid " + taskOriginsPath);
  return origins;
}

function hasTaskOrigin(origins, id, info) {
  return Object.hasOwn(origins, id) &&
    origins[id]?.dev === String(info.dev) && origins[id]?.ino === String(info.ino);
}

async function saveTaskOrigins(repo, file, origins) {
  const text = JSON.stringify(origins) + "\n";
  if (Buffer.byteLength(text) > maxOriginsBytes) throw new Error(taskOriginsPath + " exceeds " + maxOriginsBytes + " bytes");
  await assertRegularFileWithin({ root: repo, candidate: file });
  await replaceFile(file, text, 0o600);
}

async function withTaskOrigins(repo, update) {
  const file = path.join(repo, taskOriginsPath);
  const directory = path.dirname(file);
  const lock = file + ".lock";
  await assertDirectoryWithin({ root: repo, candidate: directory });
  await mkdir(directory, { recursive: true });
  // Serialize read-modify-write of the shared origin registry.
  for (let attempt = 0; ; attempt++) {
    await assertDirectoryWithin({ root: repo, candidate: directory });
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (attempt === 80) throw new Error("task origins are locked; retry after the current update");
      await setTimeout(50);
    }
  }
  const lockInfo = await assertDirectoryWithin({ root: repo, candidate: lock });
  if (!lockInfo) throw new Error("task origins lock disappeared");
  let completed = false;
  try {
    const result = await update(file);
    completed = true;
    return result;
  } finally {
    try {
      const current = await assertDirectoryWithin({ root: repo, candidate: lock });
      if (!sameFile(lockInfo, current)) throw new Error("task origins lock changed during the update");
      await rmdir(lock);
    } catch (error) {
      if (completed) process.stderr.write(JSON.stringify({ warning: "task origins lock cleanup failed: " + error.message }) + "\n");
    }
  }
}

async function createTask(repo, { title, room, externalId }) {
  const taskLocation = await taskBoard(repo);
  const { board } = taskLocation;
  if (!title) throw new Error("create requires --title");
  const normalizedTitle = oneLine(title, "--title");
  if (!room || !(await roomExists(repo, room))) throw new Error(`unknown room: ${room || "(missing)"}`);
  const normalizedExternalId = externalId == null ? null : oneLine(externalId, "--external-id");
  if (normalizedExternalId) {
    const duplicate = (await tasks(taskLocation)).find(
      (task) => task.external_id?.toLowerCase() === normalizedExternalId.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(
        `external task already exists: ${normalizedExternalId} (${duplicate.id}, ${duplicate.status})`,
      );
    }
  }
  const id = `T-${dateStamp()}-${randomBytes(3).toString("hex")}-${slug(normalizedTitle)}`;
  const { directory } = await statusDirectory(repo, board, "backlog");
  const destination = path.join(directory, `${id}.md`);
  await assertPathWithin({ root: board, candidate: destination });
  await mkdir(path.dirname(destination), { recursive: true });
  const created = new Date().toISOString();
  const externalIdField = normalizedExternalId
    ? `external_id: ${JSON.stringify(normalizedExternalId)}\n`
    : "";
  const body = `---\nid: ${id}\nroom: ${room}\n${externalIdField}created: ${created}\n---\n\n# Goal\n\n${normalizedTitle}\n\n## Acceptance\n\n- [ ] Define executable acceptance evidence.\n\n## Context\n\n## Owned files\n\n## Business-rule gaps\n\n## Log\n\n## Evidence\n`;
  await withTaskOrigins(repo, async (stateFile) => {
    const origins = await readTaskOrigins(repo);
    await assertRegularFileWithin({ root: repo, candidate: destination });
    const handle = await open(destination, exclusiveWrite, 0o666);
    let info;
    try {
      try {
        info = await handle.stat({ bigint: true });
        await handle.writeFile(body, "utf8");
      } finally {
        await handle.close();
      }
      origins[id] = { dev: String(info.dev), ino: String(info.ino) };
      await saveTaskOrigins(repo, stateFile, origins);
    } catch (error) {
      const current = await assertRegularFileWithin({ root: repo, candidate: destination }).catch(() => null);
      if (info && sameFile(info, current)) await unlink(destination).catch(() => {});
      throw error;
    }
  });
  return {
    ok: true,
    id,
    ...(normalizedExternalId ? { external_id: normalizedExternalId } : {}),
    status: "backlog",
    file: path.relative(repo, destination),
  };
}

async function logTask(repo, { title, text, room }) {
  const { board } = await taskBoard(repo);
  if (!title) throw new Error("log requires --title");
  const normalizedTitle = oneLine(title, "--title");
  const normalizedText = oneLine(text, "--text");
  if (!room || !(await roomExists(repo, room))) throw new Error(`unknown room: ${room || "(missing)"}`);
  const id = `T-${dateStamp()}-${randomBytes(3).toString("hex")}-${slug(normalizedTitle)}`;
  const { directory } = await statusDirectory(repo, board, "done");
  const destination = path.join(directory, `${id}.md`);
  await assertPathWithin({ root: board, candidate: destination });
  await mkdir(path.dirname(destination), { recursive: true });
  const created = new Date().toISOString();
  const body = `---\nid: ${id}\nroom: ${room}\ncreated: ${created}\n---\n\n# Goal\n\n${normalizedTitle}\n\n## Log\n\n- ${created} quick path: ${normalizedText}\n\n## Evidence\n\nQuick path record; no acceptance criteria or evidence document.\n`;
  await writeFile(destination, body, { encoding: "utf8", flag: "wx" });
  return { ok: true, id, status: "done", file: path.relative(repo, destination) };
}

function frontmatterField(front, field) {
  return front.match(new RegExp(`^${field}:[ \\t]*(.+)$`, "m"))?.[1]?.trim() || null;
}

function frontmatterString(front, field) {
  const raw = frontmatterField(front, field);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : raw;
  } catch {
    return raw;
  }
}

async function isCreatedCard(repo, front, body, fileId) {
  const room = frontmatterField(front, "room");
  const created = frontmatterField(front, "created");
  if (front.match(/^(?:id|room|created):/gm)?.length !== 3 ||
      frontmatterField(front, "id") !== fileId || !room ||
      !created || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(created) ||
      !/^# Goal[ \t]*\r?$/m.test(body) || !/^## Acceptance[ \t]*\r?$/m.test(body)) {
    return false;
  }
  const date = new Date(created);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== created.slice(0, 19)) return false;
  return roomExists(repo, room).catch(() => false);
}

function readCardForReplacement(repo, file, id) {
  return withSafeFile(repo, file, { rejectHardLinks: false }, async (handle, info) => {
    if (info.nlink === 1n) return { bytes: await handle.readFile(), info };
    const relative = path.relative(repo, file);
    const origins = await readTaskOrigins(repo).catch(() => ({}));
    if (!hasTaskOrigin(origins, id, info)) throw new Error("refusing hard-linked file: " + relative);
    if (info.size > maxLinkedCardBytes) throw new Error("file exceeds " + maxLinkedCardBytes + " bytes: " + relative);
    const bytes = await readFileSnapshot(handle, Number(info.size), relative);
    return { bytes, info };
  });
}

async function tasks({ repo, board }, { linkedTaskId } = {}) {
  const result = [];
  for (const status of statuses) {
    const { directory, exists: present } = await statusDirectory(repo, board, status);
    if (!present) continue;
    const files = await readdir(directory).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const file of files) {
      if (!file.endsWith(".md")) continue;
      const full = path.join(directory, file);
      const fileId = path.basename(file, ".md");
      const card = fileId === linkedTaskId
        ? await readCardForReplacement(repo, full, linkedTaskId)
        : await readSafeFile(repo, full);
      if (!card) continue;
      const content = card.bytes.toString("utf8");
      const header = content.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
      const front = header?.[1] ?? "";
      if (card.info.nlink > 1n &&
          !(header && await isCreatedCard(repo, front, content.slice(header[0].length), fileId))) {
        throw new Error("refusing hard-linked file: " + path.relative(repo, full));
      }
      const id = frontmatterField(front, "id") || fileId;
      const room = frontmatterField(front, "room");
      const externalId = frontmatterString(front, "external_id");
      const title = content.match(/^# Goal\s*\r?\n\s*\r?\n([^\r\n]+)/m)?.[1]?.trim() || id;
      result.push({
        id,
        title,
        room,
        ...(externalId ? { external_id: externalId } : {}),
        status,
        file: path.relative(repo, full),
        ...(linkedTaskId === id || linkedTaskId === fileId ? { content, info: card.info } : {}),
      });
    }
  }
  return result.sort((left, right) => left.id.localeCompare(right.id));
}

async function locateTask(repo, id, { replaceLinkedCard = false } = {}) {
  if (!id) throw new Error("task ID is required");
  const taskLocation = await taskBoard(repo);
  const { board } = taskLocation;
  // Legacy question/answer replace the named card atomically, leaving its other hard link intact.
  // See tests/contracts/task-tool.test.mjs (question and answer replace hard-linked task files).
  const linkedTaskId = replaceLinkedCard ? id : undefined;
  const matches = (await tasks(taskLocation, { linkedTaskId }))
    .filter((task) => task.id === id || path.basename(task.file, ".md") === id);
  if (matches.length !== 1) throw new Error(`expected exactly one task for ${id}; found ${matches.length}`);
  const file = path.join(repo, matches[0].file);
  await assertPathWithin({ root: board, candidate: file });
  const { content, info, ...task } = matches[0];
  return { board, file, task, content, info };
}

async function readCard(repo, file) {
  const card = await readSafeFile(repo, file);
  if (!card) throw new Error("task file is missing: " + path.relative(repo, file));
  return card.bytes.toString("utf8");
}

async function moveTask(repo, id, status) {
  if (!id) throw new Error("move requires a task ID");
  if (!statuses.includes(status)) throw new Error(`invalid status: ${status}`);
  const { board, file: source, task } = await locateTask(repo, id);
  const { directory } = await statusDirectory(repo, board, status);
  const destination = path.join(directory, path.basename(source));
  await assertRegularFileWithin({ root: repo, candidate: source });
  await assertPathWithin({ root: board, candidate: destination });
  if (await exists(destination)) throw new Error(`destination already exists: ${path.relative(repo, destination)}`);
  if (statuses.indexOf(status) > statuses.indexOf(task.status)) {
    const content = await readCard(repo, source);
    validateTransition(content, status);
    if (status === "done") await validateCompletion(content, repo);
  }
  await mkdir(path.dirname(destination), { recursive: true });
  await rename(source, destination);
  return { ok: true, id: task.id, from: task.status, status, file: path.relative(repo, destination) };
}

function section(content, heading) {
  const marker = content.match(new RegExp(`^## ${heading}[ \\t]*\\r?$`, "m"));
  if (!marker) return "";
  const body = content.slice(marker.index + marker[0].length).replace(/^\s*\r?\n/, "");
  const end = body.search(/^## /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
}

function validateTransition(content, status) {
  const missing = [];
  const acceptance = section(content, "Acceptance");
  const ownedFiles = section(content, "Owned files");
  if (!acceptance || acceptance.includes("- [ ] Define executable acceptance evidence.")) {
    missing.push("Acceptance");
  }
  if (!ownedFiles) missing.push("Owned files");
  if (status === "doing" && !section(content, "Context") && !section(content, "Log")) {
    missing.push("Context or Log");
  }
  if (["review", "done"].includes(status)) {
    if (!section(content, "Log")) missing.push("Log");
    if (!section(content, "Evidence")) missing.push("Evidence");
  }
  if (missing.length) throw new Error(`task is not ready for ${status}; fill: ${missing.join(", ")}`);
}

async function validateCompletion(content, repo) {
  const lines = section(content, "Acceptance").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const criteria = lines.map((line) => line.match(/^-\s+\[x\]\s+(.+)$/i)?.[1]?.trim());
  if (!criteria.length || criteria.some((criterion) => !criterion) || new Set(criteria).size !== criteria.length) {
    throw new Error("done requires unique checked Acceptance items: - [x] criterion");
  }
  const questions = section(content, "Business-rule gaps").split(/^### /m).slice(1);
  for (const question of questions) {
    const answer = question.match(/^Answer:[ \t]*(.*)$/m)?.[1]?.trim();
    const draftRule = question.match(/^Draft rule:[ \t]*(.*)$/m)?.[1]?.trim();
    if ([answer, draftRule].some((value) => !value || value.toLowerCase() === "pending")) {
      throw new Error("done requires resolved Business-rule gaps with answers and draft rules");
    }
  }
  const artifacts = [...section(content, "Evidence").matchAll(/^Artifact:[ \t]*(.+)$/gm)];
  if (artifacts.length !== 1) throw new Error("done requires one Artifact: <repository-relative.json> in Evidence");
  const artifact = artifacts[0][1].trim();
  if (path.isAbsolute(artifact)) throw new Error("Evidence Artifact must be repository-relative");
  const candidate = path.join(repo, artifact);
  await assertPathWithin({ root: repo, candidate });
  const evidence = await readSafeFile(repo, candidate, { maxBytes: 16 * 1024 * 1024 });
  if (!evidence) throw new Error("Evidence Artifact is missing: " + artifact);
  const document = JSON.parse(evidence.bytes.toString("utf8").replace(/^\uFEFF/, ""));
  const validation = validateEvidenceDocument(document);
  if (!validation.ok) throw new Error(`invalid completion evidence: ${validation.errors.join(", ")}`);
  if (document.verdict !== "PASS") throw new Error("done requires evidence verdict PASS");
  const evidenced = document.acceptance.map((item) => item.criterion.trim());
  if (JSON.stringify(criteria.sort()) !== JSON.stringify(evidenced.sort())) {
    throw new Error("evidence criteria must exactly match Acceptance items without missing, extra, or duplicate criteria");
  }
}

async function replaceFile(file, content, mode, prepareRename) {
  // Rename a sibling temp file over the destination so other hard links stay unchanged.
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(6).toString("hex")}.tmp`);
  const handle = await open(temporary, exclusiveWrite, 0o600);
  try {
    let info;
    try {
      await handle.writeFile(content, "utf8");
      if (prepareRename) info = await handle.stat({ bigint: true });
    } finally {
      await handle.close();
    }
    await chmod(temporary, mode & 0o7777);
    if (prepareRename) await prepareRename(info);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

async function replaceTaskFile(repo, file, content, info) {
  const id = path.basename(file, ".md");
  const registry = await assertRegularFileWithin({ root: repo, candidate: path.join(repo, taskOriginsPath) }).catch(() => null);
  if (!registry && info.nlink === 1n) return replaceFile(file, content, Number(info.mode));

  await withTaskOrigins(repo, async (stateFile) => {
    const current = await assertRegularFileWithin({ root: repo, candidate: file, rejectHardLinks: false });
    if (!sameFile(info, current)) throw new Error("task changed before replacement: " + path.relative(repo, file));
    const origins = await readTaskOrigins(repo).catch(() => ({}));
    if (!hasTaskOrigin(origins, id, info)) {
      if (current.nlink > 1n) throw new Error("refusing hard-linked file: " + path.relative(repo, file));
      return replaceFile(file, content, Number(info.mode));
    }
    const previous = origins[id];
    let originUpdated = false;
    try {
      await replaceFile(file, content, Number(info.mode), async (replacement) => {
        origins[id] = { dev: String(replacement.dev), ino: String(replacement.ino) };
        await saveTaskOrigins(repo, stateFile, origins);
        originUpdated = true;
      });
    } catch (error) {
      if (originUpdated) {
        origins[id] = previous;
        await saveTaskOrigins(repo, stateFile, origins);
      }
      throw error;
    }
  });
}

function oneLine(value, field) {
  const normalized = value?.replace(/\s+/g, " ").trim();
  if (!normalized) throw new Error(`${field} is required`);
  return normalized;
}

async function addQuestion(repo, id, text) {
  const { file, task, content: original, info } = await locateTask(repo, id, { replaceLinkedCard: true });
  const question = oneLine(text, "--text");
  const questionId = `Q-${randomBytes(3).toString("hex")}`;
  let content = original;
  const heading = "## Business-rule gaps";
  const marker = /^## Business-rule gaps[ \t]*\r?$/m;
  if (!marker.test(content)) content = `${content.trimEnd()}\n\n${heading}\n`;
  const match = content.match(marker);
  const start = match.index + match[0].length;
  const nextHeading = content.indexOf("\n## ", start);
  const insertion = `\n\n### ${questionId}\n\nQuestion: ${question}\n\nAnswer: pending\n\nDraft rule: pending\n`;
  content = nextHeading < 0
    ? `${content.trimEnd()}${insertion}`
    : `${content.slice(0, nextHeading).trimEnd()}${insertion}\n${content.slice(nextHeading + 1)}`;
  await replaceTaskFile(repo, file, content, info);
  return { ok: true, id: task.id, question: questionId, file: path.relative(repo, file) };
}

async function answerQuestion(repo, id, questionId, answerText, draftRuleText) {
  const { file, task, content, info } = await locateTask(repo, id, { replaceLinkedCard: true });
  const question = oneLine(questionId, "--question");
  const answer = oneLine(answerText, "--text");
  const draftRule = oneLine(draftRuleText, "--draft-rule");
  let start = content.indexOf(`### ${question}\n`);
  if (start < 0) start = content.indexOf(`### ${question}\r\n`);
  if (start < 0) throw new Error(`question not found: ${question}`);
  const next = content.indexOf("\n### ", start + 4);
  const end = next < 0 ? content.length : next;
  const block = content.slice(start, end);
  if (!/^Answer: pending\r?$/m.test(block)) throw new Error(`question already answered: ${question}`);
  const answered = block
    .replace(/^Answer: pending(?=\r?$)/m, () => `Answer: ${answer}`)
    .replace(/^Draft rule: pending(?=\r?$)/m, () => `Draft rule: ${draftRule}`);
  await replaceTaskFile(repo, file, `${content.slice(0, start)}${answered}${content.slice(end)}`, info);
  return { ok: true, id: task.id, question, draft_rule: draftRule, promoted: false, file: path.relative(repo, file) };
}

function parseArgs(args) {
  const command = args.shift() || "list";
  const options = {
    command,
    json: false,
    title: null,
    room: command === "log" ? "feature" : null,
    externalId: null,
    text: null,
    question: null,
    draftRule: null,
    positionals: [],
  };
  while (args.length) {
    const arg = args.shift();
    if (arg === "--json") options.json = true;
    else if (arg === "--title") options.title = args.shift() ?? null;
    else if (arg === "--room") options.room = args.shift() ?? null;
    else if (arg === "--external-id") {
      const value = args.shift();
      if (!value || value.startsWith("--")) throw new Error("--external-id requires a value");
      options.externalId = value;
    }
    else if (arg === "--text") options.text = args.shift() ?? null;
    else if (arg === "--question") options.question = args.shift() ?? null;
    else if (arg === "--draft-rule") options.draftRule = args.shift() ?? null;
    else if (arg.startsWith("-")) throw new Error(`unknown option: ${arg}`);
    else options.positionals.push(arg);
  }
  const count = { create: 0, log: 0, move: 2, question: 1, answer: 1, list: 0 }[command];
  if (options.positionals.length > count) throw new Error(`unknown argument: ${options.positionals[count]}`);
  return options;
}

async function main() {
  const args = process.argv.slice(2);
  const help = args.find((arg) => arg === "--help" || arg === "-h");
  if (help && args.length === 1) {
    process.stdout.write(`${usage}\n`);
    return;
  }
  try {
    if (help) throw new Error(`unknown option: ${help}`);
    const options = parseArgs(args);
    if (!["create", "log", "move", "question", "answer", "list"].includes(options.command)) {
      throw new Error("unknown command: " + options.command);
    }
    const repo = await realpath(gitRoot());
    const tracker = await resolveTaskTracker(repo);
    const external = tracker.mode === "external";
    if (external && options.command !== "list") {
      const reason = tracker.provider
        ? "external mode; provider: " + tracker.provider
        : "Task authority: external";
      throw new Error("file kanban is inactive (" + reason + "); use the accepted external tracker (" + tracker.source + ")");
    }
    let result;
    if (options.command === "create") result = await createTask(repo, options);
    else if (options.command === "log") result = await logTask(repo, options);
    else if (options.command === "move") result = await moveTask(repo, options.positionals[0], options.positionals[1]);
    else if (options.command === "question") result = await addQuestion(repo, options.positionals[0], options.text);
    else if (options.command === "answer") {
      result = await answerQuestion(
        repo,
        options.positionals[0],
        options.question,
        options.text,
        options.draftRule,
      );
    } else {
      const board = await taskBoard(repo, { allowMissing: external });
      result = { ok: true, tasks: board ? await tasks(board) : [] };
      if (external) {
        Object.assign(result, {
          tracker,
          legacyReadOnly: true,
          notice: "The external tracker is the only active queue. File-kanban tasks are read-only history.",
        });
      }
    }
    process.stdout.write(`${JSON.stringify(result, null, options.json ? 2 : 0)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, error: error.message, usage })}\n`);
    process.exitCode = 2;
  }
}

function isEntryPoint() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  await main();
}
