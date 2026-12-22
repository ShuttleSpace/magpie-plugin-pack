import test from "node:test";
import assert from "node:assert/strict";
import {
  ContractError,
  ERROR_CODES,
  assertFallbackAdapter,
  createDomSiteProfile,
  createWebAiBrowserAdapter,
  normalizeFallbackCapabilities,
} from "../src/index.js";

const CAPABILITIES = {
  chat: { status: "supported", evidence: "web AI browser fixture", evidenceKind: "manual" },
  streaming: { status: "supported", evidence: "web AI browser fixture", evidenceKind: "manual" },
};

const TEST_SITE = createDomSiteProfile({
  id: "fixture-site",
  url: "https://fixture.test/chat",
  models: ["fixture/web"],
  selectors: {
    promptSelector: "#prompt",
    sendSelector: "#send",
    responseSelector: ".answer",
    stopSelector: "#stop",
  },
  scripts: {
    loginCheck: () => "LOGIN",
    submit: (prompt) => `SUBMIT:${prompt}`,
    read: () => "READ",
    stop: () => "STOP",
  },
});

function makeSession({ snapshots = [], login = true, submit = true, onStop = null } = {}) {
  const events = [];
  let index = 0;
  return {
    events,
    async navigate({ url }) {
      events.push({ kind: "navigate", url });
      return { url, frameId: null, loaderId: null };
    },
    async evaluate({ expression }) {
      events.push({ kind: "evaluate", expression });
      if (expression === "LOGIN") return { type: "boolean", value: login };
      if (expression.startsWith("SUBMIT:")) return { type: "boolean", value: submit };
      if (expression === "READ") {
        const snapshot = typeof snapshots === "function" ? snapshots(index) : snapshots[Math.min(index, snapshots.length - 1)];
        index += 1;
        return { type: "object", value: snapshot };
      }
      if (expression === "STOP") {
        onStop?.();
        return { type: "boolean", value: true };
      }
      throw new Error(`unexpected expression: ${expression}`);
    },
  };
}

async function collect(iterator) {
  const events = [];
  for await (const event of iterator) events.push(event);
  return events;
}

test("web AI browser adapter drives the Stage 5 session and streams typed deltas", async () => {
  const session = makeSession({
    snapshots: [
      { text: "", reasoning: "", done: false },
      { text: "Hel", reasoning: "think", done: false },
      { text: "Hello", reasoning: "thinking", done: false },
      { text: "Hello world", reasoning: "thinking", done: true },
    ],
  });
  const adapter = createWebAiBrowserAdapter({
    browserSession: session,
    site: TEST_SITE,
    capabilities: CAPABILITIES,
    pollIntervalMs: 0,
    sleep: async () => {},
  });
  assert.equal(assertFallbackAdapter(adapter), adapter);
  assert.equal(adapter.engineId, "web-ai-browser");
  assert.equal(adapter.isolation, "process");
  assert.deepEqual(adapter.describeCapabilities(), normalizeFallbackCapabilities(CAPABILITIES));
  assert.deepEqual([...await adapter.listModels()], ["fixture/web"]);

  const events = await collect(adapter.chat({ engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] }));
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "reasoning.delta", "text.delta", "reasoning.delta", "text.delta", "done"]);
  assert.equal(events[0].text, "Hel");
  assert.equal(events[1].text, "think");
  assert.equal(events[2].text, "lo");
  assert.equal(events[3].text, "ing");
  assert.equal(events[4].text, " world");
  assert.equal(events[5].finishReason, "stop");
  assert.equal(events[5].usageUnavailable, true);
  assert.equal(session.events[0].kind, "navigate");
  assert.equal(session.events[0].url, "https://fixture.test/chat");
  assert.equal(session.events.some((entry) => entry.kind === "evaluate" && entry.expression === "SUBMIT:hi"), true);
});

test("web AI browser adapter fails closed when login, submit or snapshot is invalid", async () => {
  const notLoggedIn = createWebAiBrowserAdapter({
    browserSession: makeSession({ login: false }),
    site: TEST_SITE,
    capabilities: CAPABILITIES,
  });
  await assert.rejects(
    () => collect(notLoggedIn.chat({ engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] })),
    (error) => error.code === ERROR_CODES.FALLBACK_LOGIN_REQUIRED,
  );

  const noSubmit = createWebAiBrowserAdapter({
    browserSession: makeSession({ submit: false }),
    site: TEST_SITE,
    capabilities: CAPABILITIES,
  });
  await assert.rejects(
    () => collect(noSubmit.chat({ engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] })),
    (error) => error.code === ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE && error.retryable === true && error.indeterminate === false,
  );

  const badSnapshot = createWebAiBrowserAdapter({
    browserSession: makeSession({ snapshots: [{ text: "x", done: "yes" }] }),
    site: TEST_SITE,
    capabilities: CAPABILITIES,
  });
  await assert.rejects(
    () => collect(badSnapshot.chat({ engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] })),
    (error) => error.code === ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR,
  );
});

test("web AI browser adapter cancellation stops the page and yields cancelled", async () => {
  const controller = new AbortController();
  let stopped = false;
  const session = makeSession({
    snapshots: [{ text: "partial", reasoning: "", done: false }],
    onStop: () => { stopped = true; },
  });
  const adapter = createWebAiBrowserAdapter({
    browserSession: session,
    site: TEST_SITE,
    capabilities: CAPABILITIES,
    sleep: async () => { controller.abort(); },
  });
  const events = await collect(adapter.chat(
    { engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] },
    { signal: controller.signal },
  ));
  assert.deepEqual(events.map((event) => event.type), ["text.delta", "cancelled"]);
  assert.equal(stopped, true);

  const preAborted = new AbortController();
  preAborted.abort();
  const freshSession = makeSession();
  const fresh = createWebAiBrowserAdapter({ browserSession: freshSession, site: TEST_SITE, capabilities: CAPABILITIES });
  const beforeEvents = await collect(fresh.chat(
    { engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] },
    { signal: preAborted.signal },
  ));
  assert.deepEqual(beforeEvents.map((event) => event.type), ["cancelled"]);
  assert.equal(freshSession.events.length, 0);
});

test("web AI browser adapter timeout after submission is indeterminate and never retryable", async () => {
  let clock = 0;
  const adapter = createWebAiBrowserAdapter({
    browserSession: makeSession({ snapshots: [{ text: "", reasoning: "", done: false }] }),
    site: TEST_SITE,
    capabilities: CAPABILITIES,
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    pollIntervalMs: 400,
    responseTimeoutMs: 1000,
  });
  await assert.rejects(
    () => collect(adapter.chat({ engineId: "web-ai-browser", model: "fixture/web", messages: [{ role: "user", content: "hi" }] })),
    (error) => error.code === ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT && error.retryable === false && error.indeterminate === true,
  );
});

test("web AI browser adapter rejects wrong-engine requests before touching the browser", async () => {
  const session = makeSession();
  const adapter = createWebAiBrowserAdapter({ browserSession: session, site: TEST_SITE, capabilities: CAPABILITIES });
  await assert.rejects(
    () => collect(adapter.chat({ engineId: "web-ai-universal", model: "fixture/web", messages: [{ role: "user", content: "hi" }] })),
    (error) => error.code === ERROR_CODES.INVALID_CONTRACT,
  );
  assert.equal(session.events.length, 0);
  assert.throws(() => createWebAiBrowserAdapter({ browserSession: {}, site: TEST_SITE }), ContractError);
  assert.throws(() => createWebAiBrowserAdapter({ browserSession: session, site: "nope" }), ContractError);
});
