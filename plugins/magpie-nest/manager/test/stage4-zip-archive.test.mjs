import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { extractZipArchive, crc32, ERROR_CODES } from "../src/index.js";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "nest-zip-test-"));
}

/** Minimal classic ZIP writer used only by tests. */
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? "", "utf8");
    const method = entry.rawMethod ?? (entry.deflate ? 8 : 0);
    if (entry.rawCompressed) {
      // used to build corrupt archives deliberately
    }
    const compressed = entry.rawCompressed ?? (method === 8 ? zlib.deflateRawSync(data) : data);
    const crc = entry.crcOverride ?? crc32(data);
    const flags = entry.flags ?? 0x0800;
    const mode = entry.mode ?? (entry.name.endsWith("/") ? 0o040755 : 0o100644);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.uncompressedSizeOverride ?? data.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, name, compressed);
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.uncompressedSizeOverride ?? data.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE((mode << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, name);
    offset += localHeader.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function expectFail(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, ERROR_CODES.ENGINE_VERIFICATION_FAILED);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

test("extracts nested stored and deflated files with hashes and modes", () => {
  const dir = makeTempDir();
  try {
    const zip = buildZip([
      { name: "bin/", data: "", mode: 0o040755 },
      { name: "bin/tool", data: "#!/bin/sh\necho hi\n", deflate: true, mode: 0o100755 },
      { name: "lib/readme.txt", data: "hello nest", mode: 0o100644 },
      { name: "empty.txt", data: "" },
    ]);
    const result = extractZipArchive({ zipBuffer: zip, destinationDir: path.join(dir, "out") });
    assert.deepEqual(result.files.map((file) => file.path).sort(), ["bin/tool", "empty.txt", "lib/readme.txt"]);
    const tool = result.files.find((file) => file.path === "bin/tool");
    assert.equal(tool.executable, true);
    assert.equal(tool.sha256, createHash("sha256").update("#!/bin/sh\necho hi\n").digest("hex"));
    const readme = result.files.find((file) => file.path === "lib/readme.txt");
    assert.equal(readme.executable, false);
    assert.equal(readme.sizeBytes, 10);
    assert.equal(fs.readFileSync(path.join(dir, "out", "lib", "readme.txt"), "utf8"), "hello nest");
    assert.deepEqual(result.symlinks, []);
    assert.deepEqual(result.directories, ["bin"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects zip-slip paths, absolute paths and duplicates", () => {
  const dir = makeTempDir();
  try {
    for (const name of ["../evil.txt", "a/../../evil.txt", "/abs.txt", "C:/win.txt", "a/./b.txt"]) {
      expectFail(() => extractZipArchive({ zipBuffer: buildZip([{ name, data: "x" }]), destinationDir: dir }), /unsafe path/);
    }
    expectFail(
      () => extractZipArchive({ zipBuffer: buildZip([{ name: "A.txt", data: "1" }, { name: "a.txt", data: "2" }]), destinationDir: dir }),
      /duplicate/,
    );
    assert.equal(fs.existsSync(path.join(dir, "evil.txt")), false);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects escaping symlinks and accepts contained symlinks", () => {
  const dir = makeTempDir();
  try {
    const escaping = buildZip([{ name: "link", data: "../../etc/passwd", mode: 0o120777 }]);
    expectFail(() => extractZipArchive({ zipBuffer: escaping, destinationDir: path.join(dir, "a") }), /escapes the install directory/);
    const absolute = buildZip([{ name: "link", data: "/etc/passwd", mode: 0o120777 }]);
    expectFail(() => extractZipArchive({ zipBuffer: absolute, destinationDir: path.join(dir, "b") }), /must be relative/);
    const nested = buildZip([{ name: "d", data: "../../../outside", mode: 0o120777 }]);
    expectFail(() => extractZipArchive({ zipBuffer: nested, destinationDir: path.join(dir, "c") }), /escapes/);

    const ok = buildZip([
      { name: "versions/1/bin/tool", data: "bin", mode: 0o100755 },
      { name: "current", data: "versions/1", mode: 0o120777 },
    ]);
    const result = extractZipArchive({ zipBuffer: ok, destinationDir: path.join(dir, "ok") });
    assert.deepEqual(result.symlinks, [{ path: "current", target: "versions/1" }]);
    assert.equal(fs.readlinkSync(path.join(dir, "ok", "current")), "versions/1");
    assert.equal(fs.existsSync(path.join(dir, "a", "link")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects entries nested under a symlink", () => {
  const dir = makeTempDir();
  try {
    const zip = buildZip([
      { name: "link", data: "inner", mode: 0o120777 },
      { name: "link/evil.txt", data: "x" },
    ]);
    expectFail(() => extractZipArchive({ zipBuffer: zip, destinationDir: dir }), /nested under a symlink/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects corrupt checksums, truncated deflate and size inconsistencies", () => {
  const dir = makeTempDir();
  try {
    expectFail(
      () => extractZipArchive({ zipBuffer: buildZip([{ name: "a.txt", data: "hello", crcOverride: 12345 }]), destinationDir: dir }),
      /CRC/,
    );
    expectFail(
      () => extractZipArchive({ zipBuffer: buildZip([{ name: "a.txt", data: "hello world", rawCompressed: Buffer.from([1, 2, 3]) , rawMethod: 8 }]), destinationDir: dir }),
      /could not be inflated/,
    );
    expectFail(
      () => extractZipArchive({ zipBuffer: buildZip([{ name: "a.txt", data: "hello", uncompressedSizeOverride: 99 }]), destinationDir: dir }),
      /stored sizes/,
    );
    expectFail(
      () => extractZipArchive({ zipBuffer: buildZip([{ name: "a.txt", data: "hello", rawMethod: 9 }]), destinationDir: dir }),
      /unsupported compression method/,
    );
    expectFail(
      () => extractZipArchive({ zipBuffer: buildZip([{ name: "a.txt", data: "hello", flags: 0x0001 }]), destinationDir: dir }),
      /encrypted/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("enforces file count and size budgets", () => {
  const dir = makeTempDir();
  try {
    const zip = buildZip([
      { name: "one.txt", data: "12345" },
      { name: "two.txt", data: "67890" },
    ]);
    expectFail(() => extractZipArchive({ zipBuffer: zip, destinationDir: dir, maxFiles: 1 }), /too many entries/);
    expectFail(() => extractZipArchive({ zipBuffer: zip, destinationDir: dir, maxBytes: 8 }), /size budget/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
