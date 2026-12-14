import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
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

function assertRegularFile(info, label, rejectHardLinks) {
  if (!info.isFile()) throw new Error("expected a regular file: " + label);
  if (rejectHardLinks && info.nlink !== 1) throw new Error("refusing hard-linked file: " + label);
}

async function inspectPathWithin({ root, candidate, directory, rejectHardLinks }) {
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
    if (!directory && index === parts.length - 1) {
      assertRegularFile(info, label, rejectHardLinks);
    } else if (!info.isDirectory()) {
      throw new Error("expected a directory: " + label);
    }
  }

  await assertPathWithin({ root, candidate });
  return info;
}

export function assertRegularFileWithin({ root, candidate, rejectHardLinks = true }) {
  return inspectPathWithin({ root, candidate, directory: false, rejectHardLinks });
}

export function assertDirectoryWithin({ root, candidate }) {
  return inspectPathWithin({ root, candidate, directory: true });
}

export async function readSafeFile(root, candidate, { maxBytes = Infinity, rejectHardLinks = true } = {}) {
  const checked = await assertRegularFileWithin({ root, candidate, rejectHardLinks });
  if (!checked) return null;
  const label = path.relative(root, candidate);
  const changed = () => new Error("file changed while opening or reading: " + label);
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(candidate, flags);
  try {
    const info = await handle.stat();
    assertRegularFile(info, label, rejectHardLinks);
    // Recheck the path after opening, including on systems without O_NOFOLLOW.
    const current = await assertRegularFileWithin({ root, candidate, rejectHardLinks });
    if (!current || [checked, current].some((entry) => entry.dev !== info.dev || entry.ino !== info.ino)) {
      throw changed();
    }
    if (info.size > maxBytes) throw new Error("file exceeds " + maxBytes + " bytes: " + label);
    if (maxBytes === Infinity) return { bytes: await handle.readFile(), info };

    // A file can grow after stat. Keep the read bounded even in that case.
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) throw changed();
      offset += bytesRead;
    }
    const extra = await handle.read(Buffer.alloc(1), 0, 1, offset);
    if (extra.bytesRead > 0) throw changed();
    return { bytes, info };
  } finally {
    await handle.close();
  }
}
