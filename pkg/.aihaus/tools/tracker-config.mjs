import path from "node:path";
import { readExactly, readSafeFile, withSafeFile } from "./path-safety.mjs";

const configPath = ".aihaus/config.json";
const trackerKeys = ["task_tracker", "gestor_tarefas"];
const maxConfigBytes = 256 * 1024;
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

const decisionChunkBytes = 64 * 1024;
const inactiveStates = "(?:proposed|draft|superseded|rejected)\\b";
const fieldPrefix = "^[ \\t]*(?:(?:[-*+]|\\d+\\.)[ \\t]+)?[`*_]*";
const fieldSeparator = "[`*_]*:[`*_]*[ \\t]*[`*_]*";
const inactiveStatusPattern = new RegExp(fieldPrefix + "status" + fieldSeparator + inactiveStates, "i");
const bareStatusPattern = new RegExp("^(?:[-*+][ \\t]+)?[`*_]*" + inactiveStates, "i");
const externalAuthorityPattern = new RegExp(fieldPrefix + "task authority" + fieldSeparator + "external\\b", "i");

async function decisionLayout(handle, size, source) {
  const bytes = Buffer.alloc(decisionChunkBytes);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let lastCommentClose = -1;
  let trailing = "";
  let start = 0;
  for (let offset = 0; offset < size; offset += decisionChunkBytes) {
    const length = Math.min(decisionChunkBytes, size - offset);
    await readExactly(handle, bytes, length, offset, source);
    if (offset === 0 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
    try {
      decoder.decode(bytes.subarray(0, length), { stream: offset + length < size });
    } catch {
      throw new Error(source + ": invalid UTF-8");
    }
    const probe = trailing + bytes.toString("latin1", 0, length);
    const close = probe.lastIndexOf("-->");
    if (close !== -1) lastCommentClose = offset - trailing.length + close;
    trailing = probe.slice(-2);
  }
  return { start, lastCommentClose };
}

function separatorAt(bytes, index) {
  if (bytes[index] === 0x0d) return bytes[index + 1] === 0x0a ? 2 : 1;
  if (bytes[index] === 0x0a) return 1;
  if (bytes[index] === 0xe2 && bytes[index + 1] === 0x80 &&
      (bytes[index + 2] === 0xa8 || bytes[index + 2] === 0xa9)) return 3;
  return 0;
}

function prefixGroup(byte) {
  if (byte === 0x20 || byte === 0x09) return "space";
  if (byte >= 0x30 && byte <= 0x39) return "digits";
  if (byte === 0x60 || byte === 0x2a || byte === 0x5f) return "emphasis";
  return null;
}

async function* decisionLines(handle, size, source, lastCommentClose, start) {
  const bytes = Buffer.alloc(decisionChunkBytes + 3);
  // The legacy fields have fixed prefixes apart from runs of whitespace,
  // digits and emphasis. Keep those runs distinguishable without storing long lines.
  const prefix = Buffer.alloc(128);
  let length = 0;
  let group = null;
  let run = 0;
  let marker = 0;
  let fenceLength = 0;
  let stillOpening = true;
  let canClose = true;
  let inComment = false;
  let position = start;
  const line = (next, separator) => ({
    text: prefix.toString("utf8", 0, length),
    fenceLength: fenceLength >= 3 ? fenceLength : 0,
    marker, canClose, next, separator,
  });

  while (position < size) {
    const end = Math.min(size, position + decisionChunkBytes);
    const available = Math.min(size, end + 3) - position;
    await readExactly(handle, bytes, available, position, source);
    const chunkStart = position;
    const chunk = bytes.subarray(0, available);
    while (position < end) {
      const index = position - chunkStart;
      if (inComment) {
        if (bytes[index] === 0x2d && bytes[index + 1] === 0x2d && bytes[index + 2] === 0x3e) {
          position += 3;
          inComment = false;
        } else {
          position++;
        }
        continue;
      }
      const byte = bytes[index];
      if (byte === 0x3c && position + 4 <= lastCommentClose &&
          bytes[index + 1] === 0x21 && bytes[index + 2] === 0x2d && bytes[index + 3] === 0x2d) {
        inComment = true;
        position += 4;
        continue;
      }
      const separator = separatorAt(chunk, index);
      if (separator) {
        position += separator;
        yield line(position, separator === 3 ? "unicode" : "newline");
        length = 0;
        group = null;
        run = 0;
        marker = 0;
        fenceLength = 0;
        stillOpening = true;
        canClose = true;
        continue;
      }
      if (length === 0) marker = byte;
      if (stillOpening && byte === marker && (marker === 0x60 || marker === 0x7e)) {
        fenceLength++;
      } else {
        stillOpening = false;
        canClose &&= byte === 0x20 || byte === 0x09;
      }
      const nextGroup = prefixGroup(byte);
      run = nextGroup && nextGroup === group ? Math.min(run + 1, 3) : 1;
      group = nextGroup;
      if (run <= 2 && length < prefix.length) prefix[length++] = byte;
      position++;
    }
  }
  if (length) yield line(size, "");
}

async function* legacyMarkdownLines(handle, size, source) {
  const { start, lastCommentClose } = await decisionLayout(handle, size, source);
  const linesFrom = (position) => decisionLines(handle, size, source, lastCommentClose, position);
  let lines = linesFrom(start);
  const noClosingFenceAtMost = new Map();
  for (;;) {
    const { value: line, done } = await lines.next();
    if (done) return;
    if (line.fenceLength > (noClosingFenceAtMost.get(line.marker) ?? 0) && line.separator) {
      // A legacy opener uses the longest matching closing delimiter. An
      // unmatched opener remains text, so look ahead with a second bounded reader.
      let closing;
      let pastOpeningLine = line.separator === "newline";
      for await (const candidate of linesFrom(line.next)) {
        if (pastOpeningLine && candidate.canClose && candidate.marker === line.marker &&
            candidate.fenceLength && candidate.fenceLength <= line.fenceLength &&
            (!closing || candidate.fenceLength > closing.fenceLength)) {
          closing = candidate;
          if (closing.fenceLength === line.fenceLength) break;
        }
        pastOpeningLine ||= candidate.separator === "newline";
      }
      if (closing) {
        await lines.return();
        lines = linesFrom(closing.next);
        if (closing.separator) yield { text: "", separator: closing.separator };
        continue;
      }
      noClosingFenceAtMost.set(line.marker, line.fenceLength);
    }
    yield line;
  }
}

async function hasActiveExternalAuthority(handle, size, source) {
  let activeSubsection = false;
  let external = false;
  let inactive = false;
  let skipSection = false;
  let inSubsection = false;
  let bareStatus = false;
  for await (const { text, separator } of legacyMarkdownLines(handle, size, source)) {
    const heading = /^#{2,3}(?=\s)/.exec(text)?.[0]
      ?? (separator && /^#{2,3}$/.test(text) ? text : null);
    if (heading) {
      activeSubsection ||= external && !inactive;
      if (heading === "##") {
        if (activeSubsection && !skipSection) return true;
        activeSubsection = false;
        inSubsection = false;
        skipSection = false;
      } else {
        inSubsection = true;
      }
      external = false;
      inactive = false;
    }
    if (bareStatus && bareStatusPattern.test(text)) skipSection = true;
    bareStatus = separator === "newline" &&
      (/^###[ \t]+status[ \t]*$/i.test(text) || (bareStatus && text === ""));
    inactive ||= inactiveStatusPattern.test(text);
    if (!inSubsection && inactive) skipSection = true;
    external ||= externalAuthorityPattern.test(text);
  }
  return !skipSection && (activeSubsection || (external && !inactive));
}

async function legacyExternalSource(repo) {
  for (const name of ["decisions.md", "procedures.md"]) {
    const source = ".aihaus/memory/project/" + name;
    const candidate = path.join(repo, source);
    const external = await withSafeFile(repo, candidate, {}, (handle, info) =>
      hasActiveExternalAuthority(handle, Number(info.size), source));
    if (external) return source;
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
