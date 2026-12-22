import test from "node:test";
import assert from "node:assert/strict";

import {
  createBrowserHealthMonitor,
  defaultReadProcessResources,
  HEALTH_STATES,
  DEFAULT_HEALTH_INTERVAL_MS,
  MAX_HEALTH_INTERVAL_MS,
  DEFAULT_RESOURCE_LIMITS,
} from "../src/browser-runtime/health-monitor.js";
import { ERROR_CODES } from "../src/browser-runtime/contracts/runtime-errors.js";

const NOW = () => new Date("2026-12-22T12:00:00.000Z");

function makeManagers({
  processes = [],
  connections = [],
  sessions = [],
} = {}) {
  return {
    processManager: { list: () => processes },
    cdpManager: { list: () => connections },
    sessionManager: { list: () => sessions },
  };
}

test("health monitor aggregates healthy processes, connections and sessions with a frozen report", () => {
  const managers = makeManagers({
    processes: [{ processId: "proc_1", engineId: "chrome-for-testing", pid: 1234, state: "running" }],
    connections: [
      { connectionId: "cdp_1", state: "open", reconnectAttempts: 0, lastError: null },
      { connectionId: "cdp_2", state: "released", reconnectAttempts: 0, lastError: null },
    ],
    sessions: [
      { browserSessionId: "bsess_1", status: "ready", code: null },
      { browserSessionId: "bsess_2", status: "busy", code: null },
      { browserSessionId: "bsess_3", status: "closed", code: "SESSION_CLOSED" },
    ],
  });
  const monitor = createBrowserHealthMonitor({
    ...managers,
    now: NOW,
    readProcessResources: () => ({ available: true, rssBytes: 2048 }),
  });

  const report = monitor.sample();
  assert.equal(report.at, "2026-12-22T12:00:00.000Z");
  assert.equal(report.status, "healthy");
  assert.deepEqual(report.counts, { healthy: 4, degraded: 0, unhealthy: 0, unknown: 0 });
  assert.equal(report.processes.length, 1);
  assert.equal(report.processes[0].health, "healthy");
  assert.deepEqual(report.processes[0].resource, { available: true, rssBytes: 2048, reason: null, limitExceeded: false });
  assert.equal(report.cdpConnections.length, 1);
  assert.equal(report.cdpConnections[0].connectionId, "cdp_1");
  assert.equal(report.sessions.length, 2);
  assert.ok(report.sessions.every((session) => session.health === "healthy"));
  assert.ok(Object.isFrozen(report));
  assert.ok(Object.isFrozen(report.processes));
  assert.ok(HEALTH_STATES.includes(report.status));
});

test("degraded states, resource limits and unavailable resource samples are reported honestly", () => {
  const managers = makeManagers({
    processes: [
      { processId: "proc_running", pid: 2001, state: "running" },
      { processId: "proc_starting", pid: 2002, state: "starting" },
    ],
    connections: [{ connectionId: "cdp_reconnecting", state: "reconnecting", reconnectAttempts: 2, lastError: { code: "CDP_DISCONNECTED" } }],
    sessions: [{ browserSessionId: "bsess_starting", status: "starting", code: null }],
  });
  const samples = new Map([
    [2001, { available: true, rssBytes: 5000 }],
    [2002, { available: false, reason: "unsupported-platform" }],
  ]);
  const monitor = createBrowserHealthMonitor({
    ...managers,
    now: NOW,
    limits: { maxRssBytes: 4096 },
    readProcessResources: (pid) => samples.get(pid),
  });
  const report = monitor.sample();
  assert.equal(report.status, "degraded");
  assert.equal(report.processes[0].health, "degraded");
  assert.equal(report.processes[0].resource.limitExceeded, true);
  assert.equal(report.processes[1].health, "degraded");
  assert.deepEqual(report.processes[1].resource, { available: false, rssBytes: null, reason: "unsupported-platform", limitExceeded: false });
  assert.equal(report.cdpConnections[0].health, "degraded");
  assert.equal(report.cdpConnections[0].lastErrorCode, "CDP_DISCONNECTED");
  assert.equal(report.sessions[0].health, "degraded");
  assert.deepEqual(report.limits, { maxRssBytes: 4096 });

  const throwing = createBrowserHealthMonitor({
    ...makeManagers({ processes: [{ processId: "proc_1", pid: 1, state: "running" }] }),
    now: NOW,
    readProcessResources: () => { throw new Error("boom"); },
  }).sample();
  assert.equal(throwing.processes[0].health, "healthy");
  assert.deepEqual(throwing.processes[0].resource, { available: false, rssBytes: null, reason: "read-failed", limitExceeded: false });

  const invalidSample = createBrowserHealthMonitor({
    ...makeManagers({ processes: [{ processId: "proc_1", pid: 1, state: "running" }] }),
    now: NOW,
    readProcessResources: () => ({ available: true, rssBytes: -5 }),
  }).sample();
  assert.equal(invalidSample.processes[0].resource.reason, "invalid-sample");
  assert.equal(invalidSample.processes[0].health, "healthy");
});

test("unhealthy and unknown states fail closed instead of claiming healthy", () => {
  const unhealthy = createBrowserHealthMonitor({
    ...makeManagers({
      processes: [{ processId: "proc_dead", state: "crashed" }],
      connections: [{ connectionId: "cdp_failed", state: "failed" }],
      sessions: [{ browserSessionId: "bsess_failed", status: "failed", code: "SESSION_OPERATION_FAILED" }],
    }),
    now: NOW,
    readProcessResources: () => ({ available: false, reason: "no-pid" }),
  }).sample();
  assert.equal(unhealthy.status, "unhealthy");
  assert.deepEqual(unhealthy.counts, { healthy: 0, degraded: 0, unhealthy: 3, unknown: 0 });
  assert.equal(unhealthy.sessions[0].health, "unhealthy");
  assert.equal(unhealthy.sessions[0].code, "SESSION_OPERATION_FAILED");

  const nothing = createBrowserHealthMonitor({
    ...makeManagers(),
    now: NOW,
  }).sample();
  assert.equal(nothing.status, "unknown");
  assert.deepEqual(nothing.counts, { healthy: 0, degraded: 0, unhealthy: 0, unknown: 0 });

  const unknown = createBrowserHealthMonitor({
    ...makeManagers({
      processes: [{ processId: "proc_1", state: "running" }],
      connections: [{ connectionId: "cdp_1", state: "weird" }],
    }),
    now: NOW,
    readProcessResources: () => ({ available: false, reason: "unsupported-platform" }),
  }).sample();
  assert.equal(unknown.counts.unknown, 1);
  assert.equal(unknown.status, "degraded");
});

test("default process resource reader parses /proc on Linux and reports unavailable elsewhere", () => {
  const readFileSync = (path) => {
    assert.equal(path, "/proc/4321/status");
    return "Name:\tchrome\nVmHWM:\t 99999 kB\nVmRSS:\t 1536 kB\n";
  };
  assert.deepEqual(defaultReadProcessResources(4321, { platform: "linux", readFileSync }), { available: true, rssBytes: 1536 * 1024 });
  assert.deepEqual(defaultReadProcessResources(4321, { platform: "darwin", readFileSync }), { available: false, reason: "unsupported-platform" });
  assert.deepEqual(defaultReadProcessResources(null, { platform: "linux", readFileSync }), { available: false, reason: "no-pid" });
  assert.deepEqual(defaultReadProcessResources(4321, {
    platform: "linux",
    readFileSync: () => { const error = new Error("missing"); error.code = "ENOENT"; throw error; },
  }), { available: false, reason: "not-found" });
  assert.deepEqual(defaultReadProcessResources(4321, {
    platform: "linux",
    readFileSync: () => "Name:\tchrome\n",
  }), { available: false, reason: "not-found" });
  assert.deepEqual(defaultReadProcessResources(4321, {
    platform: "linux",
    readFileSync: () => { const error = new Error("denied"); error.code = "EACCES"; throw error; },
  }), { available: false, reason: "read-failed" });
});

test("subscription and periodic sampling use injected timers and isolate listener failures", () => {
  const managers = makeManagers({
    processes: [{ processId: "proc_1", pid: 1, state: "running" }],
  });
  const realSetInterval = globalThis.setInterval;
  const realClearInterval = globalThis.clearInterval;
  const timers = [];
  let cleared = null;
  const seen = [];
  const monitor = createBrowserHealthMonitor({
    ...managers,
    now: NOW,
    readProcessResources: () => ({ available: false, reason: "unsupported-platform" }),
    intervalMs: 1234,
    setIntervalImpl: (fn, ms) => {
      const timer = { fn, ms };
      timers.push(timer);
      return timer;
    },
    clearIntervalImpl: (timer) => { cleared = timer; },
  });

  assert.equal(monitor.running, false);
  assert.equal(monitor.latest, null);
  const unsubscribeBad = monitor.subscribe(() => { throw new Error("listener failed"); });
  const unsubscribe = monitor.subscribe((report) => seen.push(report));
  assert.equal(typeof unsubscribeBad, "function");

  const first = monitor.start();
  assert.equal(first.status, "healthy");
  assert.equal(monitor.running, true);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 1234);
  assert.equal(monitor.start().status, "healthy");
  assert.equal(timers.length, 1);
  timers[0].fn();
  assert.equal(seen.length, 2);
  assert.equal(seen[1].at, "2026-12-22T12:00:00.000Z");
  assert.equal(monitor.latest, seen[1]);

  monitor.stop();
  assert.equal(monitor.running, false);
  assert.equal(cleared, timers[0]);
  monitor.stop();
  unsubscribe();
  unsubscribeBad();
  assert.equal(monitor.start({ intervalMs: 99 }).status, "healthy");
  assert.equal(timers[1].ms, 99);
  monitor.stop();
  assert.equal(typeof realSetInterval, "function");
  assert.equal(typeof realClearInterval, "function");
});

test("health monitor validates dependencies, listeners and options", () => {
  const managers = makeManagers();
  assert.throws(() => createBrowserHealthMonitor(), (error) => error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserHealthMonitor({ cdpManager: managers.cdpManager }), (error) => error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserHealthMonitor({ processManager: managers.processManager }), (error) => error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserHealthMonitor({ ...managers, sessionManager: {} }), (error) => error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserHealthMonitor({ ...managers, readProcessResources: "nope" }), (error) => error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserHealthMonitor({ ...managers, now: "nope" }), (error) => error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserHealthMonitor({ ...managers, limits: { maxRssBytes: 0 } }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  assert.throws(() => createBrowserHealthMonitor({ ...managers, intervalMs: MAX_HEALTH_INTERVAL_MS + 1 }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  assert.equal(DEFAULT_HEALTH_INTERVAL_MS, 30_000);
  assert.deepEqual(DEFAULT_RESOURCE_LIMITS, { maxRssBytes: null });

  const monitor = createBrowserHealthMonitor({ ...managers, now: NOW });
  assert.throws(() => monitor.subscribe(null), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
  assert.throws(() => monitor.start({ intervalMs: 0 }), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
});
