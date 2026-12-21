import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import { lstat, open, realpath, rename, rm } from "node:fs/promises";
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
  if (rejectHardLinks && info.nlink !== 1n) {
    throw Object.assign(new Error("refusing hard-linked file: " + label), { code: "AIHAUS_HARD_LINK" });
  }
}

async function inspectPathWithin({ root, candidate, directory, allowDirectory, rejectHardLinks }) {
  const relative = path.relative(root, candidate);
  const parts = relative.split(path.sep);
  if (!relative || parts[0] === ".." || path.isAbsolute(relative)) {
    throw new Error("refusing operation outside allowed root");
  }

  let current = root;
  let info;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    info = await lstat(current, { bigint: true }).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!info) break;
    const label = path.relative(root, current);
    if (info.isSymbolicLink()) throw new Error("refusing symbolic link: " + label);
    if (!directory && index === parts.length - 1) {
      if (!(allowDirectory && info.isDirectory())) assertRegularFile(info, label, rejectHardLinks);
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

export function assertFileOrDirectoryWithin({ root, candidate }) {
  return inspectPathWithin({ root, candidate, allowDirectory: true, rejectHardLinks: true });
}

export function assertDirectoryWithin({ root, candidate }) {
  return inspectPathWithin({ root, candidate, directory: true });
}

export function sameFile(left, right) {
  return left?.dev === right?.dev && left?.ino === right?.ino;
}

export async function withSafeFile(root, candidate, { maxBytes = Infinity, rejectHardLinks = true, create = false }, operation) {
  const checked = await assertRegularFileWithin({ root, candidate, rejectHardLinks });
  if (!checked && !create) return null;
  const label = path.relative(root, candidate);
  const access = create ? constants.O_RDWR | constants.O_CREAT : constants.O_RDONLY;
  const flags = access | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(candidate, flags, 0o600);
  try {
    const info = await handle.stat({ bigint: true });
    assertRegularFile(info, label, rejectHardLinks);
    // Recheck the path after opening, including on systems without O_NOFOLLOW.
    const current = await assertRegularFileWithin({ root, candidate, rejectHardLinks });
    if (!sameFile(info, current) || (checked && !sameFile(info, checked))) {
      throw new Error("file changed while opening: " + label);
    }
    if (info.size > maxBytes) throw new Error("file exceeds " + maxBytes + " bytes: " + label);
    return await operation(handle, info);
  } finally {
    await handle.close();
  }
}

export async function readExactly(handle, bytes, length, position, label) {
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(bytes, offset, length - offset, position + offset);
    if (bytesRead === 0) throw new Error("file changed while reading: " + label);
    offset += bytesRead;
  }
}

export async function readFileSnapshot(handle, size, label) {
  // A file can grow after stat. Keep the read bounded even in that case.
  const bytes = Buffer.alloc(size);
  await readExactly(handle, bytes, size, 0, label);
  const extra = await handle.read(Buffer.alloc(1), 0, 1, size);
  if (extra.bytesRead > 0) throw new Error("file changed while reading: " + label);
  return bytes;
}

export function readSafeFile(root, candidate, options = {}) {
  return withSafeFile(root, candidate, options, async (handle, info) => ({
    info,
    bytes: (options.maxBytes ?? Infinity) === Infinity ? await handle.readFile()
      : await readFileSnapshot(handle, Number(info.size), path.relative(root, candidate)),
  }));
}

export async function replaceSafeFile(root, candidate, content) {
  const original = await assertRegularFileWithin({ root, candidate });
  const temporary = path.join(path.dirname(candidate), "." + path.basename(candidate) + "." + randomUUID() + ".tmp");
  await assertRegularFileWithin({ root, candidate: temporary });
  const handle = await open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(content);
      if (original) await handle.chmod(Number(original.mode & 0o777n));
      await handle.sync();
    } finally {
      await handle.close();
    }
    const current = await assertRegularFileWithin({ root, candidate });
    if (!sameFile(original, current)) {
      throw new Error("file changed before replacement: " + path.relative(root, candidate));
    }
    await rename(temporary, candidate);
  } finally {
    await rm(temporary, { force: true });
  }
}
