import fs from "node:fs";

import { ContractError, ERROR_CODES } from "./contracts/runtime-errors.js";

/**
 * Stage 5.5 — Browser Health and Resource Monitor.
 *
 * Read-only composition over the injected process manager (5.1), CDP connection
 * manager (5.2) and optional session manager (5.4). It never mutates runtime
 * state, never launches or stops anything, and never claims healthy when there
 * is nothing monitored or a resource sample is unavailable (resource sampling
 * unavailability is reported as `resource.available: false`, not as failure).
 */
export const HEALTH_STATES = Object.freeze(["healthy", "degraded", "unhealthy", "unknown"]);
export const DEFAULT_HEALTH_INTERVAL_MS = 30_000;
export const MAX_HEALTH_INTERVAL_MS = 3_600_000;
export const DEFAULT_RESOURCE_LIMITS = Object.freeze({ maxRssBytes: null });

const PROCESS_HEALTH = Object.freeze({
  running: "healthy",
  starting: "degraded",
  stopping: "degraded",
  exited: "unhealthy",
  crashed: "unhealthy",
  failed: "unhealthy",
});

const CDP_HEALTH = Object.freeze({
  open: "healthy",
  connecting: "degraded",
  reconnecting: "degraded",
  disconnected: "unhealthy",
  failed: "unhealthy",
});

const SESSION_HEALTH = Object.freeze({
  ready: "healthy",
  busy: "healthy",
  held: "healthy",
  starting: "degraded",
  queued: "degraded",
  closing: "degraded",
  failed: "unhealthy",
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Best-effort default resource reader. Reads VmRSS from /proc on Linux; on
 * every other platform it reports the sample as unavailable instead of
 * pretending to measure memory.
 */
export function defaultReadProcessResources(pid, { platform = process.platform, readFileSync = fs.readFileSync } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return Object.freeze({ available: false, reason: "no-pid" });
  if (platform !== "linux") return Object.freeze({ available: false, reason: "unsupported-platform" });
  try {
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
    if (!match) return Object.freeze({ available: false, reason: "not-found" });
    return Object.freeze({ available: true, rssBytes: Number(match[1]) * 1024 });
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ESRCH")) {
      return Object.freeze({ available: false, reason: "not-found" });
    }
    return Object.freeze({ available: false, reason: "read-failed" });
  }
}

function normalizeLimits(limits) {
  if (limits === undefined) return DEFAULT_RESOURCE_LIMITS;
  if (!isPlainObject(limits)) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "health limits must be an object");
  const maxRssBytes = limits.maxRssBytes === undefined ? null : limits.maxRssBytes;
  if (maxRssBytes !== null && (!Number.isInteger(maxRssBytes) || maxRssBytes <= 0)) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "limits.maxRssBytes must be a positive integer or null");
  }
  return Object.freeze({ maxRssBytes });
}

function normalizeInterval(intervalMs) {
  if (intervalMs === undefined) return DEFAULT_HEALTH_INTERVAL_MS;
  if (!Number.isInteger(intervalMs) || intervalMs <= 0 || intervalMs > MAX_HEALTH_INTERVAL_MS) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, `intervalMs must be an integer between 1 and ${MAX_HEALTH_INTERVAL_MS}`);
  }
  return intervalMs;
}

function normalizeResourceSample(value, limits) {
  if (!isPlainObject(value) || typeof value.available !== "boolean") {
    return Object.freeze({ available: false, rssBytes: null, reason: "invalid-sample", limitExceeded: false });
  }
  if (!value.available) {
    return Object.freeze({ available: false, rssBytes: null, reason: typeof value.reason === "string" ? value.reason : "unavailable", limitExceeded: false });
  }
  if (!Number.isInteger(value.rssBytes) || value.rssBytes < 0) {
    return Object.freeze({ available: false, rssBytes: null, reason: "invalid-sample", limitExceeded: false });
  }
  const limitExceeded = limits.maxRssBytes !== null && value.rssBytes > limits.maxRssBytes;
  return Object.freeze({ available: true, rssBytes: value.rssBytes, reason: null, limitExceeded });
}

function aggregateStatus(counts) {
  if (counts.unhealthy > 0) return "unhealthy";
  if (counts.degraded > 0) return "degraded";
  if (counts.healthy === 0) return "unknown";
  if (counts.unknown > 0) return "degraded";
  return "healthy";
}

export function createBrowserHealthMonitor({
  processManager,
  cdpManager,
  sessionManager,
  readProcessResources = defaultReadProcessResources,
  limits,
  now = () => new Date(),
  intervalMs,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
} = {}) {
  if (!processManager || typeof processManager.list !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "health monitor requires a processManager with list()");
  }
  if (!cdpManager || typeof cdpManager.list !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "health monitor requires a cdpManager with list()");
  }
  if (sessionManager !== undefined && (typeof sessionManager !== "object" || sessionManager === null || typeof sessionManager.list !== "function")) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "sessionManager must expose list()");
  }
  if (typeof readProcessResources !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "readProcessResources must be a function");
  }
  if (typeof now !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "now must be a function");
  if (typeof setIntervalImpl !== "function" || typeof clearIntervalImpl !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "timer functions must be functions");
  }
  const normalizedLimits = normalizeLimits(limits);
  const defaultInterval = normalizeInterval(intervalMs);
  const listeners = new Set();
  let timer = null;
  let latest = null;

  function sample() {
    const at = new Date(now()).toISOString();
    const counts = { healthy: 0, degraded: 0, unhealthy: 0, unknown: 0 };
    const count = (health) => { counts[health] += 1; return health; };

    const processes = processManager.list().map((processSnapshot) => {
      const state = processSnapshot?.state;
      let health = count(PROCESS_HEALTH[state] ?? "unknown");
      const pid = Number.isInteger(processSnapshot?.pid) && processSnapshot.pid > 0 ? processSnapshot.pid : null;
      let resource;
      try {
        resource = normalizeResourceSample(readProcessResources(pid), normalizedLimits);
      } catch {
        resource = Object.freeze({ available: false, rssBytes: null, reason: "read-failed", limitExceeded: false });
      }
      if (resource.limitExceeded && health === "healthy") health = "degraded";
      return Object.freeze({
        processId: processSnapshot?.processId ?? null,
        engineId: processSnapshot?.engineId ?? null,
        pid,
        state: state ?? null,
        health,
        resource,
      });
    });

    const cdpConnections = cdpManager.list()
      .filter((connection) => connection?.state !== "released")
      .map((connection) => {
        const state = connection?.state;
        const health = count(CDP_HEALTH[state] ?? "unknown");
        return Object.freeze({
          connectionId: connection?.connectionId ?? null,
          state: state ?? null,
          health,
          reconnectAttempts: Number.isInteger(connection?.reconnectAttempts) ? connection.reconnectAttempts : 0,
          lastErrorCode: connection?.lastError?.code ?? null,
        });
      });

    const sessions = (sessionManager?.list() ?? [])
      .filter((session) => session?.status !== "closed")
      .map((session) => {
        const status = session?.status;
        const health = count(SESSION_HEALTH[status] ?? "unknown");
        return Object.freeze({
          browserSessionId: session?.browserSessionId ?? null,
          status: status ?? null,
          health,
          code: session?.code ?? null,
        });
      });

    latest = Object.freeze({
      at,
      status: aggregateStatus(counts),
      counts: Object.freeze({ ...counts }),
      limits: normalizedLimits,
      processes: Object.freeze(processes),
      cdpConnections: Object.freeze(cdpConnections),
      sessions: Object.freeze(sessions),
    });
    for (const listener of [...listeners]) {
      try { listener(latest); } catch { /* listener errors never stop sampling */ }
    }
    return latest;
  }

  function subscribe(listener) {
    if (typeof listener !== "function") throw new ContractError(ERROR_CODES.INVALID_REQUEST, "health listener must be a function");
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function start({ intervalMs: override } = {}) {
    const every = override === undefined ? defaultInterval : normalizeInterval(override);
    if (timer !== null) return latest ?? sample();
    sample();
    timer = setIntervalImpl(() => {
      try { sample(); } catch { /* a failed sample leaves the latest report in place */ }
    }, every);
    if (timer && typeof timer.unref === "function") timer.unref();
    return latest;
  }

  function stop() {
    if (timer !== null) {
      clearIntervalImpl(timer);
      timer = null;
    }
  }

  return Object.freeze({
    sample,
    subscribe,
    start,
    stop,
    get latest() { return latest; },
    get running() { return timer !== null; },
  });
}
