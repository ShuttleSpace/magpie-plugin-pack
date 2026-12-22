import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { ContractError, ERROR_CODES } from "./contracts/runtime-errors.js";
import { assertSafeRelativePath } from "./contracts/engine-artifact.js";

/**
 * Minimal, strict ZIP reader for engine artifacts (methods store/deflate,
 * classic ZIP only). It is not a general-purpose unzipper: ZIP64, encryption,
 * special file types and archive-relative escapes are rejected.
 */

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const S_IFLNK = 0o120000;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function fail(message) {
  return new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, message);
}

function findEndOfCentralDirectory(buffer) {
  const stop = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= stop; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      const commentLength = buffer.readUInt16LE(i + 20);
      if (i + 22 + commentLength === buffer.length) return i;
    }
  }
  return -1;
}

function decodeUtf8Name(bytes) {
  const name = bytes.toString("utf8");
  if (name.includes("\u0000")) throw fail("archive entry name contains a NUL byte");
  return name.replaceAll("\\", "/");
}

function assertSafeSymlinkTarget(entryPath, target) {
  if (!target || target.length > 1024 || target.includes("\u0000")) {
    throw fail(`archive symlink ${entryPath} has an invalid target`);
  }
  if (target.startsWith("/") || target.startsWith("\\") || /^[A-Za-z]:/.test(target)) {
    throw fail(`archive symlink ${entryPath} must be relative`);
  }
  const directory = path.posix.dirname(entryPath);
  const resolved = path.posix.normalize(path.posix.join(directory === "." ? "" : directory, target));
  if (!resolved || resolved === ".." || resolved.startsWith("../") || resolved.startsWith("/")) {
    throw fail(`archive symlink ${entryPath} escapes the install directory`);
  }
}

function readEntries(buffer, maxFiles) {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw fail("archive is missing its central directory");
  const diskNumber = buffer.readUInt16LE(eocd + 4);
  const centralDisk = buffer.readUInt16LE(eocd + 6);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (diskNumber !== 0 || centralDisk !== 0) throw fail("multi-disk archives are not supported");
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw fail("ZIP64 archives are not supported");
  }
  if (entryCount > maxFiles) throw fail("archive contains too many entries");
  if (centralOffset + centralSize > buffer.length) throw fail("archive central directory is out of bounds");

  const entries = [];
  let position = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (position + 46 > buffer.length || buffer.readUInt32LE(position) !== CENTRAL_SIG) {
      throw fail("archive central directory entry is corrupt");
    }
    const flags = buffer.readUInt16LE(position + 8);
    const method = buffer.readUInt16LE(position + 10);
    const crc = buffer.readUInt32LE(position + 16);
    const compressedSize = buffer.readUInt32LE(position + 20);
    const uncompressedSize = buffer.readUInt32LE(position + 24);
    const nameLength = buffer.readUInt16LE(position + 28);
    const extraLength = buffer.readUInt16LE(position + 30);
    const commentLength = buffer.readUInt16LE(position + 32);
    const externalAttrs = buffer.readUInt32LE(position + 38);
    const localOffset = buffer.readUInt32LE(position + 42);
    const next = position + 46 + nameLength + extraLength + commentLength;
    if (next > buffer.length) throw fail("archive central directory entry is truncated");
    if (flags & 0x0001 || flags & 0x0040) throw fail("encrypted archives are not supported");
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw fail("ZIP64 archives are not supported");
    }
    const rawName = decodeUtf8Name(buffer.subarray(position + 46, position + 46 + nameLength));
    const isDirectory = rawName.endsWith("/");
    const normalizedName = isDirectory ? rawName.slice(0, -1) : rawName;
    let safeName;
    try {
      safeName = assertSafeRelativePath(normalizedName, "archive entry");
    } catch {
      throw fail("archive entry has an unsafe path");
    }
    const unixMode = (externalAttrs >>> 16) & 0xffff;
    const fileType = unixMode & S_IFMT;
    if (fileType !== 0 && fileType !== S_IFREG && fileType !== S_IFDIR && fileType !== S_IFLNK) {
      throw fail(`archive entry ${safeName} is not a regular file, directory or symlink`);
    }
    const symlink = !isDirectory && fileType === S_IFLNK;
    entries.push({
      name: safeName,
      rawName,
      isDirectory: isDirectory || fileType === S_IFDIR,
      symlink,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      unixMode,
      localOffset,
    });
    position = next;
  }
  return entries;
}

function extractEntry(buffer, entry, maxOutput) {
  if (entry.localOffset + 30 > buffer.length || buffer.readUInt32LE(entry.localOffset) !== LOCAL_SIG) {
    throw fail(`archive entry ${entry.name} has an invalid local header`);
  }
  const localNameLength = buffer.readUInt16LE(entry.localOffset + 26);
  const localExtraLength = buffer.readUInt16LE(entry.localOffset + 28);
  const dataStart = entry.localOffset + 30 + localNameLength + localExtraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) throw fail(`archive entry ${entry.name} is truncated`);
  const localName = decodeUtf8Name(buffer.subarray(entry.localOffset + 30, entry.localOffset + 30 + localNameLength));
  if (localName !== entry.rawName) throw fail(`archive entry ${entry.name} has a mismatched local header`);
  const compressed = buffer.subarray(dataStart, dataEnd);
  let content;
  if (entry.uncompressedSize === 0 && entry.compressedSize === 0) {
    content = Buffer.alloc(0);
  } else if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize) {
      throw fail(`archive entry ${entry.name} has inconsistent stored sizes`);
    }
    content = compressed;
  } else if (entry.method === 8) {
    try {
      content = zlib.inflateRawSync(compressed, { maxOutputLength: Math.max(1, maxOutput) });
    } catch {
      throw fail(`archive entry ${entry.name} could not be inflated`);
    }
  } else {
    throw fail(`archive entry ${entry.name} uses an unsupported compression method`);
  }
  if (content.length !== entry.uncompressedSize) {
    throw fail(`archive entry ${entry.name} has an inconsistent uncompressed size`);
  }
  if (crc32(content) !== entry.crc) throw fail(`archive entry ${entry.name} failed its CRC check`);
  return content;
}

/**
 * Extract a ZIP buffer into an empty destination directory, validating every
 * path, link target, size budget and CRC before anything is written.
 * @param {{zipBuffer: Buffer, destinationDir: string, maxFiles?: number, maxBytes?: number}} options
 */
export function extractZipArchive({ zipBuffer, destinationDir, maxFiles = 20000, maxBytes = 2 * 1024 * 1024 * 1024 }) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) throw fail("archive is not a valid ZIP file");
  const entries = readEntries(zipBuffer, maxFiles);
  const root = path.resolve(destinationDir);
  fs.mkdirSync(root, { recursive: true });

  const seen = new Set();
  const planned = [];
  const symlinkPaths = new Set();
  for (const entry of entries) {
    const key = entry.name.toLowerCase();
    if (seen.has(key)) throw fail(`archive contains a duplicate entry: ${entry.name}`);
    seen.add(key);
    if (entry.symlink) symlinkPaths.add(entry.name);
    planned.push(entry);
  }
  for (const entry of planned) {
    let ancestor = path.posix.dirname(entry.name);
    while (ancestor && ancestor !== ".") {
      if (symlinkPaths.has(ancestor)) throw fail(`archive entry ${entry.name} is nested under a symlink`);
      ancestor = path.posix.dirname(ancestor);
    }
  }
  if (symlinkPaths.size > 0 && planned.some((entry) => entry.symlink && [...symlinkPaths].some((link) => link !== entry.name && link.startsWith(`${entry.name}/`)))) {
    throw fail("archive contains a symlink that is an ancestor of another synlink");
  }

  const files = [];
  const symlinks = [];
  const directories = [];
  let totalBytes = 0;
  const payloads = [];
  for (const entry of planned) {
    if (entry.isDirectory) {
      directories.push(entry.name);
      continue;
    }
    if (totalBytes + entry.uncompressedSize > maxBytes) throw fail("archive exceeds the install size budget");
    const content = extractEntry(zipBuffer, entry, maxBytes - totalBytes);
    totalBytes += content.length;
    if (entry.symlink) {
      const target = content.toString("utf8");
      assertSafeSymlinkTarget(entry.name, target);
      symlinks.push({ path: entry.name, target });
      continue;
    }
    const sha256 = createHash("sha256").update(content).digest("hex");
    const rawMode = entry.unixMode & 0o777;
    const mode = (rawMode || 0o644) | 0o600;
    files.push({ path: entry.name, sha256, sizeBytes: content.length, mode, executable: (rawMode & 0o111) !== 0 });
    payloads.push({ path: entry.name, content, mode });
  }

  for (const directory of directories) {
    const target = path.join(root, ...directory.split("/"));
    fs.mkdirSync(target, { recursive: true, mode: 0o755 });
  }
  for (const payload of payloads) {
    const target = path.join(root, ...payload.path.split("/"));
    if (!target.startsWith(`${root}${path.sep}`)) throw fail("archive entry escapes the install directory");
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o755 });
    try {
      fs.writeFileSync(target, payload.content, { flag: "wx", mode: payload.mode });
    } catch (error) {
      if (error && error.code === "EEXIST") throw fail(`archive entry ${payload.path} collides with an existing file`);
      throw error;
    }
    fs.chmodSync(target, payload.mode);
  }
  for (const link of symlinks) {
    const target = path.join(root, ...link.path.split("/"));
    if (!target.startsWith(`${root}${path.sep}`)) throw fail("archive symlink escapes the install directory");
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o755 });
    fs.symlinkSync(link.target, target);
  }
  return { files, symlinks, directories };
}
