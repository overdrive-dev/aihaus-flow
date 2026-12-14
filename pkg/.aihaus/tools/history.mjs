#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { mkdir, open, realpath, unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs } from "node:util";
import { assertDirectoryWithin, assertRegularFileWithin, readFileSnapshot, readSafeFile, sameFile, withSafeFile } from "./path-safety.mjs";
import { isTrackerProvider, resolveTaskTracker } from "./tracker-config.mjs";

const schema = "aihaus.delivery-history.v1";
const historyPath = ".aihaus/history/deliveries.jsonl";
const MAX_HISTORY_BYTES = 16 * 1024 * 1024;
const MAX_LINE_BYTES = 32 * 1024;
const MAX_REPORTED_ERRORS = 20;
const textFields = { task_id: 128, summary: 2000, evidence: 2000, rollback: 2000 };
const allowedFields = new Set(["schema", "recorded_at", "sha", "tracker_mode", "provider", ...Object.keys(textFields)]);
const prohibitedText = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const transientWindowsErrors = new Set(["EPERM", "EACCES", "EBUSY"]);
const usage = [
  "Usage: node .aihaus/tools/history.mjs <command> [--json]",
  "  append --task-id <id> --summary <text> --sha <sha> --evidence <text> --rollback <text>",
  "         [--tracker-mode <native|external>] [--provider <name>]",
  "  list [--task-id <id>]",
  "  validate [--file <repo-relative-path>]",
  "Help: --help or -h as the only argument.",
].join("\n");
const commandOptions = {
  append: ["task-id", "summary", "sha", "evidence", "rollback", "tracker-mode", "provider"],
  list: ["task-id"],
  validate: ["file"],
};

function optionsFor(command, args) {
  if (!Object.hasOwn(commandOptions, command)) throw new Error("expected append, list, or validate");
  const { values } = parseArgs({
    args,
    options: {
      json: { type: "boolean" },
      ...Object.fromEntries(commandOptions[command].map((name) => [name, { type: "string" }])),
    },
  });
  return values;
}

async function repositoryRoot() {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("run history.mjs inside a git repository");
  return realpath(result.stdout.trim());
}

function oneLine(value) {
  return typeof value === "string" && value.trim() !== "" && !prohibitedText.test(value);
}

function isTimestamp(value) {
  if (!oneLine(value)) return false;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const midnight = new Date(match[1] + "T00:00:00Z");
  return midnight.toISOString().slice(0, 10) === match[1];
}

function recordErrors(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return ["expected a JSON object"];
  const errors = [];
  if (record.schema !== schema) errors.push("schema must be " + schema);
  if (!isTimestamp(record.recorded_at)) errors.push("recorded_at must be an ISO-8601 timestamp");
  if (Object.keys(record).some((field) => !allowedFields.has(field))) {
    errors.push("record contains an unknown field");
  }
  for (const [field, limit] of Object.entries(textFields)) {
    if (!oneLine(record[field])) {
      errors.push(field + " must be a non-empty single line without control or bidirectional characters");
    } else if (record[field].length > limit) {
      errors.push(field + " must contain at most " + limit + " characters");
    }
  }
  if (typeof record.sha !== "string" || !/^[a-f0-9]{7,40}$/i.test(record.sha) || !oneLine(record.sha)) {
    errors.push("sha must contain 7 to 40 hexadecimal characters");
  }
  if (!["native", "external"].includes(record.tracker_mode)) {
    errors.push("tracker_mode must be native or external");
  }
  if (record.provider !== null && (record.tracker_mode !== "external" || !isTrackerProvider(record.provider))) {
    errors.push("provider must be null or a valid provider identifier in external mode");
  }
  return errors;
}

function historyFile(repo, relative) {
  if (!oneLine(relative) || relative.includes(":") || path.posix.isAbsolute(relative) || path.win32.isAbsolute(relative)) {
    throw new Error("--file must be a repository-relative path");
  }
  return path.join(repo, ...relative.split(/[\\/]/));
}

function parseHistoryLine(line, lineNumber) {
  if (line.length > MAX_LINE_BYTES) return { error: "line exceeds " + MAX_LINE_BYTES + " bytes" };
  if (line.length === 0) return { error: "empty JSONL line" };

  let text;
  try {
    text = utf8.decode(line);
    if (lineNumber === 1) text = text.replace(/^\uFEFF/, "");
  } catch {
    return { error: "invalid UTF-8" };
  }
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return { error: "invalid JSON" };
  }
  const problems = recordErrors(record);
  return problems.length > 0 ? { error: problems.join("; ") } : { record };
}

function scanHistory(bytes, { collectRecords = false } = {}) {
  const records = [];
  const errors = [];
  let count = 0;
  let errorCount = 0;
  for (let offset = 0; offset < bytes.length;) {
    const newline = bytes.indexOf(0x0a, offset);
    const end = newline === -1 ? bytes.length : newline;
    const { record, error } = parseHistoryLine(bytes.subarray(offset, end), ++count);
    if (error) {
      errorCount++;
      if (errors.length < MAX_REPORTED_ERRORS) errors.push("line " + count + ": " + error);
    } else if (collectRecords) {
      records.push(record);
    }
    offset = end + 1;
  }
  if (errorCount > errors.length) errors.push((errorCount - errors.length) + " more invalid lines");
  return { records, errors, count };
}

function isTransientWindowsError(error) {
  return process.platform === "win32" && transientWindowsErrors.has(error.code);
}

async function retryWindowsAccess(operation) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!isTransientWindowsError(error) || attempt === 10) throw error;
      await setTimeout(Math.min(10 * 2 ** attempt, 160));
    }
  }
}

async function acquireLock(repo, directory, file) {
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
  for (let attempt = 0; ; attempt++) {
    await assertDirectoryWithin({ root: repo, candidate: directory });
    try {
      return await open(file, flags, 0o600);
    } catch (error) {
      if (error.code !== "EEXIST" && !isTransientWindowsError(error)) throw error;
      if (attempt === 80) throw new Error("delivery history is locked; retry after the current append");
      await setTimeout(50);
    }
  }
}

async function appendRecord(repo, file, record) {
  const directory = path.dirname(file);
  await assertDirectoryWithin({ root: repo, candidate: directory });
  await mkdir(directory, { recursive: true });
  const lockFile = file + ".lock";
  const lock = await acquireLock(repo, directory, lockFile);
  let lockInfo;
  let committed = false;
  let warning;
  try {
    try {
      lockInfo = await lock.stat({ bigint: true });
      const current = await assertRegularFileWithin({ root: repo, candidate: lockFile });
      if (!sameFile(lockInfo, current)) throw new Error("delivery history lock changed while opening");
    } finally {
      await lock.close();
    }
    await withSafeFile(repo, file, { maxBytes: MAX_HISTORY_BYTES, create: true }, async (handle, info) => {
      const size = Number(info.size);
      const previous = await readFileSnapshot(handle, size, historyPath);
      const { errors } = scanHistory(previous);
      if (errors.length) throw new Error(errors.join("; "));

      const line = JSON.stringify(record);
      if (Buffer.byteLength(line) > MAX_LINE_BYTES) throw new Error("new line exceeds " + MAX_LINE_BYTES + " bytes");
      const separator = size && previous.at(-1) !== 0x0a ? "\n" : "";
      const addition = Buffer.from(separator + line + "\n");
      if (size + addition.length > MAX_HISTORY_BYTES) {
        throw new Error("delivery history would exceed " + MAX_HISTORY_BYTES + " bytes");
      }

      const current = await handle.stat({ bigint: true });
      if (current.nlink !== 1n) throw new Error("refusing hard-linked file: " + historyPath);
      if (current.size !== info.size || current.mtimeNs !== info.mtimeNs) {
        throw new Error("delivery history changed during append");
      }
      let written = 0;
      try {
        while (written < addition.length) {
          const { bytesWritten } = await handle.write(addition, written, addition.length - written, size + written);
          if (bytesWritten === 0) throw new Error("could not write delivery history");
          written += bytesWritten;
        }
        await handle.sync();
        committed = true;
      } catch (error) {
        if (written) {
          await handle.truncate(size);
          await handle.sync();
        }
        throw error;
      }
    });
  } finally {
    if (lockInfo) {
      try {
        await retryWindowsAccess(async () => {
          const current = await assertRegularFileWithin({ root: repo, candidate: lockFile });
          if (!sameFile(lockInfo, current)) throw new Error("delivery history lock changed before release");
          await unlink(lockFile);
        });
      } catch (error) {
        // Before commit, let the original append error propagate.
        if (committed) warning = "Delivery receipt was recorded, but lock cleanup failed: " + error.message;
      }
    }
  }
  return warning;
}

async function newRecord(repo, options) {
  const explicitMode = options["tracker-mode"];
  const needsConfig = !explicitMode || (explicitMode === "external" && options.provider === undefined);
  const tracker = needsConfig ? await resolveTaskTracker(repo) : null;
  const mode = explicitMode ?? tracker.mode;
  const provider = options.provider ?? (mode === tracker?.mode ? tracker.provider : null);
  const record = {
    schema,
    recorded_at: new Date().toISOString(),
    task_id: options["task-id"],
    summary: options.summary,
    sha: options.sha,
    evidence: options.evidence,
    rollback: options.rollback,
    tracker_mode: mode,
    provider,
  };
  const errors = recordErrors(record);
  if (mode === "external" && provider === null && tracker?.mode !== "external") {
    errors.push("provider is required when selecting external mode without an external tracker");
  }
  if (errors.length) throw new Error(errors.join("; "));
  return record;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (args.length === 0 && ["--help", "-h"].includes(command)) {
    process.stdout.write(usage + "\n");
    return;
  }
  try {
    const options = optionsFor(command, args);
    const repo = await repositoryRoot();
    const file = path.join(repo, historyPath);
    let result;
    if (command === "append") {
      result = await newRecord(repo, options);
      const warning = await appendRecord(repo, file, result);
      if (warning) result = { ...result, ok: true, warning };
    } else if (command === "list") {
      const taskId = options["task-id"];
      if (taskId !== undefined && (!oneLine(taskId) || taskId.length > textFields.task_id)) {
        throw new Error("--task-id must be a non-empty single line of at most " + textFields.task_id + " characters without control or bidirectional characters");
      }
      const existing = await readSafeFile(repo, file, { maxBytes: MAX_HISTORY_BYTES });
      const { records, errors } = scanHistory(existing?.bytes ?? Buffer.alloc(0), { collectRecords: true });
      if (errors.length) throw new Error(errors.join("; "));
      result = taskId === undefined ? records : records.filter((record) => record.task_id === taskId);
    } else {
      let scan;
      try {
        const candidate = options.file === undefined ? file : historyFile(repo, options.file);
        const existing = await readSafeFile(repo, candidate, { maxBytes: MAX_HISTORY_BYTES });
        if (!existing && options.file !== undefined) throw new Error("history file does not exist");
        scan = scanHistory(existing?.bytes ?? Buffer.alloc(0));
      } catch (error) {
        scan = { count: 0, errors: [error.message] };
      }
      result = { ok: scan.errors.length === 0, count: scan.count, errors: scan.errors };
      if (!result.ok) process.exitCode = 2;
    }
    process.stdout.write(JSON.stringify(result, null, options.json ? 2 : 0) + "\n");
  } catch (error) {
    process.stderr.write(JSON.stringify({ ok: false, error: error.message }) + "\n");
    process.exitCode = 2;
  }
}

await main();
