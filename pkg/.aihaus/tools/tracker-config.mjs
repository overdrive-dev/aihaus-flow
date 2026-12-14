import path from "node:path";
import { readSafeFile } from "./path-safety.mjs";

const configPath = ".aihaus/config.json";
const trackerKeys = ["task_tracker", "gestor_tarefas"];
const maxConfigBytes = 256 * 1024;
const maxDecisionBytes = 1024 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });

export function isTrackerProvider(provider) {
  return typeof provider === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(provider)
    && !/\s/u.test(provider);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseTracker(value, key) {
  if (!isObject(value) || !["native", "external"].includes(value.mode)) {
    throw new Error(configPath + ": " + key + ".mode must be native or external");
  }
  const { mode, provider = null } = value;
  if (mode === "external" && !isTrackerProvider(provider)) {
    throw new Error(configPath + ": " + key + ".provider must be a valid provider identifier in external mode");
  }
  if (mode === "native" && provider !== null) {
    throw new Error(configPath + ": " + key + ".provider must be null or omitted in native mode");
  }
  return { mode, provider };
}

function rejectDuplicateKeys(text) {
  // JSON.parse has already checked the grammar. Visit object delimiters and
  // quoted keys without mistaking separators inside a string for tokens.
  const objects = [];
  const tokens = /("(?:[^"\\]|\\[\s\S])*")\s*(:)?|[{}]/g;
  for (const token of text.matchAll(tokens)) {
    if (token[0] === "{") {
      objects.push(new Set());
    } else if (token[0] === "}") {
      objects.pop();
    } else if (token[2]) {
      const key = JSON.parse(token[1]);
      const keys = objects.at(-1);
      if (keys.has(key)) {
        const label = [...trackerKeys, "mode", "provider"].includes(key) ? " " + key : "";
        throw new Error(configPath + ": duplicate JSON key" + label + " at character " + (token.index + 1));
      }
      keys.add(key);
    }
  }
}

async function readConfiguredTracker(repo) {
  const candidate = path.join(repo, configPath);
  const file = await readSafeFile(repo, candidate, { maxBytes: maxConfigBytes });
  if (!file) return null;
  let text;
  let config;
  try {
    text = utf8.decode(file.bytes);
    config = JSON.parse(text);
  } catch {
    throw new Error(configPath + ": invalid UTF-8 JSON");
  }
  rejectDuplicateKeys(text);
  if (!isObject(config)) throw new Error(configPath + ": expected a JSON object at the root");
  const [canonical, alias] = trackerKeys.map((key) => Object.hasOwn(config, key) ? parseTracker(config[key], key) : null);
  if (canonical && alias && (canonical.mode !== alias.mode || canonical.provider !== alias.provider)) {
    throw new Error(configPath + ": conflicting task_tracker and gestor_tarefas settings");
  }
  const tracker = canonical ?? alias;
  return tracker && { ...tracker, source: configPath };
}

const inactiveStatusPattern = /^[ \t]*(?:(?:[-*+]|\d+\.)[ \t]+)?[`*_]*status[`*_]*:[`*_]*[ \t]*[`*_]*(?:proposed|draft|superseded|rejected)\b/im;
const bareStatusSectionPattern = /^###[ \t]+status[ \t]*\n+(?:[-*+][ \t]+)?[`*_]*(?:proposed|draft|superseded|rejected)\b/im;
const externalAuthorityPattern = /^[ \t]*(?:(?:[-*+]|\d+\.)[ \t]+)?[`*_]*task authority[`*_]*:[`*_]*[ \t]*[`*_]*external\b/im;

function hasActiveExternalAuthority(content) {
  const cleaned = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, "");
  for (const h2Section of cleaned.split(/^(?=##(?!#)\s)/m)) {
    const firstH3 = h2Section.search(/^###(?!#)\s/m);
    const h2HeaderBody = firstH3 < 0 ? h2Section : h2Section.slice(0, firstH3);
    if (inactiveStatusPattern.test(h2HeaderBody) || bareStatusSectionPattern.test(h2Section)) continue;
    const subsections = firstH3 < 0 ? [h2Section] : [h2HeaderBody, ...h2Section.slice(firstH3).split(/^(?=###(?!#)\s)/m)];
    for (const subsection of subsections) {
      if (inactiveStatusPattern.test(subsection)) continue;
      if (externalAuthorityPattern.test(subsection)) return true;
    }
  }
  return false;
}

async function legacyExternalSource(repo) {
  for (const name of ["decisions.md", "procedures.md"]) {
    const source = ".aihaus/memory/project/" + name;
    const candidate = path.join(repo, source);
    const file = await readSafeFile(repo, candidate, { maxBytes: maxDecisionBytes });
    if (!file) continue;
    let text;
    try {
      text = utf8.decode(file.bytes);
    } catch {
      throw new Error(source + ": invalid UTF-8");
    }
    if (hasActiveExternalAuthority(text)) return source;
  }
  return null;
}

export async function resolveTaskTracker(repo) {
  const configured = await readConfiguredTracker(repo);
  if (configured) return configured;
  const legacySource = await legacyExternalSource(repo);
  return legacySource
    ? { mode: "external", provider: null, source: legacySource }
    : { mode: "native", provider: null, source: "default" };
}
