import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ContractError,
  ERROR_CODES,
  FIXTURES,
  createBrowserRuntimeStatus,
  parseAccounts,
  parseQuotas,
  toPublicAccounts,
  toPublicQuotas,
} from "../src/index.js";
import { createControlCenterService } from "../src/server/service.js";
import { createNestBridge } from "../src/ui/nest-bridge.js";
import { describeBrowserRuntime } from "../src/ui/view-model.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const OBSERVED = "2026-12-22T11:55:00.000Z";

function fakeRuntime() {
  const engine = {
    engineId: "system-chrome",
    displayName: "System Chrome",
    management: "system",
    enabled: true,
    status: "detected",
    version: "131.0.0.0",
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    profileDir: "/Users/someone/Library/Application Support/Google/Chrome",
    previousVersion: null,
    pinnedVersion: null,
    reason: null,
  };
  return {
    engineStore: {
      listEngines: () => [engine],
      preferredEngine: () => ({ engineId: "system-chrome", source: "system", requiresDownload: false }),
    },
    processManager: { list: () => [{ processId: "proc_1", engineId: "system-chrome", pid: 4242, state: "running" }] },
    cdpManager: { list: () => [{ connectionId: "cdp_1", state: "open", processId: "proc_1" }] },
    sessionManager: { list: () => [{ browserSessionId: "bs_1", status: "ready", code: null }] },
    healthMonitor: {
      sample: () => ({
        at: "2026-12-22T11:59:00.000Z",
        status: "healthy",
        counts: { healthy: 3, degraded: 0, unhealthy: 0, unknown: 0 },
        processes: [],
      }),
    },
    now: () => new Date("2026-12-22T12:00:00.000Z"),
  };
}

function makeSnapshot(browser) {
  const accounts = toPublicAccounts(parseAccounts(FIXTURES.accounts.summary, { modelsMode: "summary" }))
    .map((account, index) => ({ ...account, accountRef: `acct_ref_${index}` }));
  const quotas = toPublicQuotas(parseQuotas(FIXTURES.quotas));
  const fresh = (data) => ({ status: "fresh", data, observedAt: OBSERVED, source: "fixture", error: null });
  return {
    generatedAt: OBSERVED,
    browser,
    sources: {
      hello: fresh({ name: "magpie", version: "0.1.6863" }),
      models: fresh({ models: [{ kind: "summary", id: "fixture/alpha-1", displayName: "Fixture Alpha 1" }] }),
      accounts: fresh({ accounts }),
      quotas: fresh({ object: "list", quotas }),
    },
  };
}

function transportWith(getSnapshot) {
  return {
    request: async (requestPath) => {
      if (requestPath === "/api/snapshot") {
        const snapshot = getSnapshot();
        if (!snapshot) return new Response("unavailable", { status: 503 });
        return new Response(JSON.stringify(snapshot), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("not found", { status: 404 });
    },
  };
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

test("runtime status is honestly unavailable when unconfigured and validates managers", () => {
  const status = createBrowserRuntimeStatus({ now: () => new Date("2026-12-22T12:00:00.000Z") });
  const snapshot = status.snapshot();
  assert.equal(snapshot.available, false);
  assert.equal(snapshot.reason, "browser runtime is not configured");
  assert.equal(snapshot.at, "2026-12-22T12:00:00.000Z");
  assert.deepEqual(snapshot.engines, []);
  assert.deepEqual(snapshot.processes, []);
  assert.deepEqual(snapshot.cdpConnections, []);
  assert.deepEqual(snapshot.sessions, []);
  assert.equal(snapshot.health, null);
  assert.equal(snapshot.preferredEngine, null);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.throws(() => createBrowserRuntimeStatus({ engineStore: {} }), (error) => error instanceof ContractError && error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createBrowserRuntimeStatus({ processManager: { list: "nope" } }), ContractError);
  assert.throws(() => createBrowserRuntimeStatus({ now: "nope" }), ContractError);
});

test("runtime status snapshot exposes only safe bounded fields", () => {
  const status = createBrowserRuntimeStatus(fakeRuntime());
  const snapshot = status.snapshot();
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.reason, null);
  assert.equal(snapshot.engines.length, 1);
  assert.deepEqual({ ...snapshot.engines[0] }, {
    id: "system-chrome",
    name: "System Chrome",
    management: "system",
    enabled: true,
    status: "detected",
    version: "131.0.0.0",
    previousVersion: null,
    pinnedVersion: null,
    reason: null,
  });
  assert.deepEqual(snapshot.processes.map((p) => ({ processId: p.processId, engineId: p.engineId, state: p.state })), [{ processId: "proc_1", engineId: "system-chrome", state: "running" }]);
  assert.deepEqual(snapshot.preferredEngine, { engineId: "system-chrome", source: "system", requiresDownload: false });
  assert.equal("pid" in snapshot.processes[0], false);
  assert.equal(snapshot.cdpConnections.length, 1);
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.health.status, "healthy");
  assert.equal(snapshot.health.counts.healthy, 3);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("/Applications/"), false);
  assert.equal(serialized.includes("profileDir"), false);
  assert.equal(serialized.includes("4242"), false);
  assert.equal(Object.isFrozen(snapshot.engines[0]), true);
  // Throwing managers degrade honestly instead of failing the snapshot.
  const broken = createBrowserRuntimeStatus({
    engineStore: { listEngines: () => { throw new Error("boom"); } },
    healthMonitor: { sample: () => { throw new Error("boom"); } },
  }).snapshot();
  assert.equal(broken.available, true);
  assert.deepEqual(broken.engines, []);
  assert.equal(broken.health.status, "unknown");
});

test("service snapshot includes browser status with empty default and injected runtime", async () => {
  const fetchImpl = async () => { throw new Error("offline"); };
  const plain = createControlCenterService({ address: "127.0.0.1:3495", fetchImpl, now: () => new Date("2026-12-22T12:00:00.000Z") });
  const plainSnapshot = await plain.snapshot();
  assert.equal(plainSnapshot.browser.available, false);
  assert.equal(plainSnapshot.browser.reason, "browser runtime is not configured");
  assert.equal(plainSnapshot.sources.hello.status !== "fresh", true);

  const wired = createControlCenterService({
    address: "127.0.0.1:3495",
    fetchImpl,
    now: () => new Date("2026-12-22T12:00:00.000Z"),
    browserRuntime: fakeRuntime(),
  });
  const wiredSnapshot = await wired.snapshot();
  assert.equal(wiredSnapshot.browser.available, true);
  assert.equal(wiredSnapshot.browser.engines[0].id, "system-chrome");
  assert.equal(wiredSnapshot.browser.health.status, "healthy");
});

test("bridge browser.listEngines reflects fresh and unavailable snapshot status", async () => {
  const available = createBrowserRuntimeStatus(fakeRuntime()).snapshot();
  const freshBridge = createNestBridge({ transport: transportWith(() => makeSnapshot(available)), storage: memoryStorage(), now: () => NOW });
  try {
    await freshBridge.initialize();
    const result = await freshBridge.browser.listEngines();
    assert.equal(result.freshness.state, "fresh");
    const systemChrome = result.data.find((engine) => engine.id === "system-chrome");
    assert.equal(systemChrome.live.status, "detected");
    assert.equal(systemChrome.live.version, "131.0.0.0");
    assert.equal("executablePath" in systemChrome.live, false);
  } finally {
    freshBridge.dispose();
  }

  const unavailable = createBrowserRuntimeStatus().snapshot();
  const unavailableBridge = createNestBridge({ transport: transportWith(() => makeSnapshot(unavailable)), storage: memoryStorage(), now: () => NOW });
  try {
    await unavailableBridge.initialize();
    const result = await unavailableBridge.browser.listEngines();
    assert.equal(result.freshness.state, "unavailable");
    assert.equal(result.freshness.reason, "browser runtime is not configured");
    assert.deepEqual(result.data, []);
    assert.equal(result.warnings.length > 0, true);
  } finally {
    unavailableBridge.dispose();
  }
});

test("browser view model reports live engines and the page stays read-only", async () => {
  const live = createBrowserRuntimeStatus(fakeRuntime()).snapshot();
  const view = describeBrowserRuntime(live);
  assert.equal(view.available, true);
  assert.equal(view.healthStatus, "healthy");
  assert.equal(view.counts.healthy, 3);
  assert.equal(view.processCount, 1);
  assert.equal(view.connectionCount, 1);
  assert.equal(view.sessionCount, 1);
  assert.equal(view.at, "2026-12-22T12:00:00.000Z");
  assert.deepEqual(view.preferredEngine, { id: "system-chrome", source: "system", requiresDownload: false });
  const systemChrome = view.engines.find((engine) => engine.name === "System Chrome" || engine.id === "system-chrome");
  assert.equal(systemChrome.installation, "已检测到 · 131.0.0.0");
  assert.equal(systemChrome.verification, "未做运行时探测");
  assert.match(view.note, /只读快照/);

  const offline = describeBrowserRuntime(null);
  assert.equal(offline.available, false);
  assert.equal(offline.engines.every((engine) => engine.installation === "Unknown" && engine.verification === "Unverified"), true);
  assert.match(offline.reason, /尚未接入/);
  assert.equal(Object.isFrozen(offline), true);

  const app = await readFile(path.join(root, "web/app.js"), "utf8");
  assert.match(app, /describeBrowserRuntime\(snapshot\?\.browser/);
  assert.match(app, /运行时健康/);
  assert.match(app, /来自本地只读状态快照/);
  assert.match(app, /操作尚未开放/);
  assert.equal(/\sstyle\s*=/.test(app), false);
  assert.equal(/\son[a-z]+\s*=/.test(app), false);
  assert.equal(app.includes("executablePath"), false);
  assert.equal(app.includes("http://") || app.includes("https://"), false);
});
