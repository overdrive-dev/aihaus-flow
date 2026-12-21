import { isDeepStrictEqual } from "node:util";
import path from "node:path";
import { readSafeFile } from "./path-safety.mjs";

export const manifestPath = ".aihaus/manifest.json";
export const versionPath = ".aihaus/VERSION";
export const queueRoot = ".aihaus/memory/kanban";
export const queueDirectories = Object.freeze(["backlog", "todo", "doing", "review", "done"]);
export const templates = Object.freeze({
  execution_checklist: ".aihaus/artifacts/CHECKLIST-EXECUCAO.md",
  final_receipt: ".aihaus/artifacts/RECIBO-FINAL.md",
});

export const projectOwned = Object.freeze([".aihaus/extensions", ".aihaus/memory/project"]);
const icm = Object.freeze({ version: 1, project_owned: projectOwned });

export function installationManifest(version, mode, { includeIcm = true } = {}) {
  return {
    schema: "aihaus.installation.v1",
    flow_version: version,
    tracker_mode: mode,
    audit_mode: { dev: "parallel_veto", staging: "parallel_veto", production: "single_go" },
    templates,
    queue: mode === "native" ? { root: queueRoot, directories: queueDirectories } : null,
    ...(includeIcm ? { icm } : {}),
  };
}

export async function readInstallationManifest(root) {
  const current = await readSafeFile(root, path.join(root, manifestPath), { maxBytes: 4096 });
  if (!current) return { status: "missing" };
  let data;
  try {
    data = JSON.parse(current.bytes.toString("utf8"));
  } catch {
    return { status: "invalid" };
  }

  // Compare to the fixed schema. Paths found in the file are never resolved.
  if (typeof data?.flow_version !== "string" || !/^\d+\.\d+\.\d+$/.test(data.flow_version) ||
      !["native", "external"].includes(data.tracker_mode) ||
      !isDeepStrictEqual(data, installationManifest(data.flow_version, data.tracker_mode, { includeIcm: Object.hasOwn(data, "icm") }))) {
    return { status: "invalid" };
  }
  return { status: "valid", data, bytes: current.bytes };
}

export async function readInstalledVersion(root) {
  const file = await readSafeFile(root, path.join(root, versionPath), { maxBytes: 256 });
  return file?.bytes.toString("utf8").trim() ?? null;
}
