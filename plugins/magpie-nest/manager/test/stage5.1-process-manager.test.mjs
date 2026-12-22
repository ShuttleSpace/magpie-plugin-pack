import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { spawn as nodeSpawn } from "node:child_process";
import {
  ERROR_CODES,
  OWNER_TOKEN_ENV,
  cloneDefaults,
  createEngineStore,
  createBrowserProcessManager,
  sanitizeChildEnv,
  normalizeLaunchArgs,
} from "../src/index.js";

const PLATFORM = process.platform;
const ARCH = process.arch;
const POSIX_ONLY = { skip: PLATFORM === "win32" };

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "nest-process-test-"));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, { timeoutMs = 3_000, intervalMs = 20 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  return false;
}

function runtimeConfig(mutator = () => {}) {
  const config = cloneDefaults();
  config.browserRuntime.enabled = true;
  config.browserRuntime.defaultEngine = "lightpanda";
  config.browserRuntime.engines["playwright-chromium"].enabled = false;
  for (const engine of Object.values(config.browserRuntime.engines)) {
    if (engine.versionPolicy === "pinned") engine.version = "1.0.0";
  }
  mutator(config.browserRuntime);
  return config;
}

function makeBundle(bundleDirectory, {
  engineId = "lightpanda",
  version = "1.0.0",
  executablePath = "bin/engine",
  script = "#!/bin/sh\nexec sleep 30\n",
  license = { id: "Apache-2.0", url: "https://example.invalid/license" },
} = {}) {
  const payloadDirectory = path.join(bundleDirectory, "payload");
  fs.mkdirSync(payloadDirectory, { recursive: true });
  const files = { [executablePath]: script, "lib/notice.txt": "synthetic engine fixture" };
  const declared = [];
  for (const [filePath, content] of Object.entries(files)) {
    const target = path.join(payloadDirectory, ...filePath.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    if (filePath === executablePath) fs.chmodSync(target, 0o755);
    declared.push({ path: filePath, sha256: sha256(content), sizeBytes: Buffer.byteLength(content) });
  }
  const manifest = {
    engineId,
    version,
    platform: PLATFORM,
    arch: ARCH,
    url: "https://example.invalid/artifacts/bundle.zip",
    checksum: sha256(`descriptor-${engineId}-${version}`),
    checksumSource: "publisher",
    sizeBytes: null,
    license,
    executablePath,
    files: declared,
  };
  fs.writeFileSync(path.join(bundleDirectory, "engine-manifest.json"), JSON.stringify(manifest));
  return manifest;
}

async function setupStore(root, { version = "1.0.0", script, engineId = "lightpanda" } = {}) {
  const store = createEngineStore({ config: runtimeConfig((rt) => { rt.engines[engineId].enabled = true; rt.defaultEngine = engineId; }), rootDir: path.join(root, "runtime"), platform: PLATFORM, arch: ARCH });
  const bundle = path.join(root, `bundle-${version}`);
  makeBundle(bundle, { engineId, version, script, ...(script === undefined ? {} : { script }) });
  await store.installBundle({ engineId, bundleDirectory: bundle });
  return store;
}

function expectCode(error, code) {
  assert.equal(error.code, code);
  return true;
}

function findProcessEvent(events, eventName) {
  return events.find((event) => event.event === eventName);
}

test("child environment is allowlisted and reserved token wins", () => {
  const env = sanitizeChildEnv(
    { PATH: "/usr/bin", HOME: "/home/u", SECRET_TOKEN: "do-not-inherit", HTTP_PROXY: "http://proxy" },
    { ENGINE_FLAG: "1", [OWNER_TOKEN_ENV]: "hijack" },
    { [OWNER_TOKEN_ENV]: "owner-token" },
  );
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.HOME, "/home/u");
  assert.equal(env.ENGINE_FLAG, "1");
  assert.equal(env.SECRET_TOKEN, undefined);
  assert.equal(env.HTTP_PROXY, undefined);
  assert.equal(env[OWNER_TOKEN_ENV], "owner-token");
  assert.throws(() => sanitizeChildEnv({ PATH: "/usr/bin" }, { "BAD KEY": "1" }), (error) => expectCode(error, ERROR_CODES.INVALID_REQUEST));
});

test("launch arguments reject non-strings, NUL and control characters", () => {
  assert.throws(() => normalizeLaunchArgs("--flag"), (error) => expectCode(error, ERROR_CODES.INVALID_REQUEST));
  assert.throws(() => normalizeLaunchArgs([1]), (error) => expectCode(error, ERROR_CODES.INVALID_REQUEST));
  assert.throws(() => normalizeLaunchArgs(["--x\0y"]), (error) => expectCode(error, ERROR_CODES.INVALID_REQUEST));
  assert.throws(() => normalizeLaunchArgs(["--x\n--y"]), (error) => expectCode(error, ERROR_CODES.INVALID_REQUEST));
  assert.deepEqual(normalizeLaunchArgs(["a", "--flag; rm -rf /"]), ["a", "--flag; rm -rf /"]);
});

test("launch is fail-closed until runtime, policy, install, integrity and artifact trust all pass", async () => {
  const root = makeTempDir();
  try {
    const disabledConfig = cloneDefaults();
    disabledConfig.browserRuntime.engines["playwright-chromium"].enabled = false;
    disabledConfig.browserRuntime.defaultEngine = "system-chrome";
    const disabledStore = createEngineStore({ config: disabledConfig, rootDir: path.join(root, "disabled"), platform: PLATFORM, arch: ARCH });
    const disabledManager = createBrowserProcessManager({ store: disabledStore, config: disabledConfig, isArtifactTrusted: () => true });
    await assert.rejects(disabledManager.launch({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_DISABLED));

    const store = await setupStore(root);
    const config = runtimeConfig((rt) => { rt.engines.lightpanda.enabled = true; });
    const manager = createBrowserProcessManager({ store, config });
    await assert.rejects(manager.launch({ engineId: "playwright-chromium" }), (error) => expectCode(error, ERROR_CODES.ENGINE_DISABLED));
    await assert.rejects(manager.launch({ engineId: "system-chrome" }), (error) => expectCode(error, ERROR_CODES.ENGINE_UNSUPPORTED));
    await assert.rejects(manager.launch({ engineId: "obscura" }), (error) => expectCode(error, ERROR_CODES.ENGINE_DISABLED));
    await assert.rejects(manager.launch({ engineId: "lightpanda" }), (error) => expectCode(error, ERROR_CODES.ENGINE_ARTIFACT_UNTRUSTED));

    const untrustedManager = createBrowserProcessManager({ store, config, isArtifactTrusted: () => false });
    await assert.rejects(untrustedManager.launch({ engineId: "lightpanda" }), (error) => expectCode(error, ERROR_CODES.ENGINE_ARTIFACT_UNTRUSTED));

    const emptyStore = createEngineStore({ config, rootDir: path.join(root, "empty"), platform: PLATFORM, arch: ARCH });
    const emptyManager = createBrowserProcessManager({ store: emptyStore, config, isArtifactTrusted: () => true });
    await assert.rejects(emptyManager.launch({ engineId: "lightpanda" }), (error) => expectCode(error, ERROR_CODES.ENGINE_NOT_INSTALLED));

    const tampered = await setupStore(path.join(root, "tampered"), { engineId: "obscura", script: "#!/bin/sh\nexit 0\n" });
    const tamperedConfig = runtimeConfig((rt) => { rt.engines.obscura.enabled = true; rt.defaultEngine = "obscura"; });
    const tamperedManager = createBrowserProcessManager({ store: tampered, config: tamperedConfig, isArtifactTrusted: () => true });
    const active = tampered.getActiveEngine({ engineId: "obscura" });
    fs.writeFileSync(path.join(active.versionDirectory, "bin", "engine"), "#!/bin/sh\nexit !\n");
    await assert.rejects(tamperedManager.launch({ engineId: "obscura" }), (error) => expectCode(error, ERROR_CODES.ENGINE_VERIFICATION_FAILED));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("synthetic engine launches with array args, minimal env, isolated profile and ownership record", POSIX_ONLY, async () => {
  const root = makeTempDir();
  const spawned = [];
  let manager;
  try {
    const store = await setupStore(root);
    const config = runtimeConfig((rt) => { rt.engines.lightpanda.enabled = true; });
    const events = [];
    const baseEnv = { PATH: process.env.PATH, HOME: root, NEST_TEST_SECRET: "cannot-leak", HTTP_PROXY: "http://proxy.invalid" };
    manager = createBrowserProcessManager({
      store,
      config,
      env: baseEnv,
      isArtifactTrusted: () => true,
      spawnImpl: (command, args, options) => {
        spawned.push({ command, args, options });
        return nodeSpawn(command, args, options);
      },
    });
    manager.subscribe((event) => events.push(event));
    const processA = await manager.launch({ engineId: "lightpanda", args: ["--headless", "--flag; touch /tmp/x"], env: { ENGINE_MODE: "synthetic" } });
    assert.equal(processA.state, "running");
    assert.equal(processA.engineId, "lightpanda");
    assert.equal(processA.engineVersion, "1.0.0");
    assert.equal(typeof processA.pid, "number");
    assert.equal("token" in processA, false);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].command.endsWith(path.join("bin", "engine")), true);
    assert.deepEqual(spawned[0].args, ["--headless", "--flag; touch /tmp/x"]);
    assert.equal(spawned[0].options.shell, false);
    assert.equal(spawned[0].options.detached, true);
    assert.equal(spawned[0].options.env.ENGINE_MODE, "synthetic");
    assert.equal(spawned[0].options.env.NEST_TEST_SECRET, undefined);
    assert.equal(spawned[0].options.env.HTTP_PROXY, undefined);
    assert.equal(typeof spawned[0].options.env[OWNER_TOKEN_ENV], "string");
    assert.equal(processA.profileDirectory.startsWith(manager.profilesRoot + path.sep), true);
    assert.equal(fs.statSync(processA.profileDirectory).mode & 0o077, 0);
    const recordFiles = fs.readdirSync(manager.recordsRoot);
    assert.deepEqual(recordFiles, [`${processA.processId}.json`]);
    const record = JSON.parse(fs.readFileSync(path.join(manager.recordsRoot, recordFiles[0]), "utf8"));
    assert.equal(record.pid, processA.pid);
    assert.equal(record.token, spawned[0].options.env[OWNER_TOKEN_ENV]);
    assert.equal(fs.statSync(path.join(manager.recordsRoot, recordFiles[0])).mode & 0o077, 0);
    assert.equal(findProcessEvent(events, "started").process.processId, processA.processId);

    const processB = await manager.launch({ engineId: "lightpanda" });
    assert.notEqual(processB.profileDirectory, processA.profileDirectory);
    assert.equal(manager.liveCount(), 2);

    const stopped = await manager.stop(processA.processId);
    assert.equal(stopped.state, "exited");
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, `${processA.processId}.json`)), false);
    assert.equal(manager.liveCount(), 1);
    await manager.shutdown();
    assert.equal(manager.liveCount(), 0);
    assert.equal(findProcessEvent(events, "exited")?.process.processId, processA.processId);
  } finally {
    await manager?.shutdown().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("exit monitoring distinguishes clean exit from crash and records the exit code", POSIX_ONLY, async () => {
  const root = makeTempDir();
  let manager;
  try {
    const cleanStore = await setupStore(path.join(root, "clean"), { script: "#!/bin/sh\nexit 0\n" });
    const config = runtimeConfig((rt) => { rt.engines.lightpanda.enabled = true; });
    manager = createBrowserProcessManager({ store: cleanStore, config, isArtifactTrusted: () => true });
    const events = [];
    manager.subscribe((event) => events.push(event));
    const clean = await manager.launch({ engineId: "lightpanda" });
    assert.equal(await waitFor(() => manager.get(clean.processId)?.state === "exited"), true);
    assert.equal(manager.get(clean.processId).exitCode, 0);

    const crashStore = await setupStore(path.join(root, "crash"), { script: "#!/bin/sh\nexit 3\n" });
    manager = createBrowserProcessManager({ store: crashStore, config, isArtifactTrusted: () => true });
    manager.subscribe((event) => events.push(event));
    const crash = await manager.launch({ engineId: "lightpanda" });
    assert.equal(await waitFor(() => manager.get(crash.processId)?.state === "crashed"), true);
    assert.equal(manager.get(crash.processId).exitCode, 3);
    assert.equal(manager.get(crash.processId).reason, "unexpected-exit");
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, `${crash.processId}.json`)), false);
    assert.equal(findProcessEvent(events, "crashed").process.processId, crash.processId);
  } finally {
    await manager?.shutdown().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("stop escalates to SIGKILL after the timeout and restart relaunches in the same profile", POSIX_ONLY, async () => {
  const root = makeTempDir();
  let manager;
  try {
    const stubbornScript = "#!/bin/sh\ntrap '' TERM\nwhile true; do sleep 1; done\n";
    const store = await setupStore(root, { script: stubbornScript });
    const config = runtimeConfig((rt) => { rt.engines.lightpanda.enabled = true; });
    manager = createBrowserProcessManager({ store, config, isArtifactTrusted: () => true, stopTimeoutMs: 150 });
    const launched = await manager.launch({ engineId: "lightpanda" });
    const stopped = await manager.stop(launched.processId);
    assert.equal(stopped.state, "exited");
    assert.equal(manager.liveCount(), 0);

    const fresh = await manager.launch({ engineId: "lightpanda" });
    const restarted = await manager.restart(fresh.processId);
    assert.notEqual(restarted.processId, fresh.processId);
    assert.notEqual(restarted.pid, fresh.pid);
    assert.equal(restarted.profileDirectory, fresh.profileDirectory);
    assert.equal(manager.get(fresh.processId).state, "exited");
    assert.equal(manager.get(restarted.processId).state, "running");
    await manager.stop(restarted.processId);
    await assert.rejects(manager.stop("bproc_missing"), (error) => expectCode(error, ERROR_CODES.PROCESS_NOT_FOUND));
  } finally {
    await manager?.shutdown().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("profiles stay inside the runtime profile root and reject system/default paths", POSIX_ONLY, async () => {
  const root = makeTempDir();
  let manager;
  try {
    const store = await setupStore(root);
    const config = runtimeConfig((rt) => {
      rt.engines.lightpanda.enabled = true;
      rt.limits.maxBrowsers = 2;
    });
    manager = createBrowserProcessManager({ store, config, isArtifactTrusted: () => true });
    const outside = path.join(root, "outside-profile");
    const defaultChromeProfile = path.join(os.homedir(), "Library", "Application Support", "Google", "Chrome");
    await assert.rejects(manager.launch({ engineId: "lightpanda", profileDirectory: outside }), (error) => expectCode(error, ERROR_CODES.OWNERSHIP_VIOLATION));
    await assert.rejects(manager.launch({ engineId: "lightpanda", profileDirectory: defaultChromeProfile }), (error) => expectCode(error, ERROR_CODES.OWNERSHIP_VIOLATION));
    await assert.rejects(manager.launch({ engineId: "lightpanda", profileDirectory: manager.profilesRoot }), (error) => expectCode(error, ERROR_CODES.OWNERSHIP_VIOLATION));
    await assert.rejects(manager.launch({ engineId: "lightpanda", profileId: "prof_short" }), (error) => expectCode(error, ERROR_CODES.INVALID_SESSION_ID));

    const a = await manager.launch({ engineId: "lightpanda", profileId: "prof_aaaaaaaaaaaaaaaaaaaa" });
    const b = await manager.launch({ engineId: "lightpanda", profileId: "prof_bbbbbbbbbbbbbbbbbbbb" });
    assert.equal(a.profileDirectory, path.join(manager.profilesRoot, "prof_aaaaaaaaaaaaaaaaaaaa"));
    assert.equal(b.profileDirectory, path.join(manager.profilesRoot, "prof_bbbbbbbbbbbbbbbbbbbb"));
    await assert.rejects(manager.launch({ engineId: "lightpanda" }), (error) => expectCode(error, ERROR_CODES.PROCESS_LIMIT_REACHED));
    await manager.stop(a.processId);
    await manager.stop(b.processId);
    await manager.stop(a.processId);

    const again = await manager.launch({ engineId: "lightpanda", profileId: "prof_aaaaaaaaaaaaaaaaaaaa" });
    await manager.stop(again.processId);
  } finally {
    await manager?.shutdown().catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("launch timeout kills a child that never reports spawn", async () => {
  const root = makeTempDir();
  try {
    const store = await setupStore(root);
    const config = runtimeConfig((rt) => { rt.engines.lightpanda.enabled = true; });
    let killed = null;
    const fakeSpawn = () => {
      const child = new EventEmitter();
      child.pid = undefined;
      child.kill = (signal) => { killed = signal; };
      return child;
    };
    const manager = createBrowserProcessManager({ store, config, isArtifactTrusted: () => true, spawnImpl: fakeSpawn, launchTimeoutMs: 40 });
    await assert.rejects(manager.launch({ engineId: "lightpanda" }), (error) => expectCode(error, ERROR_CODES.PROCESS_LAUNCH_TIMEOUT));
    assert.equal(killed, "SIGKILL");
    assert.equal(manager.liveCount(), 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("orphan reaping only signals processes proven owned by the runtime", async () => {
  const root = makeTempDir();
  try {
    const store = await setupStore(root);
    const config = runtimeConfig((rt) => { rt.engines.lightpanda.enabled = true; });
    const alivePids = new Set([5001, 5002, 5003]);
    const signals = [];
    const manager = createBrowserProcessManager({
      store,
      config,
      isArtifactTrusted: () => true,
      processExists: (pid) => alivePids.has(pid),
      killImpl: (record, signal) => {
        signals.push([record.pid, signal]);
        if (signal === "SIGTERM") alivePids.delete(record.pid);
      },
      verifyOwnership: (record) => record.pid === 5001 ? true : record.pid === 5002 ? false : "unknown",
      stopTimeoutMs: 50,
      sleep: async () => {},
    });
    fs.mkdirSync(manager.recordsRoot, { recursive: true });
    const writeRecord = (processId, pid) => {
      fs.writeFileSync(path.join(manager.recordsRoot, `${processId}.json`), JSON.stringify({
        schemaVersion: 1, processId, token: `token-${pid}`, engineId: "lightpanda", engineVersion: "1.0.0", pid,
        startedAt: new Date().toISOString(), profileDirectory: path.join(manager.profilesRoot, "ephemeral-x"),
      }));
    };
    writeRecord("bproc_dead", 5000);
    writeRecord("bproc_owned", 5001);
    writeRecord("bproc_foreign", 5002);
    writeRecord("bproc_unknown", 5003);
    fs.writeFileSync(path.join(manager.recordsRoot, "bproc_invalid.json"), "{not json");

    const summary = await manager.reapOrphans();
    assert.deepEqual(summary, { checked: 5, cleared: 1, killed: 1, stale: 1, unverified: 1, invalid: 1, errors: 0 });
    assert.deepEqual(signals, [[5001, "SIGTERM"]]);
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, "bproc_dead.json")), false);
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, "bproc_owned.json")), false);
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, "bproc_foreign.json")), false);
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, "bproc_unknown.json")), true);
    assert.equal(fs.existsSync(path.join(manager.recordsRoot, "bproc_invalid.json")), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
