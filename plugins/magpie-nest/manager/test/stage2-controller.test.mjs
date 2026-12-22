import test from "node:test";
import assert from "node:assert/strict";
import { createSnapshotController } from "../src/ui/controller.js";
import { createPageTransport } from "../src/ui/transport-adapter.js";

function snapshot(generatedAt = "2026-12-19T10:00:00.000Z") {
  return {
    generatedAt,
    sources: {
      hello: { status: "fresh", data: { name: "magpie", version: "0.1.6758" }, observedAt: generatedAt, source: "test", error: null },
      models: { status: "fresh", data: { models: [] }, observedAt: generatedAt, source: "test", error: null },
      accounts: { status: "fresh", data: { accounts: [] }, observedAt: generatedAt, source: "test", error: null },
      quotas: { status: "fresh", data: { quotas: [] }, observedAt: generatedAt, source: "test", error: null },
    },
  };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("refresh controller ignores superseded responses and keeps the newest snapshot", async () => {
  const first = deferred();
  const second = deferred();
  const calls = [];
  const transport = { request: (path, init) => {
    calls.push({ path, init });
    if (calls.length === 1) return first.promise;
    if (calls.length === 2) return second.promise;
    return Promise.resolve(new Response(JSON.stringify(snapshot("2026-12-19T10:03:00Z")), { status: 200 }));
  } };
  const ctrl = createSnapshotController({ transport });
  const states = [];
  ctrl.subscribe((state) => states.push(state.status));
  const p1 = ctrl.refresh();
  assert.equal(ctrl.state.status, "loading");
  const p2 = ctrl.refresh();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.signal.aborted, true);
  assert.deepEqual(states, ["loading", "loading"]);
  second.resolve(new Response(JSON.stringify(snapshot("2026-12-19T10:02:00Z")), { status: 200, headers: { "content-type": "application/json" } }));
  await p2;
  assert.equal(ctrl.state.status, "ready");
  assert.equal(ctrl.state.snapshot.generatedAt, "2026-12-19T10:02:00Z");
  first.reject(new Error("late old failure"));
  await p1;
  assert.equal(ctrl.state.status, "ready");
  assert.equal(ctrl.state.snapshot.generatedAt, "2026-12-19T10:02:00Z");
  const p3 = ctrl.refresh();
  assert.equal(ctrl.state.status, "refreshing");
  await p3;
  assert.equal(ctrl.state.status, "ready");
});

test("failed refresh marks the previous snapshot stale and keeps its data visible", async () => {
  let mode = "ok";
  const transport = { request: async () => {
    if (mode === "ok") return new Response(JSON.stringify(snapshot("2026-12-19T10:00:00Z")), { status: 200 });
    if (mode === "http") return new Response("nope", { status: 503 });
    if (mode === "json") return new Response("{broken", { status: 200 });
    if (mode === "invalid") return new Response(JSON.stringify({ generatedAt: "bad", sources: {} }), { status: 200 });
    throw Object.assign(new Error("network"), { safeMessage: "loopback connection refused" });
  } };
  const ctrl = createSnapshotController({ transport });
  await ctrl.refresh();
  assert.equal(ctrl.state.status, "ready");
  for (const [next, expected] of [["http", "Service returned HTTP 503"], ["json", "Service returned an invalid snapshot"], ["invalid", "Service returned an invalid snapshot"], ["throw", "loopback connection refused"]]) {
    mode = next;
    await ctrl.refresh();
    assert.equal(ctrl.state.status, "stale");
    assert.equal(ctrl.state.error, expected);
    assert.equal(ctrl.state.snapshot.generatedAt, "2026-12-19T10:00:00Z");
  }
});

test("initial failures are unavailable and timeouts use a safe message", async () => {
  const transport = { request: (path, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")));
  }) };
  const ctrl = createSnapshotController({ transport, timeoutMs: 10 });
  await ctrl.refresh();
  assert.equal(ctrl.state.status, "unavailable");
  assert.equal(ctrl.state.error, "Request timed out");
  assert.equal(ctrl.state.snapshot, null);
});

test("subscriber exceptions cannot break refresh and shutdown aborts in-flight work", async () => {
  let aborted = false;
  let resolveRequest;
  const transport = { request: (path, init) => new Promise((resolve) => {
    resolveRequest = resolve;
    init.signal.addEventListener("abort", () => { aborted = true; }, { once: true });
  }) };
  const ctrl = createSnapshotController({ transport, timeoutMs: 50 });
  const seen = [];
  ctrl.subscribe(() => { throw new Error("listener failed"); });
  ctrl.subscribe((state) => { seen.push(state.status); });
  const running = ctrl.refresh();
  assert.equal(ctrl.state.status, "loading");
  ctrl.shutdown();
  assert.equal(aborted, true);
  assert.equal(ctrl.state.status, "unavailable");
  assert.equal(ctrl.state.error, "Service client shut down");
  resolveRequest(new Response(JSON.stringify(snapshot()), { status: 200 }));
  await running;
  assert.equal(ctrl.state.status, "unavailable");
  assert.equal(ctrl.state.snapshot, null);
  ctrl.shutdown();
  assert.deepEqual(seen, ["loading", "unavailable"]);
  await ctrl.refresh();
  assert.equal(ctrl.state.status, "unavailable");
});

test("page transport adapter prefers the Host bridge and falls back to the page service on stock Magpie", async () => {
  const calls = [];
  const bridge = {
    async request(path, init) { calls.push({ path, init }); return new Response("ok"); },
  };
  const transport = createPageTransport({
    locationLike: { origin: "http://127.0.0.1:3487", pathname: "/" },
    fetchImpl: async () => { throw new Error("direct fetch must not run"); },
    bridge,
  });
  assert.equal(transport.kind, "host-bridge");
  await transport.request("/api/ping");
  assert.equal(calls[0].path, "/api/ping");

  const fetched = [];
  const direct = createPageTransport({
    locationLike: { origin: "http://127.0.0.1:3487", pathname: "/" },
    fetchImpl: async (url, init) => { fetched.push({ url, init }); return new Response("ok"); },
    bridge: null,
  });
  assert.equal(direct.kind, "page-service");
  await direct.request("/api/ping", { headers: { Accept: "application/json" } });
  assert.equal(fetched[0].url, "http://127.0.0.1:3487/api/ping");
  assert.equal(fetched[0].init.credentials, "omit");

  const token = "cd".repeat(32);
  const proxied = [];
  const web = createPageTransport({
    locationLike: { origin: "http://127.0.0.1:8090", pathname: `/_magpie/plugin/${token}/_magpie/service/` },
    fetchImpl: async (url) => { proxied.push(url); return new Response("ok"); },
    bridge: null,
  });
  await web.request("/api/snapshot");
  assert.equal(
    proxied[0],
    `http://127.0.0.1:8090/_magpie/plugin/${token}/_magpie/service/api/snapshot`,
  );
  assert.throws(() => createPageTransport({ locationLike: { origin: "https://example.com", pathname: "/" }, fetchImpl: async () => new Response() }), (e) => e.safeMessage && !e.message.includes("example"));
  assert.throws(() => createPageTransport({ locationLike: null, fetchImpl: async () => new Response() }), /unavailable/);
});
