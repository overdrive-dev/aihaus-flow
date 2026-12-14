#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, open, readFile, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs } from "node:util";
import { assertRegularFileWithin } from "./path-safety.mjs";
import { isTrackerProvider, resolveTaskTracker } from "./tracker-config.mjs";

const schema = "aihaus.delivery-history.v1";
const historyPath = ".aihaus/history/deliveries.jsonl";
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
  return typeof value === "string" && value.trim() !== "" && !/[\u0000\r\n\u0085\u2028\u2029]/u.test(value);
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
  for (const field of ["task_id", "summary", "evidence", "rollback"]) {
    if (!oneLine(record[field])) errors.push(field + " must be a non-empty single line");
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

async function scanHistory(repo, file, { required = false } = {}) {
  const records = [];
  const errors = [];
  try {
    const info = await assertRegularFileWithin({ root: repo, candidate: file });
    if (!info) {
      if (required) errors.push("history file does not exist");
      return { records, errors, count: 0 };
    }
    const bytes = await readFile(file);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const lines = source.split("\n");
    if (lines.at(-1) === "") lines.pop();
    for (const [index, line] of lines.entries()) {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        errors.push("line " + (index + 1) + ": invalid JSON");
        continue;
      }
      const problems = recordErrors(record);
      if (problems.length) {
        errors.push("line " + (index + 1) + ": " + problems.join("; "));
      } else {
        records.push(record);
      }
    }
    return { records, errors, count: lines.length };
  } catch (error) {
    return { records, errors: [error.message], count: 0 };
  }
}

async function acquireLock(file) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await open(file, "wx", 0o600);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (attempt === 20) throw new Error("delivery history is locked; retry after the current append");
      await setTimeout(50);
    }
  }
}

async function appendRecord(repo, file, record) {
  await assertRegularFileWithin({ root: repo, candidate: file });
  await mkdir(path.dirname(file), { recursive: true });
  await assertRegularFileWithin({ root: repo, candidate: file });

  const lockFile = file + ".lock";
  const lock = await acquireLock(lockFile);
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    const info = await assertRegularFileWithin({ root: repo, candidate: file });
    const previous = info ? await readFile(file) : Buffer.alloc(0);
    const separator = previous.length && previous.at(-1) !== 0x0a ? "\n" : "";
    const output = await open(temporary, "wx", 0o600);
    try {
      try {
        await output.writeFile(Buffer.concat([previous, Buffer.from(separator + JSON.stringify(record) + "\n")]));
        if (info) await chmod(temporary, info.mode & 0o777);
        await output.sync();
      } finally {
        await output.close();
      }
      await assertRegularFileWithin({ root: repo, candidate: file });
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  } finally {
    await lock.close();
    await rm(lockFile);
  }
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
      await appendRecord(repo, file, result);
    } else if (command === "list") {
      const taskId = options["task-id"];
      if (taskId !== undefined && !oneLine(taskId)) throw new Error("--task-id must be a non-empty single line");
      const { records, errors } = await scanHistory(repo, file);
      if (errors.length) throw new Error(errors.join("; "));
      result = taskId === undefined ? records : records.filter((record) => record.task_id === taskId);
    } else {
      let scan;
      try {
        scan = await scanHistory(repo, options.file === undefined ? file : historyFile(repo, options.file), {
          required: options.file !== undefined,
        });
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
