import test from "node:test";
import assert from "node:assert/strict";
import {
  ChatGateway,
  ChatSessionStore,
  buildSessionChatRequest,
  runChatTurn,
  createChatStreamState,
  applyChatStreamEvent,
  normalizeChatStreamEvent,
  normalizeChatRequest,
  createWebAiBrowserAdapter,
  createWebAiUniversalAdapter,
  createDomSiteProfile,
  createFallbackHealthManager,
  createFailoverManager,
} from "../src/index.js";

const ACCOUNT_REF = "acct_0123456789abcdef0123456789abcdef";
const SECRET_RE = /\bapiKey\b|\btoken\b/i;

function sseResponse(frames) {
  const body = frames.map((frame) => (typeof frame === "string" ? frame : `data: ${JSON.stringify(frame)}\n\n`)).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function makeGateway(frames) {
  const gateway = new ChatGateway({
    resolver: {
      async resolve({ accountRef }) {
        return accountRef === ACCOUNT_REF
          ? { ok: true, accountRef, canonicalPin: "vendor:acct" }
          : { ok: false, code: "ACCOUNT_DISABLED", message: "disabled" };
      },
    },
    fetchImpl: async () => sseResponse(frames),
  });
  return gateway;
}

async function collect(iterable) {
  const out = [];
  for await (const item of iterable) out.push(item);
  return out;
}

function webAiSession(replies, { abortAfterFirstText = false } = {}) {
  let evaluateCalls = 0;
  let readIndex = 0;
  return {
    abortAfterFirstText,
    async navigate() {},
    async evaluate({ expression }) {
      if (SECRET_RE.test(expression)) throw new Error("unexpected secret in page script");
      evaluateCalls += 1;
      if (evaluateCalls === 1) return { value: true };
      if (evaluateCalls === 2) return { value: true };
      const reply = replies[Math.min(readIndex, replies.length - 1)];
      readIndex += 1;
      return { value: reply };
    },
  };
}

function universalSite() {
  return createDomSiteProfile({
    id: "fixture-site",
    url: "https://fixture.invalid/",
    models: ["fixture-model"],
    selectors: {
      promptSelector: "#prompt",
      sendSelector: "#send",
      responseSelector: "#response",
      stopSelector: "#stop",
    },
    scripts: {
      loginCheck: () => "login",
      submit: () => "submit",
      read: () => "read",
      stop: () => "stop",
    },
  });
}

const CAPABILITIES = {
  chat: { status: "supported", evidence: "stage 6.6 fixture", evidenceKind: "manual" },
  streaming: { status: "supported", evidence: "stage 6.6 fixture", evidenceKind: "manual" },
};

function makeAdapters(session, site) {
  return {
    browser: createWebAiBrowserAdapter({
      browserSession: session,
      capabilities: CAPABILITIES,
      pollIntervalMs: 0,
      sleep: async () => {},
      now: () => 0,
    }),
    universal: createWebAiUniversalAdapter({
      browserSession: session,
      site,
      capabilities: CAPABILITIES,
      pollIntervalMs: 0,
      sleep: async () => {},
      now: () => 0,
    }),
  };
}

function foldStream(rawEvents) {
  let state = createChatStreamState();
  const types = [];
  for (const event of rawEvents) {
    const normalized = normalizeChatStreamEvent(event);
    types.push(normalized.type);
    state = applyChatStreamEvent(state, normalized);
  }
  return { types, state };
}

async function primaryEvents() {
  const store = new ChatSessionStore({ now: () => 1_700_000_000_000, createId: () => "conv_0123456789abcdef0123456789abcdef" });
  const session = store.create({ mode: "auto" });
  const gateway = makeGateway([
    { choices: [{ delta: { reasoning_content: "think " } }] },
    { choices: [{ delta: { content: "Hel" } }] },
    { choices: [{ delta: { content: "lo" } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    "[DONE]",
  ]);
  const items = await collect(runChatTurn({
    gateway,
    session,
    request: buildSessionChatRequest(session, { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }] }),
    url: "http://x/v1/chat/completions",
    store,
  }));
  return { items, store, session };
}

test("all three execution paths emit the same normalized stream contract", async () => {
  const replies = [
    { text: "", reasoning: "think ", done: false },
    { text: "Hel", reasoning: "think ", done: false },
    { text: "Hello", reasoning: "think ", done: true },
  ];

  const primary = await primaryEvents();
  const primaryFolded = foldStream(primary.items.map((item) => item.event));

  const browserSession = webAiSession(replies);
  const universalSession = webAiSession(replies);
  const browserAdapter = makeAdapters(browserSession, universalSite()).browser;
  const universalAdapter = makeAdapters(universalSession, universalSite()).universal;

  const browserFolded = foldStream(await collect(browserAdapter.chat({
    model: "chatgpt-web",
    messages: [{ role: "user", content: "hi" }],
  })));
  const universalFolded = foldStream(await collect(universalAdapter.chat({
    model: "fixture-model",
    messages: [{ role: "user", content: "hi" }],
  })));

  for (const [name, folded] of [["primary", primaryFolded], ["browser", browserFolded], ["universal", universalFolded]]) {
    assert.deepEqual(folded.types, ["reasoning.delta", "text.delta", "text.delta", "done"], name);
    assert.equal(folded.state.text, "Hello", name);
    assert.equal(folded.state.reasoning, "think ", name);
    assert.equal(folded.state.finishReason, "stop", name);
    assert.equal(folded.state.status, "done", name);
  }
  // Final states agree without carrying path-specific internals.
  assert.equal(primaryFolded.state.text, browserFolded.state.text);
  assert.equal(browserFolded.state.text, universalFolded.state.text);
  assert.equal(browserFolded.state.usage, universalFolded.state.usage);
});

test("all three paths refuse tools and secret-bearing fields at the boundary", async () => {
  const requests = [
    { model: "claude-sonnet-4", messages: [{ role: "user", content: "hi" }], tools: [{ type: "function", function: { name: "x" } }] },
    { model: "m", messages: [{ role: "user", content: "hi", apiKey: "leak" }] },
  ];
  const { browser, universal } = makeAdapters(webAiSession([{ text: "x", done: true }]), universalSite());
  for (const base of requests) {
    const expectedCode = base.tools ? "TOOLS_DISABLED" : "INVALID_CONTRACT";
    await assert.rejects(
      async () => normalizeChatRequest({ ...base, stream: true }),
      (error) => error.code === expectedCode,
      `primary ${JSON.stringify(base)}`,
    );
    await assert.rejects(
      async () => collect(browser.chat(base)),
      (error) => error.code === expectedCode,
      `browser ${JSON.stringify(base)}`,
    );
    await assert.rejects(
      async () => collect(universal.chat(base)),
      (error) => error.code === expectedCode,
      `universal ${JSON.stringify(base)}`,
    );
  }
});

test("cancellation ends every path as a cancelled stream without storing an assistant turn", async () => {
  // primary: abort mid-stream
  const store = new ChatSessionStore({ now: () => 1_700_000_000_000, createId: () => "conv_0123456789abcdef0123456789abcdef" });
  const session = store.create({ mode: "auto" });
  const controller = new AbortController();
  const body = new ReadableStream({
    start(streamController) {
      streamController.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "x" } }] })}\n\n`));
      controller.abort();
      streamController.close();
    },
  });
  const gateway = new ChatGateway({
    resolver: { async resolve() { return { ok: true, accountRef: ACCOUNT_REF, canonicalPin: "vendor:acct" }; } },
    fetchImpl: async () => new Response(body, { headers: { "content-type": "text/event-stream" } }),
  });
  const items = await collect(runChatTurn({
    gateway,
    session,
    request: buildSessionChatRequest(session, { model: "m", messages: [{ role: "user", content: "hi" }] }),
    url: "http://x/v1/chat/completions",
    signal: controller.signal,
    store,
  }));
  assert.equal(items.at(-1).event.type, "cancelled");
  assert.equal(items.at(-1).state.status, "cancelled");
  assert.equal(store.get(session.conversationId).messages.length, 0);

  // browser + universal: abort after first token, engine stops and yields a cancelled event
  for (const adapter of [
    makeAdapters(webAiSession([{ text: "partial", done: false }]), universalSite()).browser,
    makeAdapters(webAiSession([{ text: "partial", done: false }]), universalSite()).universal,
  ]) {
    const abort = new AbortController();
    const raw = await collect((async function* () {
      for await (const event of adapter.chat(
        { model: "m", messages: [{ role: "user", content: "hi" }] },
        { signal: abort.signal },
      )) {
        if (event.type === "text.delta") abort.abort();
        yield event;
      }
    })());
    assert.equal(raw.at(-1).type, "cancelled");
    const folded = foldStream(raw);
    assert.equal(folded.state.status, "cancelled");
  }
});

test("pre-acceptance browser failures switch once; indeterminate read failures never switch", async () => {
  const health = createFallbackHealthManager({
    engines: {
      "web-ai-browser": async () => [],
      "web-ai-universal": async () => [],
    },
  });
  await health.check("web-ai-browser");
  await health.check("web-ai-universal");

  // Browser navigate failure is proven pre-acceptance -> universal runs once.
  let browserCalls = 0;
  let universalCalls = 0;
  const failingNavigate = {
    async navigate() { browserCalls += 1; throw new Error("browser unavailable"); },
    async evaluate() { return { value: true }; },
  };
  const universalSession = webAiSession([{ text: "ok", done: true }]);
  const universalOriginal = universalSession.evaluate.bind(universalSession);
  universalSession.evaluate = async (args) => { universalCalls += 1; return universalOriginal(args); };
  const adapters = {
    "web-ai-browser": createWebAiBrowserAdapter({ browserSession: failingNavigate, capabilities: CAPABILITIES, pollIntervalMs: 0, sleep: async () => {} }),
    "web-ai-universal": createWebAiUniversalAdapter({ browserSession: universalSession, site: universalSite(), capabilities: CAPABILITIES, pollIntervalMs: 0, sleep: async () => {} }),
  };
  const failover = createFailoverManager({ adapters, healthManager: health });
  const events = await collect(failover.chat({ model: "auto", messages: [{ role: "user", content: "hi" }] }));
  assert.equal(browserCalls, 1);
  assert.equal(universalCalls > 0, true);
  assert.equal(events.some((event) => event.type === "text.delta"), true);

  // Browser read failure after acceptance is indeterminate -> no second engine.
  let secondCalls = 0;
  const readFails = {
    async navigate() {},
    async evaluate({ expression }) {
      if (expression.includes("querySelectorAll")) throw new Error("page crashed");
      return { value: true };
    },
  };
  const secondSession = {
    async navigate() {},
    async evaluate() { secondCalls += 1; return { value: existingReply() }; },
  };
  let readCount = 0;
  function existingReply() {
    readCount += 1;
    return readCount === 1 ? { text: "Hel", done: false } : { text: "Hello", done: true };
  }
  const failover2 = createFailoverManager({
    adapters: {
      "web-ai-browser": createWebAiBrowserAdapter({ browserSession: readFails, capabilities: CAPABILITIES, pollIntervalMs: 0, sleep: async () => {} }),
      "web-ai-universal": createWebAiUniversalAdapter({ browserSession: secondSession, site: universalSite(), capabilities: CAPABILITIES, pollIntervalMs: 0, sleep: async () => {} }),
    },
    healthManager: health,
    failureThreshold: 1,
  });
  await assert.rejects(
    async () => collect(failover2.chat({ model: "auto", messages: [{ role: "user", content: "hi" }] })),
    (error) => error.code === "FALLBACK_ADAPTER_UNAVAILABLE",
  );
  assert.equal(secondCalls, 0, "an indeterminate failure must not switch engines");
});

test("failover abort before start reports cancellation and does not open circuits", async () => {
  const health = createFallbackHealthManager({ engines: { "web-ai-browser": async () => [] } });
  await health.check("web-ai-browser");
  const adapter = createWebAiBrowserAdapter({
    browserSession: webAiSession([{ text: "ok", done: true }]),
    capabilities: CAPABILITIES,
    pollIntervalMs: 0,
    sleep: async () => {},
  });
  const failover = createFailoverManager({ adapters: { "web-ai-browser": adapter }, healthManager: health });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    async () => collect(failover.chat({ messages: [{ role: "user", content: "hi" }] }, { signal: controller.signal })),
    (error) => error.code === "REQUEST_CANCELLED",
  );
  const snapshot = failover.snapshot();
  assert.equal(snapshot[0].circuit.state, "closed");
  assert.equal(snapshot[0].circuit.failures, 0);
});
