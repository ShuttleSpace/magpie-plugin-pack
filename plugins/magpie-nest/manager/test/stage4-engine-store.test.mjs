import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  ERROR_CODES,
  cloneDefaults,
  createEngineStore,
  resolveEngineStoreRoot,
  detectSystemChrome,
  systemChromeCandidates,
  crc32,
} from "../src/index.js";

const PLATFORM = process.platform;
const ARCH = process.arch;
const FIXED_NOW = () => new Date("2026-12-22T00:00:00.000Z");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "nest-engine-test-"));
}

function configWith(mutator = () => {}) {
  const config = cloneDefaults();
  mutator(config.browserRuntime);
  return config;
}

function makeBundle(bundleDirectory, {
  engineId = "playwright-chromium",
  version = "1.0.0",
  platform = PLATFORM,
  arch = ARCH,
  license = { id: "Apache-2.0", url: "https://example.invalid/license" },
  checksumSource = "publisher",
  executablePath = "bin/browser",
  files = { "bin/browser": "#!/bin/sh\necho browser\n", "lib/data.txt": "payload" },
  mutateManifest = (manifest) => manifest,
} = {}) {
  const payloadDirectory = path.join(bundleDirectory, "payload");
  fs.mkdirSync(payloadDirectory, { recursive: true });
  const declared = [];
  for (const [filePath, content] of Object.entries(files)) {
    const target = path.join(payloadDirectory, ...filePath.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    if (filePath === executablePath) fs.chmodSync(target, 0o755);
    declared.push({ path: filePath, sha256: sha256(content), sizeBytes: Buffer.byteLength(content) });
  }
  const manifest = mutateManifest({
    engineId,
    version,
    platform,
    arch,
    url: "https://example.invalid/artifacts/bundle.zip",
    checksum: sha256("bundle-descriptor"),
    checksumSource,
    sizeBytes: null,
    license,
    executablePath,
    files: declared,
  });
  fs.writeFileSync(path.join(bundleDirectory, "engine-manifest.json"), JSON.stringify(manifest));
  return manifest;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? "", "utf8");
    const mode = entry.mode ?? (entry.name.endsWith("/") ? 0o040755 : 0o100644);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(crc32(data), 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localParts.push(localHeader, name, data);
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(crc32(data), 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE((mode << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, name);
    offset += localHeader.length + name.length + data.length;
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

function fakeFetch(payload, options = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    if (options.throwError) throw new Error("network down");
    if (options.status && options.status !== 200) return new Response("nope", { status: options.status });
    const body = typeof payload === "function" ? payload(url) : payload;
    return new Response(body, { status: 200, headers: { "content-type": "application/octet-stream" } });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function expectCode(error, code) {
  assert.equal(error.code, code);
  return true;
}

function downloadDescriptor(bytes, overrides = {}) {
  return {
    engineId: "playwright-chromium",
    version: "1.0.0",
    platform: PLATFORM,
    arch: ARCH,
    url: "https://example.invalid/artifacts/browser.zip",
    checksum: sha256(bytes),
    checksumSource: "publisher",
    sizeBytes: bytes.length,
    license: { id: "BSD-3-Clause", url: "https://example.invalid/license" },
    executablePath: "bin/browser",
    ...overrides,
  };
}

test("bundle install records a managed manifest, verifies and resolves the executable", async () => {
  const root = makeTempDir();
  try {
    const bundleDir = path.join(root, "bundle");
    makeBundle(bundleDir);
    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH });

    assert.equal(store.listEngines().find((engine) => engine.engineId === "playwright-chromium").status, "missing");
    const manifest = await store.installBundle({ engineId: "playwright-chromium", bundleDirectory: bundleDir });
    assert.equal(manifest.engineId, "playwright-chromium");
    assert.equal(manifest.version, "1.0.0");
    assert.equal(manifest.ownership, "managed-runtime-store");
    assert.equal(manifest.active, true);
    assert.equal(manifest.executablePath, "bin/browser");
    assert.equal(manifest.installedAt, "2026-12-22T00:00:00.000Z");
    assert.equal(manifest.files.length, 2);
    assert.equal(manifest.license.id, "Apache-2.0");

    const listed = store.listEngines().find((engine) => engine.engineId === "playwright-chromium");
    assert.equal(listed.status, "installed");
    assert.equal(listed.activeVersion, "1.0.0");
    assert.equal(listed.previousVersion, null);
    assert.equal(listed.ownership, "managed-runtime-store");

    const verified = await store.verifyEngine({ engineId: "playwright-chromium" });
    assert.deepEqual(verified, { ok: true, engineId: "playwright-chromium", version: "1.0.0", filesVerified: 2, symlinksVerified: 0 });

    const active = store.getActiveEngine({ engineId: "playwright-chromium" });
    assert.equal(active.executablePath, path.join(root, "store", "engines", "playwright-chromium", "versions", "1.0.0", "bin", "browser"));
    assert.ok(fs.existsSync(active.executablePath));
    assert.equal(fs.readFileSync(active.executablePath, "utf8"), "#!/bin/sh\necho browser\n");

    const state = JSON.parse(fs.readFileSync(path.join(root, "store", "engines", "playwright-chromium", "state.json"), "utf8"));
    assert.equal(state.activeVersion, "1.0.0");
    assert.equal(state.previousVersion, null);
    assert.equal(fs.readdirSync(path.join(root, "store", ".staging")).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("bundle install rejects tampered, undeclared, missing and vulnerable bundles without installing", async () => {
  const root = makeTempDir();
  try {
    const base = path.join(root, "bundle");
    makeBundle(base);
    fs.writeFileSync(path.join(base, "payload", "lib", "data.txt"), "tampered");
    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH });
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: base }), (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED));

    const undeclared = path.join(root, "undeclared");
    makeBundle(undeclared);
    fs.writeFileSync(path.join(undeclared, "payload", "extra.txt"), "extra");
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: undeclared }), (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED));

    const missing = path.join(root, "missing");
    makeBundle(missing);
    fs.rmSync(path.join(missing, "payload", "lib", "data.txt"));
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: missing }), (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED));

    const symlink = path.join(root, "symlink");
    makeBundle(symlink);
    fs.symlinkSync("/etc/hosts", path.join(symlink, "payload", "lib", "link.txt"));
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: symlink }), (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED));

    const wrongExecutable = path.join(root, "wrong-exe");
    makeBundle(wrongExecutable, { executablePath: "bin/not-listed" });
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: wrongExecutable }), (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED));

    assert.equal(store.listEngines().find((engine) => engine.engineId === "playwright-chromium").status, "missing");
    assert.equal(fs.existsSync(path.join(root, "store", "engines", "playwright-chromium", "state.json")), false);
    assert.deepEqual(fs.readdirSync(path.join(root, "store", ".staging")), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("policy gates reject disabled, system, pinned, platform, license and duplicate installs", async () => {
  const root = makeTempDir();
  try {
    const bundle = path.join(root, "bundle");
    makeBundle(bundle);
    const disabledStore = createEngineStore({
      config: configWith((runtime) => { runtime.engines["playwright-chromium"].enabled = false; runtime.defaultEngine = "system-chrome"; }),
      rootDir: path.join(root, "disabled"), platform: PLATFORM, arch: ARCH,
    });
    await assert.rejects(disabledStore.installBundle({ engineId: "playwright-chromium", bundleDirectory: bundle }), (error) => expectCode(error, ERROR_CODES.ENGINE_DISABLED));

    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), platform: PLATFORM, arch: ARCH });
    await assert.rejects(store.installBundle({ engineId: "system-chrome", bundleDirectory: bundle }), (error) => expectCode(error, ERROR_CODES.ENGINE_UNSUPPORTED));

    const unknownLicenseBundle = path.join(root, "unknown-license");
    makeBundle(unknownLicenseBundle, { license: null });
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: unknownLicenseBundle }), (error) => expectCode(error, ERROR_CODES.ENGINE_LICENSE_UNKNOWN));

    const platformBundle = path.join(root, "platform");
    makeBundle(platformBundle, { platform: PLATFORM === "darwin" ? "linux" : "darwin" });
    await assert.rejects(store.installBundle({ engineId: "playwright-chromium", bundleDirectory: platformBundle }), (error) => expectCode(error, ERROR_CODES.ENGINE_UNSUPPORTED));

    const pinnedConfig = configWith((runtime) => {
      runtime.engines["chrome-for-testing"].enabled = true;
      runtime.engines["chrome-for-testing"].version = "131.0.0";
    });
    const pinnedStore = createEngineStore({ config: pinnedConfig, rootDir: path.join(root, "pinned"), platform: PLATFORM, arch: ARCH });
    const cftBundle = path.join(root, "cft");
    makeBundle(cftBundle, { engineId: "chrome-for-testing", version: "130.0.0", executablePath: "bin/browser" });
    await assert.rejects(pinnedStore.installBundle({ engineId: "chrome-for-testing", bundleDirectory: cftBundle }), (error) => expectCode(error, ERROR_CODES.INVALID_REQUEST));
    const cftOk = path.join(root, "cft-ok");
    makeBundle(cftOk, { engineId: "chrome-for-testing", version: "131.0.0" });
    await pinnedStore.installBundle({ engineId: "chrome-for-testing", bundleDirectory: cftOk });
    await assert.rejects(pinnedStore.installBundle({ engineId: "chrome-for-testing", bundleDirectory: cftOk }), (error) => expectCode(error, ERROR_CODES.ENGINE_ALREADY_INSTALLED));

    const noAcquire = createEngineStore({
      config: configWith((runtime) => { runtime.acquisition.mode = "disabled"; }),
      rootDir: path.join(root, "no-acquire"), platform: PLATFORM, arch: ARCH,
    });
    await assert.rejects(
      noAcquire.installDownload({ engineId: "playwright-chromium", descriptor: downloadDescriptor(Buffer.from("x")) }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_UNSUPPORTED),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("download install verifies publisher checksum, extracts a zip and enforces declared files", async () => {
  const root = makeTempDir();
  try {
    const zip = buildZip([
      { name: "bin/browser", data: "browser-binary", mode: 0o100755 },
      { name: "lib/data.txt", data: "data" },
    ]);
    const fetchImpl = fakeFetch(zip);
    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, fetchImpl });
    const descriptor = downloadDescriptor(zip, {
      files: [
        { path: "bin/browser", sha256: sha256("browser-binary"), sizeBytes: 14 },
        { path: "lib/data.txt", sha256: sha256("data"), sizeBytes: 4 },
      ],
    });
    const manifest = await store.installDownload({ engineId: "playwright-chromium", descriptor });
    assert.equal(manifest.version, "1.0.0");
    assert.equal(manifest.checksumSource, "publisher");
    assert.equal(manifest.sourceUrl, descriptor.url);
    assert.deepEqual(manifest.files.map((file) => file.path), ["bin/browser", "lib/data.txt"]);
    assert.equal(fetchImpl.calls.length, 1);
    assert.equal(fetchImpl.calls[0][0], descriptor.url);
    const verified = await store.verifyEngine({ engineId: "playwright-chromium" });
    assert.equal(verified.ok, true);
    assert.equal(verified.filesVerified, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("download install rejects checksum mismatch, hash-only sources, bad status and declared-file drift", async () => {
  const root = makeTempDir();
  try {
    const zip = buildZip([{ name: "bin/browser", data: "browser-binary", mode: 0o100755 }]);
    const makeStore = (fetchImpl) => createEngineStore({ config: configWith(), rootDir: path.join(root, `store-${Math.random().toString(16).slice(2)}`), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, fetchImpl });

    await assert.rejects(
      makeStore(fakeFetch(zip)).installDownload({ engineId: "playwright-chromium", descriptor: downloadDescriptor(zip, { checksum: "0".repeat(64) }) }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED),
    );
    await assert.rejects(
      makeStore(fakeFetch(zip)).installDownload({ engineId: "playwright-chromium", descriptor: downloadDescriptor(zip, { checksumSource: "local-hash-only" }) }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED),
    );
    await assert.rejects(
      makeStore(fakeFetch(zip, { status: 404 })).installDownload({ engineId: "playwright-chromium", descriptor: downloadDescriptor(zip) }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_DOWNLOAD_FAILED),
    );
    await assert.rejects(
      makeStore(fakeFetch(zip, { throwError: true })).installDownload({ engineId: "playwright-chromium", descriptor: downloadDescriptor(zip) }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_DOWNLOAD_FAILED),
    );
    await assert.rejects(
      makeStore(fakeFetch(zip)).installDownload({
        engineId: "playwright-chromium",
        descriptor: downloadDescriptor(zip, { files: [{ path: "bin/browser", sha256: sha256("other"), sizeBytes: 14 }] }),
      }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED),
    );
    await assert.rejects(
      makeStore(fakeFetch(zip)).installDownload({ engineId: "playwright-chromium", descriptor: downloadDescriptor(zip, { sizeBytes: 1 }) }),
      (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("single-file download installs an executable artifact", async () => {
  const root = makeTempDir();
  try {
    const binary = Buffer.from("#!/bin/sh\necho lightpanda\n");
    const config = configWith((runtime) => {
      runtime.engines.lightpanda.enabled = true;
      runtime.engines.lightpanda.version = "0.2.3";
    });
    const store = createEngineStore({ config, rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, fetchImpl: fakeFetch(binary) });
    const manifest = await store.installDownload({
      engineId: "lightpanda",
      descriptor: {
        engineId: "lightpanda",
        version: "0.2.3",
        platform: PLATFORM,
        arch: ARCH,
        url: "https://example.invalid/lightpanda/lightpanda",
        checksum: sha256(binary),
        checksumSource: "publisher",
        sizeBytes: binary.length,
        license: { id: "Apache-2.0", url: "https://example.invalid/license" },
        executablePath: "lightpanda",
      },
    });
    assert.deepEqual(manifest.files, [{ path: "lightpanda", sha256: sha256(binary), sizeBytes: binary.length }]);
    const active = store.getActiveEngine({ engineId: "lightpanda" });
    const stats = fs.statSync(active.executablePath);
    assert.equal(stats.mode & 0o111, 0o111);
    assert.equal((await store.verifyEngine({ engineId: "lightpanda" })).ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("verifyEngine reports tampered, missing and undeclared files; upgrade and rollback swap versions", async () => {
  const root = makeTempDir();
  try {
    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH });
    const v1 = path.join(root, "bundle-v1");
    makeBundle(v1, { version: "1.0.0", files: { "bin/browser": "v1-binary", "lib/v1.txt": "one" } });
    await store.installBundle({ engineId: "playwright-chromium", bundleDirectory: v1 });
    const v2 = path.join(root, "bundle-v2");
    makeBundle(v2, { version: "2.0.0", files: { "bin/browser": "v2-binary", "lib/v2.txt": "two" } });
    const manifestV2 = await store.installBundle({ engineId: "playwright-chromium", bundleDirectory: v2 });
    assert.equal(manifestV2.version, "2.0.0");
    assert.equal(manifestV2.active, true);

    let listed = store.listEngines().find((engine) => engine.engineId === "playwright-chromium");
    assert.equal(listed.activeVersion, "2.0.0");
    assert.equal(listed.previousVersion, "1.0.0");
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, "store", "engines", "playwright-chromium", "versions", "1.0.0", ".nest-manifest.json"), "utf8")).active, false);

    const rolled = await store.rollbackEngine({ engineId: "playwright-chromium" });
    assert.equal(rolled.version, "1.0.0");
    assert.equal(rolled.active, true);
    listed = store.listEngines().find((engine) => engine.engineId === "playwright-chromium");
    assert.equal(listed.activeVersion, "1.0.0");
    assert.equal(listed.previousVersion, "2.0.0");
    assert.equal((await store.verifyEngine({ engineId: "playwright-chromium" })).ok, true);

    const active = store.getActiveEngine({ engineId: "playwright-chromium" });
    fs.writeFileSync(path.join(active.versionDirectory, "bin", "browser"), "v1-BINARY");
    const tampered = await store.verifyEngine({ engineId: "playwright-chromium" });
    assert.equal(tampered.ok, false);
    assert.match(tampered.reason, /checksum mismatch/);
    fs.writeFileSync(path.join(active.versionDirectory, "bin", "browser"), "v1-binary");
    fs.writeFileSync(path.join(active.versionDirectory, "lib", "extra.txt"), "extra");
    const extra = await store.verifyEngine({ engineId: "playwright-chromium" });
    assert.equal(extra.ok, false);
    assert.match(extra.reason, /undeclared file/);
    fs.rmSync(path.join(active.versionDirectory, "lib", "extra.txt"));
    fs.rmSync(path.join(active.versionDirectory, "lib", "v1.txt"));
    const missing = await store.verifyEngine({ engineId: "playwright-chromium" });
    assert.equal(missing.ok, false);
    assert.match(missing.reason, /missing/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rollback without a previous version, uninstall and unknown-engine errors", async () => {
  const root = makeTempDir();
  try {
    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH });
    await assert.rejects(store.rollbackEngine({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NO_ROLLBACK));
    await assert.rejects(store.verifyEngine({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NOT_INSTALLED));
    assert.throws(() => store.getActiveEngine({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NOT_INSTALLED));
    assert.throws(() => store.uninstallEngine({ engineId: "system-chrome" }), (error) => expectCode(error, ERROR_CODES.ENGINE_UNSUPPORTED));
    assert.throws(() => store.uninstallEngine({ engineId: "obscura" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NOT_INSTALLED));
    assert.throws(() => store.getActiveEngine({ engineId: "system-chrome" }), (error) => expectCode(error, ERROR_CODES.ENGINE_UNSUPPORTED));
    const unknownBundle = path.join(root, "unknown-bundle");
    makeBundle(unknownBundle, { engineId: "unknown-engine", executablePath: "bin/browser" });
    await assert.rejects(store.installBundle({ engineId: "unknown-engine", bundleDirectory: unknownBundle }), (error) => expectCode(error, ERROR_CODES.INVALID_CONTRACT));

    const bundle = path.join(root, "bundle");
    makeBundle(bundle);
    await store.installBundle({ engineId: "playwright-chromium", bundleDirectory: bundle });
    assert.deepEqual(store.uninstallEngine({ engineId: "playwright-chromium" }), { engineId: "playwright-chromium", removed: true });
    assert.equal(store.listEngines().find((engine) => engine.engineId === "playwright-chromium").status, "missing");
    await assert.rejects(store.verifyEngine({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NOT_INSTALLED));
    assert.throws(() => store.uninstallEngine({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NOT_INSTALLED));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("listEngines reports system Chrome detection read-only and never installs it", () => {
  const config = configWith();
  const detectedStore = createEngineStore({
    config,
    rootDir: path.join(os.tmpdir(), "nest-engine-unused"),
    platform: PLATFORM,
    arch: ARCH,
    detectSystemChrome: () => ({ engineId: "system-chrome", ownership: "system-detected-read-only", found: true, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", version: "131.0.1", source: "detected", platform: PLATFORM }),
  });
  const detected = detectedStore.listEngines().find((engine) => engine.engineId === "system-chrome");
  assert.equal(detected.management, "system");
  assert.equal(detected.ownership, "system-detected-read-only");
  assert.equal(detected.status, "detected");
  assert.equal(detected.version, "131.0.1");
  assert.equal(detected.executablePath, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");

  const missingStore = createEngineStore({
    config,
    rootDir: path.join(os.tmpdir(), "nest-engine-unused"),
    platform: PLATFORM,
    arch: ARCH,
    detectSystemChrome: () => ({ engineId: "system-chrome", ownership: "system-detected-read-only", found: false, executablePath: null, version: null, source: null, platform: PLATFORM }),
  });
  const missing = missingStore.listEngines().find((engine) => engine.engineId === "system-chrome");
  assert.equal(missing.status, "missing");
  assert.equal(missing.executablePath, null);
});

test("preferredEngine prefers detected system Chrome, then an installed engine, else the single download candidate", async () => {
  const root = makeTempDir();
  const missingDetect = () => ({ engineId: "system-chrome", ownership: "system-detected-read-only", found: false, executablePath: null, version: null, source: null, platform: PLATFORM });
  const detectedDetect = () => ({ engineId: "system-chrome", ownership: "system-detected-read-only", found: true, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", version: "131.0.1", source: "detected", platform: PLATFORM });
  try {
    const store = createEngineStore({ config: configWith(), rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, detectSystemChrome: missingDetect });
    assert.deepEqual(store.preferredEngine(), { engineId: "playwright-chromium", source: "download-required", requiresDownload: true });

    const detectedStore = createEngineStore({ config: configWith(), rootDir: path.join(root, "store-detected"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, detectSystemChrome: detectedDetect });
    assert.deepEqual(detectedStore.preferredEngine(), { engineId: "system-chrome", source: "system", requiresDownload: false });

    const bundleDir = path.join(root, "bundle");
    makeBundle(bundleDir);
    await store.installBundle({ engineId: "playwright-chromium", bundleDirectory: bundleDir });
    assert.deepEqual(store.preferredEngine(), { engineId: "playwright-chromium", source: "installed", requiresDownload: false });

    const systemDisabled = createEngineStore({
      config: configWith((runtime) => { runtime.engines["system-chrome"].enabled = false; }),
      rootDir: path.join(root, "store"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, detectSystemChrome: detectedDetect,
    });
    assert.equal(systemDisabled.preferredEngine().source, "installed");

    const noneEnabled = createEngineStore({
      config: configWith((runtime) => { runtime.defaultEngine = "system-chrome"; runtime.engines["playwright-chromium"].enabled = false; }),
      rootDir: path.join(root, "store-none"), now: FIXED_NOW, platform: PLATFORM, arch: ARCH, detectSystemChrome: missingDetect,
    });
    assert.equal(noneEnabled.preferredEngine(), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resolveEngineStoreRoot honours the environment override and per-OS defaults", () => {
  assert.equal(resolveEngineStoreRoot({ env: { MAGPIE_NEST_RUNTIME_DIR: "/tmp/nest-runtime" }, platform: "darwin", home: "/Users/x" }), path.resolve("/tmp/nest-runtime"));
  assert.equal(resolveEngineStoreRoot({ env: {}, platform: "darwin", home: "/Users/x" }), "/Users/x/Library/Application Support/magpie-nest/browser-runtime");
  assert.equal(resolveEngineStoreRoot({ env: {}, platform: "linux", home: "/home/x" }), "/home/x/.local/share/magpie-nest/browser-runtime");
  assert.equal(resolveEngineStoreRoot({ env: { XDG_DATA_HOME: "/data" }, platform: "linux", home: "/home/x" }), "/data/magpie-nest/browser-runtime");
  assert.equal(resolveEngineStoreRoot({ env: { LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" }, platform: "win32", home: "C:\\Users\\x" }), path.join("C:\\Users\\x\\AppData\\Local", "magpie-nest", "browser-runtime"));
});

test("system Chrome detection is read-only and honours the explicit override", () => {
  const root = makeTempDir();
  try {
    const fakeChrome = path.join(root, "chrome");
    fs.writeFileSync(fakeChrome, "binary");
    const viaOverride = detectSystemChrome({ platform: PLATFORM, env: { MAGPIE_NEST_SYSTEM_CHROME: fakeChrome, PATH: "" } });
    assert.equal(viaOverride.found, true);
    assert.equal(viaOverride.source, "override");
    assert.equal(viaOverride.executablePath, fakeChrome);
    assert.equal(viaOverride.ownership, "system-detected-read-only");
    assert.equal(fs.readFileSync(fakeChrome, "utf8"), "binary");

    const invalidOverride = detectSystemChrome({ platform: PLATFORM, env: { MAGPIE_NEST_SYSTEM_CHROME: path.join(root, "missing") } });
    assert.equal(invalidOverride.found, false);
    assert.equal(invalidOverride.executablePath, null);
    assert.equal(invalidOverride.ownership, "system-detected-read-only");

    const linuxCandidates = systemChromeCandidates({ platform: "linux", env: { PATH: "/usr/local/bin:/opt/bin" } });
    assert.ok(linuxCandidates.includes("/usr/bin/google-chrome"));
    assert.ok(linuxCandidates.includes("/usr/local/bin/chromium"));
    const darwinCandidates = systemChromeCandidates({ platform: "darwin", env: {} });
    assert.ok(darwinCandidates.includes("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
