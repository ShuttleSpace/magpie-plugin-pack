import test from "node:test";
import assert from "node:assert/strict";
import {
  ContractError,
  ERROR_CODES,
  FALLBACK_CAPABILITIES,
  createCircuitBreaker,
  createFallbackHealthManager,
  createFailoverManager,
  normalizeFallbackCapabilities,
} from "../src/index.js";

function capabilityEntry(status) {
  return status === "unknown" ? { status } : { status, evidence: "stage 6.4 test fixture", evidenceKind: "manual" };
}

function makeAdapter(engineId, capabilityOverrides = {}, chatImpl = null) {
  const statuses = {};
  for (const key of FALLBACK_CAPABILITIES) statuses[key] = { status: "unknown" };
  Object.assign(statuses, { chat: "supported", streaming: "supported" }, capabilityOverrides);
  for (const key of Object.keys(statuses)) {
    if (typeof statuses[key] === "string") statuses[key] = capabilityEntry(statuses[key]);
  }
  const capabilities = normalizeFallbackCapabilities(statuses);
  return {
    engineId,
    isolation: "process",
    describeCapabilities: () => capabilities,
    async listModels() {
      return ["mock-model"];
    },
    async *chat(request, options) {
      if (chatImpl) {
        yield* chatImpl(request, options);
        return;
      }
      yield { type: "text.delta", text: "ok" };
      yield { type: "done", finishReason: "stop" };
    },
    start() {},
    close() {},
    running: false,
  };
}

test("circuit breaker opens, cools down to half-open, closes on probe success, reopens on probe failure", () => {
  let current = 0;
  const breaker = createCircuitBreaker({
    engineId: "web-ai-browser",
    failureThreshold: 2,
    cooldownMs: 1_000,
    successThreshold: 1,
    halfOpenMaxCalls: 1,
    now: () => current,
  });
  assert.equal(breaker.state, "closed");
  assert.equal(breaker.allow(), true);
  breaker.recordFailure();
  assert.equal(breaker.state, "closed");
  breaker.recordFailure();
  assert.equal(breaker.state, "open");
  assert.equal(breaker.allow(), false);
  assert.equal(breaker.snapshot().failures, 2);

  current = 999;
  assert.equal(breaker.state, "open");
  current = 1_000;
  assert.equal(breaker.state, "half-open");
  assert.equal(breaker.allow(), true);
  assert.equal(breaker.allow(), false, "half-open admits at most one probe");
  breaker.recordFailure();
  assert.equal(breaker.state, "open");
  assert.equal(breaker.allow(), false);

  current = 2_000;
  assert.equal(breaker.state, "half-open");
  assert.equal(breaker.allow(), true);
  breaker.recordSuccess();
  assert.equal(breaker.state, "closed");
  assert.equal(breaker.snapshot().failures, 0);
});

test("circuit breaker release frees a half-open probe slot without counting success or failure", () => {
  let current = 0;
  const breaker = createCircuitBreaker({ failureThreshold: 1, cooldownMs: 100, now: () => current });
  breaker.recordFailure();
  assert.equal(breaker.state, "open");
  current = 100;
  assert.equal(breaker.allow(), true);
  breaker.release();
  assert.equal(breaker.allow(), true, "released probe slot is available again");
  assert.equal(breaker.state, "half-open");
});

test("health manager starts unknown, marks healthy/unhealthy from probes, and times out", async () => {
  let current = Date.parse("2026-12-22T00:00:00.000Z");
  let mode = "ok";
  const health = createFallbackHealthManager({
    now: () => new Date(current),
    timeoutMs: 20,
    engines: {
      "web-ai-browser": async () => {
        if (mode === "fail") throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_EXITED, "exited");
        if (mode === "hang") await new Promise(() => {});
        return ["m"];
      },
    },
  });
  assert.equal(health.get("web-ai-browser").status, "unknown");
  assert.equal(health.get("web-ai-universal").status, "unknown");

  let snap = await health.check("web-ai-browser");
  assert.equal(snap.status, "healthy");
  assert.equal(snap.lastCheckedAt, "2026-12-22T00:00:00.000Z");
  assert.equal(snap.lastErrorCode, null);

  mode = "fail";
  current += 1_000;
  snap = await health.check("web-ai-browser");
  assert.equal(snap.status, "unhealthy");
  assert.equal(snap.consecutiveFailures, 1);
  assert.equal(snap.lastErrorCode, ERROR_CODES.FALLBACK_ADAPTER_EXITED);

  mode = "hang";
  snap = await health.check("web-ai-browser");
  assert.equal(snap.status, "unhealthy");
  assert.equal(snap.consecutiveFailures, 2);
  assert.equal(snap.lastErrorCode, ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT);

  mode = "ok";
  snap = await health.check("web-ai-browser");
  assert.equal(snap.status, "healthy");
  assert.equal(snap.consecutiveFailures, 0);
  assert.equal(health.list().length, 1);
  await assert.rejects(() => health.check("web-ai-universal"), (error) => error.code === ERROR_CODES.INVALID_REQUEST);
});

test("failover selects only capable, healthy, non-open engines and fails closed", async () => {
  const browserEngine = makeAdapter("web-ai-browser", { "tool-calling": "unknown" });
  const universal = makeAdapter("web-ai-universal", { "tool-calling": "translated" });
  const health = createFallbackHealthManager({
    engines: {
      "web-ai-browser": async () => [],
      "web-ai-universal": async () => [],
    },
  });
  const failover = createFailoverManager({ adapters: { "web-ai-browser": browserEngine, "web-ai-universal": universal }, healthManager: health });

  assert.throws(
    () => failover.selectEngine(),
    (error) => error.code === ERROR_CODES.FALLBACK_NO_ENGINE_AVAILABLE,
  );
  await health.check("web-ai-browser");
  await health.check("web-ai-universal");
  assert.equal(failover.selectEngine().engineId, "web-ai-browser");
  assert.equal(failover.selectEngine({ requiredCapabilities: ["chat", "tool-calling"] }).engineId, "web-ai-universal");
  assert.throws(
    () => failover.selectEngine({ requiredCapabilities: ["chat", "tool-calling"], engineOrder: ["web-ai-browser"] }),
    (error) => error.code === ERROR_CODES.FALLBACK_NO_ENGINE_AVAILABLE,
  );
  const snap = failover.snapshot({ requiredCapabilities: ["chat", "tool-calling"] });
  assert.deepEqual(snap.map((row) => row.eligible), [false, true]);
  assert.deepEqual(snap[0].reasons, ["capability:tool-calling"]);
});

test("failover retries the next engine only on proven pre-acceptance failure", async () => {
  const calls = [];
  const first = makeAdapter("web-ai-browser", {}, async function* () {
    calls.push("web-ai-browser");
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "request rejected before sending", {
      retryable: true,
      indeterminate: false,
    });
  });
  const second = makeAdapter("web-ai-universal", {}, async function* () {
    calls.push("web-ai-universal");
    yield { type: "text.delta", text: "fallback" };
    yield { type: "done", finishReason: "stop" };
  });
  const health = createFallbackHealthManager({
    engines: { "web-ai-browser": async () => [], "web-ai-universal": async () => [] },
  });
  await health.check("web-ai-browser");
  await health.check("web-ai-universal");
  const failover = createFailoverManager({
    adapters: { "web-ai-browser": first, "web-ai-universal": second },
    healthManager: health,
    failureThreshold: 2,
  });
  const events = [];
  for await (const event of failover.chat({ model: "auto", messages: [{ role: "user", content: "hi" }] })) {
    events.push(event);
  }
  assert.deepEqual(calls, ["web-ai-browser", "web-ai-universal"]);
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "done"]);
  assert.equal(failover.snapshot()[0].circuit.failures, 1);
  assert.equal(failover.snapshot()[1].circuit.failures, 0);
});

test("failover never retries after output, on timeout, or on indeterminate errors", async () => {
  async function runScenario(error) {
    const calls = [];
    const first = makeAdapter("web-ai-browser", {}, async function* () {
      calls.push("web-ai-browser");
      yield { type: "text.delta", text: "partial" };
      throw error;
    });
    const second = makeAdapter("web-ai-universal", {}, async function* () {
      calls.push("web-ai-universal");
      yield { type: "text.delta", text: "should-not-run" };
    });
    let current = Date.parse("2026-12-22T01:00:00.000Z");
    const health = createFallbackHealthManager({
      engines: { "web-ai-browser": async () => [], "web-ai-universal": async () => [] },
    });
    await health.check("web-ai-browser");
    await health.check("web-ai-universal");
    const failover = createFailoverManager({
      adapters: { "web-ai-browser": first, "web-ai-universal": second },
      healthManager: health,
      failureThreshold: 1,
      cooldownMs: 500,
      now: () => current,
    });
    const seen = [];
    await assert.rejects(async () => {
      for await (const event of failover.chat({ model: "auto", messages: [] })) seen.push(event);
    }, (thrown) => thrown === error);
    assert.deepEqual(calls, ["web-ai-browser"]);
    assert.deepEqual(seen.map((event) => event.type), ["text.delta"]);
    assert.equal(failover.snapshot()[0].circuit.state, "open");
    return failover;
  }

  await runScenario(new ContractError(ERROR_CODES.PROVIDER_ERROR, "indeterminate", { retryable: true, indeterminate: true }));
  await runScenario(new ContractError(ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT, "timeout"));
  await runScenario(new ContractError(ERROR_CODES.FALLBACK_ADAPTER_EXITED, "exited mid-stream", { retryable: true, indeterminate: false }));
});

test("failover does not retry a pre-output non-retryable error", async () => {
  const calls = [];
  const first = makeAdapter("web-ai-browser", {}, async function* () {
    calls.push("web-ai-browser");
    throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT, "timeout before output");
  });
  const second = makeAdapter("web-ai-universal", {}, async function* () {
    calls.push("web-ai-universal");
    yield { type: "done", finishReason: "stop" };
  });
  const health = createFallbackHealthManager({ engines: { "web-ai-browser": async () => [], "web-ai-universal": async () => [] } });
  await health.check("web-ai-browser");
  await health.check("web-ai-universal");
  const failover = createFailoverManager({ adapters: { "web-ai-browser": first, "web-ai-universal": second }, healthManager: health });
  await assert.rejects(async () => {
    for await (const _event of failover.chat({ messages: [] })) {
      // no events expected
    }
  }, (error) => error.code === ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT);
  assert.deepEqual(calls, ["web-ai-browser"]);
});

test("an open circuit skips the engine and half-open probe success closes it", async () => {
  let current = Date.parse("2026-12-22T02:00:00.000Z");
  const calls = [];
  let failOnce = true;
  const first = makeAdapter("web-ai-browser", {}, async function* () {
    calls.push("web-ai-browser");
    if (failOnce) {
      failOnce = false;
      throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "not started");
    }
    yield { type: "text.delta", text: "primary" };
    yield { type: "done", finishReason: "stop" };
  });
  const second = makeAdapter("web-ai-universal", {}, async function* () {
    calls.push("web-ai-universal");
    yield { type: "text.delta", text: "ok" };
    yield { type: "done", finishReason: "stop" };
  });
  const health = createFallbackHealthManager({ engines: { "web-ai-browser": async () => [], "web-ai-universal": async () => [] } });
  await health.check("web-ai-browser");
  await health.check("web-ai-universal");
  const failover = createFailoverManager({
    adapters: { "web-ai-browser": first, "web-ai-universal": second },
    healthManager: health,
    failureThreshold: 1,
    cooldownMs: 1_000,
    now: () => current,
  });
  async function consume() {
    for await (const _event of failover.chat({ messages: [] })) {
      // drain
    }
  }
  await consume();
  assert.deepEqual(calls, ["web-ai-browser", "web-ai-universal"]);
  assert.equal(failover.snapshot()[0].circuit.state, "open");

  calls.length = 0;
  await consume();
  assert.deepEqual(calls, ["web-ai-universal"], "open circuit skips the engine");

  current += 1_000;
  calls.length = 0;
  await consume();
  assert.deepEqual(calls, ["web-ai-browser"]);
  assert.equal(failover.snapshot()[0].circuit.state, "closed", "half-open probe success closes the circuit");
});

test("abort before start throws cancellation and does not touch circuits", async () => {
  const adapter = makeAdapter("web-ai-browser", {}, async function* () {
    yield { type: "text.delta", text: "x" };
  });
  const health = createFallbackHealthManager({ engines: { "web-ai-browser": async () => [] } });
  await health.check("web-ai-browser");
  const failover = createFailoverManager({ adapters: { "web-ai-browser": adapter }, healthManager: health });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(async () => {
    for await (const _event of failover.chat({ messages: [] }, { signal: controller.signal })) {
      // no events expected
    }
  }, (error) => error.code === ERROR_CODES.REQUEST_CANCELLED);
  assert.equal(failover.snapshot()[0].circuit.failures, 0);
});

test("manager validates adapters, capabilities and engine order", () => {
  assert.throws(
    () => createFailoverManager({ adapters: { unknown: makeAdapter("web-ai-browser") } }),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  assert.throws(
    () => createFailoverManager({ adapters: { "web-ai-browser": makeAdapter("web-ai-browser") }, engineOrder: [] }),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
});
