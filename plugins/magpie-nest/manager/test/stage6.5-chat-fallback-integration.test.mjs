import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createControlCenterService } from "../src/server/service.js";
import { createControlCenterServer } from "../src/server/http.js";
import { createChatFallback } from "../src/fallback/chat-fallback.js";
import { createFailoverManager } from "../src/fallback/failover-manager.js";
import { createFallbackHealthManager } from "../src/fallback/health-manager.js";
import { describeExecutionPath, describeFallbackStatus } from "../src/ui/view-model.js";

const TEST_SECRET = "{{SECRET_cctest0123456789abcdef0123456789abcdef}}";

function fakeFailover({ events = [], eligible = true } = {}) {
  const calls = [];
  return {
    calls,
    snapshot() {
      return [{
        engineId: "web-ai-browser",
        configured: true,
        eligible,
        reasons: eligible ? [] : ["health:unhealthy"],
        health: { status: eligible ? "healthy" : "unhealthy" },
        circuit: { state: "closed" },
      }];
    },
    async *chat(request, { onEngine } = {}) {
      calls.push(request);
      if (typeof onEngine === "function") onEngine("web-ai-browser");
      for (const event of events) yield event;
    },
  };
}

function fallbackEvents(text = "备用回复") {
  return [
    { type: "text.delta", text },
    { type: "done", finishReason: "stop", usageUnavailable: true },
  ];
}

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

async function collect(generator) {
  const events = [];
  for await (const event of generator) events.push(event);
  return events;
}

test("chat fallback reports an honest unconfigured status and safe DTO", () => {
  const unconfigured = createChatFallback();
  const empty = unconfigured.status();
  assert.equal(empty.configured, false);
  assert.equal(empty.available, false);
  assert.match(empty.reason, /not configured/);
  assert.deepEqual(empty.engines, []);

  const configured = createChatFallback({ failover: fakeFailover({ eligible: true }) });
  const status = configured.status();
  assert.equal(status.configured, true);
  assert.equal(status.available, true);
  assert.equal(status.engines[0].engineId, "web-ai-browser");
  assert.equal(status.engines[0].health, "healthy");
  assert.equal(status.engines[0].circuit, "closed");
  assert.equal(configured.available(), true);
});

test("service auto path falls back only after a proven pre-acceptance primary failure", async () => {
  let primaryCalls = 0;
  const failover = fakeFailover({ events: fallbackEvents("来自备用引擎") });
  const service = createControlCenterService({
    address: "http://127.0.0.1:1",
    timeoutMs: 1000,
    fetchImpl: async () => {
      primaryCalls += 1;
      return jsonResponse(503, { error: "not accepted" });
    },
    fallback: failover,
  });
  const session = service.createChatSession({ mode: "auto" });
  const events = await collect(service.chatTurn({
    conversationId: session.conversationId,
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "你好" }],
    executionPath: "auto",
  }));
  assert.equal(primaryCalls, 2, "the existing Stage 3.3 single replay still runs first");
  assert.equal(failover.calls.length, 1);
  const text = events.find((event) => event.type === "text.delta");
  assert.equal(text.text, "来自备用引擎");
  assert.equal(text.provider, "fallback:web-ai-browser");
  assert.equal(events.at(-1).type, "done");
  assert.equal(events.some((event) => event.type === "error"), false);

  const stored = service.getChatSession(session.conversationId);
  assert.equal(stored.messages.length, 2);
  assert.equal(stored.messages[0].role, "user");
  assert.equal(stored.messages[1].role, "assistant");
  assert.equal(stored.messages[1].content, "来自备用引擎");
  assert.equal(stored.messages[1].provider, "fallback:web-ai-browser");

  const snapshot = await service.snapshot();
  assert.equal(snapshot.fallback.available, true);
  assert.equal(snapshot.fallback.engines[0].engineId, "web-ai-browser");
});

test("primary-only and indeterminate primary failures never switch to fallback", async () => {
  for (const [executionPath, fetchImpl] of [
    ["primary", async () => jsonResponse(503, { error: "not accepted" })],
    ["auto", async () => { throw new Error("socket hang up"); }],
  ]) {
    const failover = fakeFailover({ events: fallbackEvents() });
    const service = createControlCenterService({
      address: "http://127.0.0.1:1",
      timeoutMs: 1000,
      fetchImpl,
      fallback: failover,
    });
    const session = service.createChatSession({ mode: "auto" });
    const events = await collect(service.chatTurn({
      conversationId: session.conversationId,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
      executionPath,
    }));
    assert.equal(failover.calls.length, 0, executionPath);
    assert.equal(events.at(-1).type, "error");
  }
});

test("explicit fallback path bypasses the primary gateway and pinned sessions refuse it", async () => {
  let gatewayCalls = 0;
  const failover = fakeFailover({ events: fallbackEvents("only fallback") });
  const service = createControlCenterService({
    address: "http://127.0.0.1:1",
    timeoutMs: 1000,
    fetchImpl: async () => { gatewayCalls += 1; return jsonResponse(500, {}); },
    fallback: failover,
  });
  const autoSession = service.createChatSession({ mode: "auto" });
  const events = await collect(service.chatTurn({
    conversationId: autoSession.conversationId,
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
    executionPath: "fallback",
  }));
  assert.equal(gatewayCalls, 0);
  assert.equal(events.find((event) => event.type === "text.delta").text, "only fallback");

  const pinnedSession = service.createChatSession({ mode: "pinned", accountRef: "acct_0123456789abcdef" });
  await assert.rejects(
    () => collect(service.chatTurn({
      conversationId: pinnedSession.conversationId,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
      executionPath: "fallback",
    })),
    (error) => error.code === "INVALID_REQUEST",
  );
  assert.equal(failover.calls.length, 1);
});

test("unavailable fallback leaves the primary error untouched and invalid executionPath is rejected", async () => {
  const failover = fakeFailover({ events: fallbackEvents(), eligible: false });
  const service = createControlCenterService({
    address: "http://127.0.0.1:1",
    timeoutMs: 1000,
    fetchImpl: async () => jsonResponse(503, { error: "not accepted" }),
    fallback: failover,
  });
  const session = service.createChatSession({ mode: "auto" });
  const events = await collect(service.chatTurn({
    conversationId: session.conversationId,
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
    executionPath: "auto",
  }));
  assert.equal(failover.calls.length, 0);
  assert.equal(events.at(-1).type, "error");
  const snapshot = await service.snapshot();
  assert.equal(snapshot.fallback.available, false);
  await assert.rejects(
    () => collect(service.chatTurn({
      conversationId: session.conversationId,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
      executionPath: "invalid",
    })),
    (error) => error.code === "INVALID_REQUEST",
  );
});

test("failover manager reports the active engine before streaming", async () => {
  const adapter = {
    engineId: "web-ai-browser",
    isolation: "process",
    describeCapabilities: () => ({
      chat: { status: "supported", evidence: "runtime probe", evidenceKind: "runtime-probe" },
      streaming: { status: "supported", evidence: "runtime probe", evidenceKind: "runtime-probe" },
    }),
    listModels: async () => [],
    async *chat() {
      yield { type: "text.delta", text: "ok" };
      yield { type: "done", finishReason: "stop", usageUnavailable: true };
    },
  };
  const health = createFallbackHealthManager({
    engines: { "web-ai-browser": { probe: async () => ["mock-model"] } },
  });
  await health.check("web-ai-browser");
  assert.equal(health.get("web-ai-browser").status, "healthy");
  const seen = [];
  const manager = createFailoverManager({
    adapters: { "web-ai-browser": adapter },
    healthManager: health,
  });
  await collect(manager.chat(
    { model: "m", messages: [{ role: "user", content: "hi" }] },
    { onEngine: (engineId) => seen.push(engineId) },
  ));
  assert.deepEqual(seen, ["web-ai-browser"]);
});

test("HTTP accepts executionPath and rejects unknown values", async () => {
  const seen = [];
  const service = {
    async snapshot() { return { generatedAt: "2026-12-22T00:00:00.000Z", sources: {} }; },
    async sessionRoute() { return { status: "unavailable" }; },
    async *chatTurn(request) {
      seen.push(request.executionPath);
      yield { type: "text.delta", text: "ok" };
      yield { type: "done", finishReason: "stop", usageUnavailable: true };
    },
  };
  const server = createControlCenterServer({
    port: 0,
    service,
    serviceInfo: { name: "magpie-nest-manager", version: "9.9.9" },
    hostSecret: TEST_SECRET,
  });
  await server.start();
  try {
    const body = JSON.stringify({
      conversationId: "conv_0123456789abcdef0123456789abcdef",
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
      executionPath: "fallback",
    });
    const response = await fetch(`http://127.0.0.1:${server.port}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        "X-Magpie-Host-Secret": TEST_SECRET,
      },
      body,
    });
    assert.equal(response.status, 200);
    await response.text();
    assert.deepEqual(seen, ["fallback"]);

    const invalid = JSON.stringify({
      conversationId: "conv_0123456789abcdef0123456789abcdef",
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
      executionPath: "bogus",
    });
    const bad = await fetch(`http://127.0.0.1:${server.port}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(invalid)),
        "X-Magpie-Host-Secret": TEST_SECRET,
      },
      body: invalid,
    });
    assert.equal(bad.status, 400);
  } finally {
    await server.stop();
  }
});

test("view model describes execution paths and fallback status honestly", () => {
  const path = describeExecutionPath("fallback:web-ai-browser");
  assert.equal(path.id, "fallback");
  assert.equal(path.label, "备用引擎");
  assert.equal(path.detail, "web-ai-browser");
  assert.equal(describeExecutionPath("openai").id, "primary");
  assert.equal(describeExecutionPath(null).id, "unknown");

  assert.equal(describeFallbackStatus(null).state, "unknown");
  assert.equal(describeFallbackStatus({ configured: false, available: false, reason: "fallback engine is not configured", engines: [] }).state, "unconfigured");
  const available = describeFallbackStatus({ configured: true, available: true, engines: [{ engineId: "web-ai-browser", eligible: true }] });
  assert.equal(available.state, "available");
  assert.match(available.detail, /web-ai-browser/);
  assert.equal(describeFallbackStatus({ configured: true, available: false, engines: [] }).state, "unavailable");
});

test("Chat page renders execution path and fallback status from the snapshot", async () => {
  const app = await readFile(new URL("../web/app.js", import.meta.url), "utf8");
  assert.match(app, /describeFallbackStatus\(state\.snapshot\?\.fallback/);
  assert.match(app, /id: "chat-runtime-strip"/);
  assert.match(app, /"chat-path"/);
  assert.match(app, /executionPath: state\.chatPath/);
  assert.match(app, /describeExecutionPath\(message\.provider\)/);
});
