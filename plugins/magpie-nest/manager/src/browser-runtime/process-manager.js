import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn as nodeSpawn } from "node:child_process";
import { ContractError, ERROR_CODES } from "./contracts/runtime-errors.js";
import { ENGINE_IDS, isPlainObject } from "./contracts/engine-artifact.js";
import { isBrowserProfileId } from "./contracts/ids.js";
import { DEFAULT_CONFIG } from "../config/defaults.js";
import { validateConfig } from "../config/schema.js";
import { getEngineDefinition, createEnginePolicy } from "./engine-catalog.js";

export const BROWSER_PROCESS_STATES = Object.freeze(["starting", "running", "stopping", "exited", "crashed", "failed"]);

export const OWNER_TOKEN_ENV = "MAGPIE_NEST_OWNER_TOKEN";

const PROCESS_ID_PREFIX = "bproc_";
const PROCESS_RECORD_SCHEMA_VERSION = 1;
const MAX_RECENT_RECORDS = 100;
const MAX_ARGS = 64;
const MAX_ARG_LENGTH = 4096;

const DEFAULT_ENV_ALLOWLIST = Object.freeze([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TMP", "TEMP",
  "SystemRoot", "windir", "WINDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ",
]);

const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Build a minimal child environment from an allowlist. Arbitrary host variables
 * (tokens, proxy credentials, provider secrets) are never inherited.
 * @param {Record<string, string|undefined>} baseEnv
 * @param {Record<string, string>} [extraEnv]
 * @param {Record<string, string>} [reserved]
 */
export function sanitizeChildEnv(baseEnv = {}, extraEnv = {}, reserved = {}) {
  /**
   * @param {Record<string, unknown>} source
   * @param {boolean} strict
   */
  const pick = (source, strict) => {
    const result = {};
    for (const [key, value] of Object.entries(source ?? {})) {
      if (typeof value !== "string") {
        if (strict) throw new ContractError(ERROR_CODES.INVALID_REQUEST, `environment value for ${key} must be a string`);
        continue;
      }
      if (!ENV_KEY_RE.test(key)) {
        if (strict) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "environment key is invalid");
        continue;
      }
      if (value.includes("\0")) {
        if (strict) throw new ContractError(ERROR_CODES.INVALID_REQUEST, `environment value for ${key} contains a NUL byte`);
        continue;
      }
      if (!strict && !DEFAULT_ENV_ALLOWLIST.includes(key)) continue;
      result[key] = value;
    }
    return result;
  };
  return Object.freeze({ ...pick(baseEnv, false), ...pick(extraEnv, true), ...reserved });
}

/** @param {unknown} value */
export function normalizeLaunchArgs(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "launch args must be an array of strings");
  if (value.length > MAX_ARGS) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "too many launch arguments");
  return value.map((arg) => {
    if (typeof arg !== "string") throw new ContractError(ERROR_CODES.INVALID_REQUEST, "launch arguments must be strings");
    if (arg.length > MAX_ARG_LENGTH) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "launch argument is too long");
    if (arg.includes("\0") || arg.includes("\n") || arg.includes("\r")) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "launch argument contains control characters");
    }
    return arg;
  });
}

/**
 * Read-only ownership check for orphan records. On Linux the child environment
 * carries the per-launch token, which a manually started Chrome never has. On
 * other platforms there is no safe proof, so the answer is "unknown" and the
 * reaper refuses to kill (fail closed).
 */
export function defaultVerifyProcessOwnership(record, { platform = process.platform } = {}) {
  if (!record || typeof record.pid !== "number" || typeof record.token !== "string") return "unknown";
  if (platform !== "linux") return "unknown";
  try {
    const raw = fs.readFileSync(`/proc/${record.pid}/environ`, "utf8");
    const entry = raw.split("\0").find((item) => item.startsWith(`${OWNER_TOKEN_ENV}=`));
    return entry === `${OWNER_TOKEN_ENV}=${record.token}` ? true : false;
  } catch {
    return "unknown";
  }
}

function defaultProcessExists(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function defaultKillProcess(record, signal, { platform = process.platform } = {}) {
  if (!record || !Number.isInteger(record.pid) || record.pid <= 0) {
    throw new ContractError(ERROR_CODES.PROCESS_NOT_FOUND, "process record is invalid");
  }
  try {
    if (platform !== "win32" && record.detached === true) {
      process.kill(-record.pid, signal);
    } else {
      process.kill(record.pid, signal);
    }
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

function snapshotOf(record) {
  if (!record) return null;
  return Object.freeze({
    processId: record.processId,
    engineId: record.engineId,
    engineVersion: record.engineVersion,
    pid: record.pid ?? null,
    state: record.state,
    owned: true,
    profileDirectory: record.profileDirectory,
    startedAt: record.startedAt,
    exitedAt: record.exitedAt ?? null,
    exitCode: record.exitCode ?? null,
    exitSignal: record.exitSignal ?? null,
    reason: record.reason ?? null,
  });
}

/**
 * Stage 5.1 — Browser Process Manager.
 *
 * Owns the lifecycle of browser engine processes launched from the runtime
 * store: startup timeout, isolated profile directory, sanitized environment,
 * per-launch ownership token, exit monitoring, stop/restart and orphan reaping.
 *
 * Launch is fail-closed: the artifact must be installed, integrity-verified and
 * explicitly trusted by `isArtifactTrusted(manifest)` (no trusted catalog is
 * bundled yet, so the default denies every launch).
 */
export function createBrowserProcessManager({
  store,
  config = DEFAULT_CONFIG,
  rootDir,
  profilesRoot,
  platform = process.platform,
  env = process.env,
  spawnImpl = nodeSpawn,
  killImpl,
  processExists = defaultProcessExists,
  verifyOwnership,
  isArtifactTrusted = () => false,
  now = () => new Date(),
  sleep = (ms) => new Promise((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.(); }),
  launchTimeoutMs,
  stopTimeoutMs = 5_000,
  maxProcesses,
  recordsRoot,
  cleanupProfileOnExit = false,
} = {}) {
  if (!store || typeof store.getActiveEngine !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "process manager requires an engine store");
  }
  validateConfig(config);
  const runtime = config.browserRuntime;
  const policy = createEnginePolicy(config);
  const root = rootDir ?? store.rootDir;
  if (typeof root !== "string" || !root) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "process manager requires a runtime root directory");
  const profiles = profilesRoot ?? path.join(root, "profiles");
  const recordsDir = recordsRoot ?? path.join(root, "processes");
  const maxLive = maxProcesses ?? runtime.limits.maxBrowsers;
  const kill = killImpl ?? ((record, signal) => defaultKillProcess(record, signal, { platform }));
  const ownershipCheck = verifyOwnership ?? ((record) => defaultVerifyProcessOwnership(record, { platform }));

  /** @type {Map<string, any>} */
  const records = new Map();
  /** @type {Map<string, any>} */
  const children = new Map();
  /** @type {Map<string, any>} */
  const liveSpecs = new Map();
  /** @type {Map<string, Promise<any>>} */
  const pendingStops = new Map();
  /** @type {Set<(event: any) => void>} */
  const listeners = new Set();

  function emit(event) {
    for (const listener of listeners) {
      try { listener(event); } catch { /* listener errors never break the manager */ }
    }
  }

  function subscribe(listener) {
    if (typeof listener !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "listener must be a function");
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function recordPath(processId) {
    return path.join(recordsDir, `${processId}.json`);
  }

  function writeOwnershipRecord(record) {
    fs.mkdirSync(recordsDir, { recursive: true, mode: 0o700 });
    const payload = {
      schemaVersion: PROCESS_RECORD_SCHEMA_VERSION,
      processId: record.processId,
      token: record.token,
      engineId: record.engineId,
      engineVersion: record.engineVersion,
      pid: record.pid,
      startedAt: record.startedAt,
      profileDirectory: record.profileDirectory,
    };
    const target = recordPath(record.processId);
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(payload), { mode: 0o600 });
    fs.renameSync(temporary, target);
  }

  function removeOwnershipRecord(processId) {
    try { fs.rmSync(recordPath(processId), { force: true }); } catch { /* best effort */ }
  }

  function pruneRecords() {
    if (records.size <= MAX_RECENT_RECORDS) return;
    const finished = [...records.values()]
      .filter((record) => record.state !== "starting" && record.state !== "running" && record.state !== "stopping")
      .sort((a, b) => String(a.exitedAt ?? a.startedAt).localeCompare(String(b.exitedAt ?? b.startedAt)));
    while (records.size > MAX_RECENT_RECORDS && finished.length > 0) {
      const oldest = finished.shift();
      records.delete(oldest.processId);
    }
  }

  function liveCount() {
    let count = 0;
    for (const record of records.values()) {
      if (record.state === "starting" || record.state === "running" || record.state === "stopping") count += 1;
    }
    return count;
  }

  function resolveProfileDirectory({ profileId, profileDirectory } = {}) {
    const resolvedRoot = path.resolve(profiles);
    fs.mkdirSync(resolvedRoot, { recursive: true, mode: 0o700 });
    if (profileDirectory !== undefined && profileDirectory !== null) {
      if (typeof profileDirectory !== "string" || !profileDirectory) {
        throw new ContractError(ERROR_CODES.INVALID_REQUEST, "profileDirectory must be a non-empty string");
      }
      const candidate = path.resolve(profileDirectory);
      const relative = path.relative(resolvedRoot, candidate);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new ContractError(ERROR_CODES.OWNERSHIP_VIOLATION, "browser profile must live under the runtime profile directory");
      }
      fs.mkdirSync(candidate, { recursive: true, mode: 0o700 });
      return { profileDirectory: candidate, ephemeralProfile: false };
    }
    if (profileId !== undefined && profileId !== null) {
      if (!isBrowserProfileId(profileId)) {
        throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "profileId must use the prof_ domain");
      }
      const candidate = path.join(resolvedRoot, profileId);
      fs.mkdirSync(candidate, { recursive: true, mode: 0o700 });
      return { profileDirectory: candidate, ephemeralProfile: false };
    }
    const candidate = path.join(resolvedRoot, `ephemeral-${crypto.randomUUID()}`);
    fs.mkdirSync(candidate, { recursive: true, mode: 0o700 });
    return { profileDirectory: candidate, ephemeralProfile: true };
  }

  async function resolveLaunchTarget(engineId, requestedVersion) {
    const definition = getEngineDefinition(engineId);
    if (definition.management !== "managed") {
      throw new ContractError(ERROR_CODES.ENGINE_UNSUPPORTED, `${engineId} launch is not available through the managed process manager`);
    }
    const entry = policy.engines[engineId];
    if (!entry?.enabled) throw new ContractError(ERROR_CODES.ENGINE_DISABLED, `${engineId} is disabled in configuration`);
    const active = store.getActiveEngine({ engineId });
    const version = active.manifest.version;
    if (requestedVersion !== undefined && requestedVersion !== null && requestedVersion !== version) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, `${engineId} active version is ${version}, not ${requestedVersion}`);
    }
    const verdict = await store.verifyEngine({ engineId, version });
    if (!verdict || verdict.ok !== true) {
      throw new ContractError(ERROR_CODES.ENGINE_VERIFICATION_FAILED, "engine files failed integrity verification before launch");
    }
    let trusted = false;
    try {
      trusted = (await isArtifactTrusted(active.manifest)) === true;
    } catch {
      trusted = false;
    }
    if (!trusted) {
      throw new ContractError(ERROR_CODES.ENGINE_ARTIFACT_UNTRUSTED, "engine artifact is not from a trusted source and cannot be launched");
    }
    return { version, executablePath: active.executablePath, manifest: active.manifest, definition };
  }

  function waitForSpawn(child, timeoutMs, processId) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new ContractError(ERROR_CODES.PROCESS_LAUNCH_TIMEOUT, "browser process did not start within the launch timeout"));
      }, timeoutMs);
      timer.unref?.();
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      child.once("spawn", () => finish(resolve));
      child.once("error", (error) => finish(reject, error));
    });
  }

  function finalizeExit(record, code, signal, error) {
    if (record.state === "exited" || record.state === "crashed" || record.state === "failed") return;
    const wasStopping = record.state === "stopping";
    record.exitedAt = now().toISOString();
    record.exitCode = typeof code === "number" ? code : null;
    record.exitSignal = typeof signal === "string" ? signal : null;
    if (wasStopping) {
      record.state = "exited";
      record.reason = null;
    } else if (error) {
      record.state = "failed";
      record.reason = "process-error";
    } else if (record.exitCode === 0) {
      record.state = "exited";
      record.reason = null;
    } else {
      record.state = "crashed";
      record.reason = "unexpected-exit";
    }
    children.delete(record.processId);
    liveSpecs.delete(record.processId);
    removeOwnershipRecord(record.processId);
    if (cleanupProfileOnExit && record.ephemeralProfile && record.profileDirectory) {
      try { fs.rmSync(record.profileDirectory, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    emit({ type: "process", event: record.state === "exited" ? "exited" : record.state === "crashed" ? "crashed" : "failed", process: snapshotOf(record) });
    pruneRecords();
  }

  async function launch({
    engineId,
    version,
    args,
    env: extraEnv = {},
    profileId,
    profileDirectory,
    timeoutMs,
  } = {}) {
    if (runtime.enabled !== true) {
      throw new ContractError(ERROR_CODES.ENGINE_DISABLED, "browser runtime is disabled in configuration");
    }
    if (typeof engineId !== "string" || !ENGINE_IDS.includes(engineId)) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "unknown engineId");
    }
    const normalizedArgs = normalizeLaunchArgs(args);
    if (!isPlainObject(extraEnv)) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "launch env must be an object");
    if (liveCount() >= maxLive) {
      throw new ContractError(ERROR_CODES.PROCESS_LIMIT_REACHED, "browser process limit reached");
    }
    const target = await resolveLaunchTarget(engineId, version);
    const profile = resolveProfileDirectory({ profileId, profileDirectory });
    const processId = `${PROCESS_ID_PREFIX}${crypto.randomUUID().replaceAll("-", "")}`;
    const token = crypto.randomUUID();
    const record = {
      processId,
      token,
      engineId,
      engineVersion: target.version,
      pid: null,
      state: "starting",
      profileDirectory: profile.profileDirectory,
      ephemeralProfile: profile.ephemeralProfile,
      startedAt: now().toISOString(),
      exitedAt: null,
      exitCode: null,
      exitSignal: null,
      reason: null,
    };
    records.set(processId, record);
    const childEnv = sanitizeChildEnv(env, extraEnv, { [OWNER_TOKEN_ENV]: token });
    let child;
    try {
      child = spawnImpl(target.executablePath, normalizedArgs, {
        cwd: profile.profileDirectory,
        env: childEnv,
        shell: false,
        detached: platform !== "win32",
        stdio: "ignore",
        windowsHide: true,
      });
      if (!child || typeof child.once !== "function") {
        throw new ContractError(ERROR_CODES.PROCESS_LAUNCH_FAILED, "process spawner returned no child handle");
      }
      const effectiveTimeout = Number.isInteger(timeoutMs) && timeoutMs > 0 ? timeoutMs : (Number.isInteger(launchTimeoutMs) && launchTimeoutMs > 0 ? launchTimeoutMs : runtime.limits.startupTimeoutMs);
      await waitForSpawn(child, effectiveTimeout, processId);
    } catch (error) {
      if (child && typeof child.kill === "function") {
        try { child.kill("SIGKILL"); } catch { /* best effort */ }
      }
      record.state = "failed";
      record.reason = error instanceof ContractError ? error.code : "spawn-failed";
      record.exitedAt = now().toISOString();
      removeOwnershipRecord(processId);
      if (profile.ephemeralProfile) {
        try { fs.rmSync(profile.profileDirectory, { recursive: true, force: true }); } catch { /* best effort */ }
      }
      pruneRecords();
      emit({ type: "process", event: "failed", process: snapshotOf(record) });
      if (error instanceof ContractError) throw error;
      throw new ContractError(ERROR_CODES.PROCESS_LAUNCH_FAILED, "browser process failed to start", { cause: error });
    }
    record.state = "running";
    record.pid = child.pid;
    children.set(processId, child);
    liveSpecs.set(processId, {
      engineId,
      version: target.version,
      args: [...normalizedArgs],
      env: { ...extraEnv },
      profileId: profileId ?? null,
      profileDirectory: profile.profileDirectory,
    });
    try {
      writeOwnershipRecord(record);
    } catch (error) {
      try { child.kill("SIGKILL"); } catch { /* best effort */ }
      record.state = "failed";
      record.reason = "ownership-record-failed";
      record.exitedAt = now().toISOString();
      emit({ type: "process", event: "failed", process: snapshotOf(record) });
      throw new ContractError(ERROR_CODES.PROCESS_LAUNCH_FAILED, "browser process ownership record could not be written", { cause: error });
    }
    child.once("exit", (code, signal) => finalizeExit(record, code, signal));
    child.once("error", (error) => finalizeExit(record, null, null, error));
    emit({ type: "process", event: "started", process: snapshotOf(record) });
    return snapshotOf(record);
  }

  function waitForExit(processId, timeoutMs) {
    const child = children.get(processId);
    if (!child) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => done(false), timeoutMs);
      timer.unref?.();
      child.once("exit", () => done(true));
      child.once("error", () => done(true));
    });
  }

  async function stop(processId, { timeoutMs = stopTimeoutMs, signal = "SIGTERM" } = {}) {
    if (typeof processId !== "string" || !processId) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "processId is required");
    const record = records.get(processId);
    if (!record) throw new ContractError(ERROR_CODES.PROCESS_NOT_FOUND, "browser process was not found");
    if (record.state !== "running" && record.state !== "starting") return snapshotOf(record);
    if (pendingStops.has(processId)) return pendingStops.get(processId);
    const stopPromise = (async () => {
      record.state = "stopping";
      emit({ type: "process", event: "stopping", process: snapshotOf(record) });
      try {
        kill(record, signal);
      } catch (error) {
        record.state = "failed";
        record.reason = "stop-signal-failed";
        throw new ContractError(ERROR_CODES.PROCESS_STOP_FAILED, "browser process stop signal failed", { cause: error });
      }
      const exited = await waitForExit(processId, timeoutMs);
      if (!exited) {
        try { kill(record, "SIGKILL"); } catch { /* best effort */ }
        const killed = await waitForExit(processId, 1_000);
        if (!killed) {
          record.state = "failed";
          record.reason = "stop-timeout";
          throw new ContractError(ERROR_CODES.PROCESS_STOP_FAILED, "browser process did not exit after stop timeout");
        }
      }
      if (record.state === "stopping") {
        // Defensive: exit event may not have been dispatched in a synthetic child.
        finalizeExit(record, null, signal);
      }
      return snapshotOf(record);
    })();
    pendingStops.set(processId, stopPromise);
    try {
      return await stopPromise;
    } finally {
      pendingStops.delete(processId);
    }
  }

  async function restart(processId, { timeoutMs } = {}) {
    if (typeof processId !== "string" || !processId) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "processId is required");
    const record = records.get(processId);
    if (!record) throw new ContractError(ERROR_CODES.PROCESS_NOT_FOUND, "browser process was not found");
    const spec = liveSpecs.get(processId);
    if (!spec) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "browser process is not running and cannot be restarted");
    }
    await stop(processId, timeoutMs === undefined ? {} : { timeoutMs });
    return launch({
      engineId: spec.engineId,
      version: spec.version,
      args: spec.args,
      env: spec.env,
      profileId: spec.profileId,
      profileDirectory: spec.profileDirectory,
    });
  }

  function get(processId) {
    return snapshotOf(records.get(processId));
  }

  function list() {
    return [...records.values()].map(snapshotOf);
  }

  async function shutdown({ timeoutMs = stopTimeoutMs } = {}) {
    const live = [...records.values()].filter((record) => record.state === "running" || record.state === "starting").map((record) => record.processId);
    const results = await Promise.allSettled(live.map((processId) => stop(processId, { timeoutMs })));
    return results.map((result, index) => result.status === "fulfilled"
      ? { processId: live[index], stopped: true, process: result.value }
      : { processId: live[index], stopped: false, code: result.reason instanceof ContractError ? result.reason.code : "PROCESS_STOP_FAILED" });
  }

  function readOwnershipRecords() {
    if (!fs.existsSync(recordsDir)) return [];
    const entries = [];
    for (const name of fs.readdirSync(recordsDir).sort()) {
      if (!name.endsWith(".json")) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(recordsDir, name), "utf8"));
        if (isPlainObject(raw) && typeof raw.processId === "string" && typeof raw.token === "string" && Number.isInteger(raw.pid) && raw.pid > 0) {
          entries.push(raw);
        } else {
          entries.push({ invalid: true, name });
        }
      } catch {
        entries.push({ invalid: true, name });
      }
    }
    return entries;
  }

  /**
   * Clear ownership records left by a previous runtime, killing only processes
   * proven to be ours by the per-launch token. Unverified live pids are never
   * signalled; their records stay for manual inspection.
   */
  async function reapOrphans({ timeoutMs = stopTimeoutMs } = {}) {
    const summary = { checked: 0, cleared: 0, killed: 0, stale: 0, unverified: 0, invalid: 0, errors: 0 };
    for (const raw of readOwnershipRecords()) {
      summary.checked += 1;
      if (raw.invalid) {
        summary.invalid += 1;
        continue;
      }
      const record = { processId: raw.processId, pid: raw.pid, token: raw.token, engineId: raw.engineId, engineVersion: raw.engineVersion, startedAt: raw.startedAt, profileDirectory: raw.profileDirectory, detached: platform !== "win32" };
      if (records.get(raw.processId)?.state === "running") continue;
      if (!processExists(raw.pid)) {
        removeOwnershipRecord(raw.processId);
        summary.cleared += 1;
        continue;
      }
      let ownership = "unknown";
      try {
        ownership = await ownershipCheck(record);
      } catch {
        ownership = "unknown";
      }
      if (ownership === false) {
        removeOwnershipRecord(raw.processId);
        summary.stale += 1;
        continue;
      }
      if (ownership !== true) {
        summary.unverified += 1;
        continue;
      }
      try {
        kill(record, "SIGTERM");
        let alive = processExists(raw.pid);
        if (alive) {
          for (let waited = 0; waited < timeoutMs && alive; waited += 25) {
            await sleep(25);
            alive = processExists(raw.pid);
          }
        }
        if (alive) {
          kill(record, "SIGKILL");
          await sleep(25);
        }
        removeOwnershipRecord(raw.processId);
        summary.killed += 1;
      } catch {
        summary.errors += 1;
      }
    }
    return summary;
  }

  return {
    profilesRoot: profiles,
    recordsRoot: recordsDir,
    launch,
    stop,
    restart,
    get,
    list,
    subscribe,
    shutdown,
    reapOrphans,
    liveCount,
  };
}
