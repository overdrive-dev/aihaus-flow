import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const oid = /^[a-f0-9]{40}$/;
const sha256 = /^[a-f0-9]{64}$/;
const version = /^\d+\.\d+\.\d+$/;
const roles = ["cybersec", "qa", "reviewer"];

function git(root, ...args) {
  return execFileSync("git", ["--no-replace-objects", "-C", root, ...args], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
  });
}

function tree(root, commit) {
  if (!oid.test(commit) || git(root, "rev-parse", "--verify", commit + "^{commit}").trim() !== commit) {
    throw new Error("expected a full commit SHA");
  }
  return git(root, "rev-parse", commit + "^{tree}").trim();
}

function entries(root, sha) {
  const result = new Map();
  for (const record of git(root, "ls-tree", "-r", "-z", sha).split("\0").filter(Boolean)) {
    const split = record.indexOf("\t");
    const file = record.slice(split + 1);
    if (file.includes("\uFFFD")) throw new Error("cannot compare a non-UTF-8 Git path");
    result.set(file, record.slice(0, split));
  }
  return result;
}

function changes(base, next) {
  const files = new Set([...base.keys(), ...next.keys()]);
  return new Map([...files].filter((file) => base.get(file) !== next.get(file))
    .map((file) => [file, next.get(file)]));
}

function bumpMatches(root, before, after, base, candidate, authorized) {
  if (!Array.isArray(authorized) || !authorized.length) return false;
  const delta = changes(before, after);
  if (delta.size !== authorized.length) return false;
  return authorized.every(({ file, from, to }, i) => {
    if (!version.test(from) || !version.test(to) || from === to || !delta.has(file) ||
        authorized.findIndex((entry) => entry.file === file) !== i ||
        !before.get(file)?.startsWith("100644 blob ") || !after.get(file)?.startsWith("100644 blob ")) return false;
    if (!["pkg/VERSION", "pkg/package.json"].includes(file)) return false;
    const oldText = git(root, "show", base + ":" + file);
    const newText = git(root, "show", candidate + ":" + file);
    if (file === "pkg/VERSION") return oldText === from + "\n" && newText === to + "\n";
    if (JSON.parse(oldText).version !== from || JSON.parse(newText).version !== to) return false;
    const tokens = [...oldText.matchAll(/^(\s*"version"\s*:\s*)"(\d+\.\d+\.\d+)"(?=\s*[,}])/gm)];
    return tokens.length === 1 && tokens[0][2] === from &&
      oldText.replace(tokens[0][0], tokens[0][1] + '"' + to + '"') === newText;
  });
}

function approved(parent, approval) {
  return approval?.commit === parent && Array.isArray(approval.verdicts) &&
    approval.verdicts.length === roles.length && roles.every((role) =>
      approval.verdicts.some((item) => item.role === role &&
        ["pass", "pass_with_notes"].includes(item.verdict)));
}

function isCleanComposition(root, base, candidate, receiptCommit, approvals) {
  if (!oid.test(base) || !Array.isArray(approvals)) return false;
  const [, ...parents] = git(root, "rev-list", "--parents", "-n", "1", candidate).trim().split(" ");
  if (parents.length < 2 || !parents.includes(receiptCommit)) return false;
  const baseline = entries(root, tree(root, base));
  const union = new Map(baseline);
  const touched = new Set();
  for (const parent of parents) {
    if (!approved(parent, approvals.find((approval) => approval.commit === parent)) ||
        git(root, "merge-base", ...parents).trim() !== base) return false;
    for (const [file, entry] of changes(baseline, entries(root, tree(root, parent)))) {
      if (touched.has(file)) return false;
      touched.add(file);
      if (entry === undefined) union.delete(file);
      else union.set(file, entry);
    }
  }
  return changes(union, entries(root, tree(root, candidate))).size === 0;
}

// observedRun and approvals come from independently verified execution and reviewer records.
// A receipt, log, or self-declared role is not an authority for either input.
export function verifyTestReuse(root, {
  candidate, receipt, log, observedRun, manualResolution, authorizedBumps = [], base, approvals,
}) {
  const no = (reason) => ({ ok: false, reason });
  try {
    if (!observedRun || !receipt || !isDeepStrictEqual(receipt, observedRun) ||
        !receipt?.criterion?.trim() || !receipt?.command?.trim() || !receipt?.environment?.trim() ||
        !Array.isArray(receipt.assertions) || !receipt.assertions.length ||
        !receipt.assertions.every((assertion) => typeof assertion === "string" && assertion.trim()) ||
        receipt.exitCode !== 0 || !sha256.test(receipt.logSha256) ||
        !Buffer.isBuffer(log) || createHash("sha256").update(log).digest("hex") !== receipt.logSha256) {
      return no("unverified execution provenance, coverage, or log");
    }
    const original = tree(root, receipt.commit);
    if (receipt.tree !== original) return no("execution tree does not match its commit");
    const next = tree(root, candidate);
    if (manualResolution !== false) return no("manual resolution or missing resolution record");
    if (original === next) return { ok: true, method: "identical-tree" };
    if (bumpMatches(root, entries(root, original), entries(root, next), receipt.commit, candidate, authorizedBumps)) {
      return { ok: true, method: "authorized-version-bump" };
    }
    if (isCleanComposition(root, base, candidate, receipt.commit, approvals)) {
      return { ok: true, method: "disjoint-approved-parents" };
    }
    return no("focused delta test required");
  } catch {
    return no("Git tree comparison failed");
  }
}
