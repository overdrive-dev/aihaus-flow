import { lstat, realpath } from "node:fs/promises";
import path from "node:path";

async function exists(target) {
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
}

async function realpathAllowMissing(target) {
  let probe = path.resolve(target);
  const suffix = [];

  while (!(await exists(probe))) {
    const parent = path.dirname(probe);
    if (parent === probe) {
      throw new Error(`no existing ancestor for path: ${target}`);
    }
    suffix.unshift(path.basename(probe));
    probe = parent;
  }

  try {
    return path.resolve(await realpath(probe), ...suffix);
  } catch (error) {
    throw new Error(`cannot safely resolve existing path entry ${probe}: ${error.message}`);
  }
}

function samePath(left, right) {
  if (process.platform === "win32") {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

export async function assertPathWithin({ root, candidate, allowRoot = false }) {
  const resolvedRoot = await realpathAllowMissing(root);
  const resolvedCandidate = await realpathAllowMissing(candidate);

  if (samePath(resolvedRoot, resolvedCandidate)) {
    if (!allowRoot) {
      throw new Error(`refusing operation on allowed root itself: ${resolvedRoot}`);
    }
    return { root: resolvedRoot, candidate: resolvedCandidate };
  }

  const relative = path.relative(resolvedRoot, resolvedCandidate);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`refusing operation outside allowed root: ${resolvedCandidate}`);
  }

  return { root: resolvedRoot, candidate: resolvedCandidate };
}

export async function assertRegularFileWithin({ root, candidate }) {
  const relative = path.relative(root, candidate);
  const parts = relative.split(path.sep);
  if (!relative || parts[0] === ".." || path.isAbsolute(relative)) {
    throw new Error("refusing operation outside allowed root");
  }

  let current = root;
  let info;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    info = await lstat(current).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!info) break;
    const label = path.relative(root, current);
    if (info.isSymbolicLink()) throw new Error("refusing symbolic link: " + label);
    if (index === parts.length - 1) {
      if (!info.isFile()) throw new Error("expected a regular file: " + label);
      if (info.nlink !== 1) throw new Error("refusing hard-linked file: " + label);
    } else if (!info.isDirectory()) {
      throw new Error("expected a directory: " + label);
    }
  }

  await assertPathWithin({ root, candidate });
  return info;
}
