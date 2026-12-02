#!/usr/bin/env node

import { realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const usage = "Usage: node .aihaus/tools/online-action-gate.mjs --command <command> [--repo <path>] [--json]\nHelp: --help or -h as the only argument.";
const DEFAULT_MAX_AGE_MS = 12 * 60 * 60 * 1000;

const GIT_VALUE = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;
const GIT_OPTION = String.raw`(?:-[Cc]\s+${GIT_VALUE}|--(?:git-dir|work-tree|namespace|exec-path|config-env)(?:=|\s+)${GIT_VALUE}|--?[\w-]+(?:=${GIT_VALUE})?)`;

const ONLINE_PATTERNS = [
  { kind: "git-push", pattern: new RegExp(String.raw`(?:^|[\n;&|(\x60])\s*git(?:\s+${GIT_OPTION})*\s+push\b`, "i") },
  { kind: "github-merge", pattern: /\bgh\s+pr\s+merge\b/i },
  { kind: "github-release", pattern: /\bgh\s+release\s+(?:create|upload|delete)\b/i },
  { kind: "package-publish", pattern: /\b(?:npm|pnpm|yarn)\s+publish\b/i },
  { kind: "container-push", pattern: /\bdocker\s+(?:image\s+)?push\b/i },
  { kind: "kubernetes-mutate", pattern: /\bkubectl\s+(?:apply|create|delete|patch|replace|rollout)\b/i },
  { kind: "terraform-mutate", pattern: /\bterraform\s+(?:apply|destroy|import)\b/i },
  { kind: "cloud-deploy", pattern: /\b(?:vercel|flyctl|fly|wrangler|railway|heroku)\b[^\n]*(?:deploy|--prod|up|release)\b/i },
];

export function classifyOnlineAction(command) {
  const text = String(command ?? "");
  const match = ONLINE_PATTERNS.find(({ pattern }) => pattern.test(text));
  return match ? { online: true, kind: match.kind } : { online: false, kind: "local-or-read-only" };
}

export async function evaluateOnlineAction({ command, repo = process.cwd(), maxAgeMs = DEFAULT_MAX_AGE_MS, now = Date.now() }) {
  const classification = classifyOnlineAction(command);
  if (!classification.online) {
    return { allowed: true, reason: classification.kind, ...classification };
  }

  const sentinel = path.join(repo, ".aihaus", "state", "active-flow");
  let info;
  try {
    info = await stat(sentinel);
  } catch {
    return { allowed: false, reason: "online-action-without-active-flow", ...classification };
  }
  if (!info.isFile() || !(await readFile(sentinel, "utf8")).trim()) {
    return { allowed: false, reason: "online-action-without-active-flow", ...classification };
  }
  if (Number.isFinite(maxAgeMs) && maxAgeMs >= 0 && now - info.mtimeMs > maxAgeMs) {
    return { allowed: false, reason: "stale-active-flow", ...classification };
  }
  return { allowed: true, reason: "active-flow", ...classification };
}

function parseArgs(args) {
  const out = { command: null, repo: process.cwd() };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--command") out.command = args[++index] ?? null;
    else if (arg === "--repo") out.repo = args[++index] ?? null;
    else if (arg === "--json") continue;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!out.command) throw new Error("--command is required");
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const help = args.find((arg) => arg === "--help" || arg === "-h");
  if (help && args.length === 1) {
    process.stdout.write(`${usage}\n`);
    return;
  }
  try {
    if (help) throw new Error(`unknown argument: ${help}`);
    const result = await evaluateOnlineAction(parseArgs(args));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.allowed) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ allowed: false, reason: error.message, usage })}\n`);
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
