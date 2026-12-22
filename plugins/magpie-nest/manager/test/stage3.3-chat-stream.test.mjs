import test from "node:test";
import assert from "node:assert/strict";
import {
  ChatGateway, ChatSessionStore, buildSessionChatRequest, runChatTurn, toAssistantMessage,
} from "../src/index.js";

const ACCOUNT_REF = "acct_0123456789abcdef0123456789abcdef";

function makeStore() {
  let n = 0;
  return new ChatSessionStore({
    now: () => 1_700_000_000_000 + (++n),
    createId: () => `conv_${String(n).padStart(16, "0")}`,
  });
}

function sseResponse(frames, { status = 200 } = {}) {
  const body = frames.map((frame) => {
    if (typeof frame === "string") return frame;
    return `data: ${JSON.stringify(frame)}\n\n`;
  }).join("");
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}

function emptySseResponse() {
  const body = new ReadableStream({ start(controller) { controller.close(); } });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

function gatewayReturning(responses) {
  const calls = [];
  let index = 0;
  const gateway = new ChatGateway({
    resolver: {
      async resolve({ accountRef }) {
        if (accountRef !== ACCOUNT_REF) return { ok: false, code: "ACCOUNT_DISABLED", message: "disabled" };
        return { ok: true, accountRef, canonicalPin: "vendor:acct" };
      },
    },
    fetchImpl: async (url, init) => {
      calls.push(init);
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { gateway, calls };
}

async function collect(stream) {
  const out = [];
  for await (const item of stream) out.push(item);
  return out;
}

function turn(store, session, model = "claude-sonnet-4") {
  return buildSessionChatRequest(session, { model, messages: [{ role: "user", content: "hi" }] });
}

test("Stage 3.3 streams text and reasoning deltas and folds them into one answer", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const { gateway } = gatewayReturning([sseResponse([
    { choices: [{ delta: { reasoning_content: "think " } }] },
    { choices: [{ delta: { content: "Hel" } }] },
    { choices: [{ delta: { content: "lo" } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    { usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } },
    "[DONE]",
  ])]);
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  const types = items.map((item) => item.event.type);
  assert.deepEqual(types.slice(0, 4), ["reasoning.delta", "text.delta", "text.delta", "usage"]);
  // `usage` trails the finish frame, so the done event is emitted last, after it.
  assert.equal(types.at(-1), "done");
  const final = items.at(-1).state;
  assert.equal(final.status, "done");
  assert.equal(final.text, "Hello");
  assert.equal(final.reasoning, "think ");
  assert.deepEqual(final.usage, { promptTokens: 3, completionTokens: 2, totalTokens: 5 });
  // The assistant turn is stored once, without a pin.
  const stored = store.get(session.conversationId).messages;
  assert.equal(stored.length, 1);
  assert.equal(stored[0].content, "Hello");
  assert.equal(stored[0].reasoning, "think ");
  assert.equal(JSON.stringify(stored).includes("vendor:acct"), false);
});

test("Stage 3.3 merges tool-call deltas by index", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const { gateway } = gatewayReturning([sseResponse([
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "search", arguments: "{\"q\":" } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "\"cats\"}" } }] } }] },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    "[DONE]",
  ])]);
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  const final = items.at(-1).state;
  assert.equal(final.toolCalls.length, 1);
  assert.equal(final.toolCalls[0].name, "search");
  assert.equal(final.toolCalls[0].arguments, "{\"q\":\"cats\"}");
  assert.equal(final.finishReason, "tool_calls");
  const stored = store.get(session.conversationId).messages[0];
  assert.equal(stored.toolCalls[0].arguments, "{\"q\":\"cats\"}");
});

test("Stage 3.3 refuses a provider switch after the first token", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const { gateway } = gatewayReturning([sseResponse([
    { provider: "anthropic", choices: [{ delta: { content: "A" } }] },
    { provider: "openai", choices: [{ delta: { content: "B" } }] },
  ])]);
  await assert.rejects(
    () => collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions" })),
    (e) => e.code === "CHAT_PROVIDER_SWITCH",
  );
});

test("Stage 3.3 does not replay a request accepted by the gateway but without output", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const broken = emptySseResponse();
  const { gateway, calls } = gatewayReturning([broken, sseResponse([
    { choices: [{ delta: { content: "ok" } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    "[DONE]",
  ])]);
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  assert.equal(calls.length, 1, "no replay: the vendor may already have accepted the first POST");
  assert.equal(items.at(-1).event.type, "error");
  assert.equal(items.at(-1).event.code, "CHAT_STREAM_INTERRUPTED");
});

test("Stage 3.3 replays once only for a proven pre-acceptance failure", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  let attempt = 0;
  const gateway = new ChatGateway({
    fetchImpl: async () => {
      attempt += 1;
      if (attempt === 1) {
        const error = new Error("connect ECONNREFUSED");
        error.cause = { code: "ECONNREFUSED" };
        throw error;
      }
      return sseResponse([
        { choices: [{ delta: { content: "ok" } }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
        "[DONE]",
      ]);
    },
  });
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  assert.equal(attempt, 2);
  assert.equal(items.at(-1).state.status, "done");
  assert.equal(items.at(-1).state.text, "ok");
});

test("Stage 3.3 never replays an indeterminate transport failure", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  let attempt = 0;
  const gateway = new ChatGateway({ fetchImpl: async () => { attempt += 1; throw new Error("socket hang up"); } });
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  assert.equal(attempt, 1);
  assert.equal(items.at(-1).event.type, "error");
  assert.match(items.at(-1).event.message, /not replayed|not accepted/);
});

test("Stage 3.3 reports an interruption instead of restarting after partial output", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const partial = sseResponse([{ choices: [{ delta: { content: "半句" } }] }]); // ends without a terminal frame
  const { gateway, calls } = gatewayReturning([partial]);
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  assert.equal(calls.length, 1, "no restart after partial output");
  const final = items.at(-1).state;
  assert.equal(final.status, "error");
  assert.equal(final.text, "半句");
  assert.equal(items.at(-1).event.code, "CHAT_STREAM_INTERRUPTED");
  assert.equal(store.get(session.conversationId).messages.length, 0, "a failed turn is not stored");
});

test("Stage 3.3 cancellation aborts and yields cancelled without storing a turn", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const controller = new AbortController();
  const body = new ReadableStream({
    start(streamController) {
      streamController.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "x" } }] })}\n\n`));
      controller.abort();
      streamController.close();
    },
  });
  const response = new Response(body, { headers: { "content-type": "text/event-stream" } });
  const { gateway } = gatewayReturning([response]);
  const items = await collect(runChatTurn({
    gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", signal: controller.signal, store,
  }));
  assert.equal(items.at(-1).event.type, "cancelled");
  assert.equal(items.at(-1).state.status, "cancelled");
  assert.equal(store.get(session.conversationId).messages.length, 0);
});

test("Stage 3.3 maps an upstream error frame to an error event", async () => {
  const store = makeStore();
  const session = store.create({ mode: "pinned", accountRef: ACCOUNT_REF });
  const { gateway } = gatewayReturning([sseResponse([
    { error: { code: "rate_limited", message: "slow down" } },
  ])]);
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  const final = items.at(-1);
  assert.equal(final.event.type, "error");
  assert.equal(final.state.status, "error");
  assert.deepEqual(final.state.error, { code: "rate_limited", message: "slow down" });
});

test("Stage 3.3 handles a non-streaming answer through the same rules", async () => {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const { gateway } = gatewayReturning([new Response(JSON.stringify({
    provider: "anthropic",
    choices: [{ message: { content: "整段", reasoning_content: "想" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
  }), { headers: { "content-type": "application/json" } })]);
  const items = await collect(runChatTurn({ gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store }));
  const final = items.at(-1).state;
  assert.equal(final.text, "整段");
  assert.equal(final.reasoning, "想");
  assert.equal(final.status, "done");
  assert.equal(store.get(session.conversationId).messages.length, 1);
});

test("Stage 3.3 refuses a request from another session and bad state input", async () => {
  const store = makeStore();
  const a = store.create();
  const b = store.create();
  const { gateway } = gatewayReturning([sseResponse(["[DONE]"])]);
  await assert.rejects(
    () => collect(runChatTurn({ gateway, session: b, request: turn(store, a), url: "http://x/v1/chat/completions" })),
    (e) => e.code === "INVALID_SESSION_ID",
  );
  assert.throws(() => toAssistantMessage(null), (e) => e.code === "INVALID_CONTRACT");
});

function controlledSse({ frames = [], closeMs = null, errorMs = null, error = new Error("broken") } = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
      }
      if (closeMs !== null) setTimeout(() => controller.close(), closeMs);
      if (errorMs !== null) setTimeout(() => controller.error(error), errorMs);
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

const FINISH = { choices: [{ delta: {}, finish_reason: "stop" }] };
const USAGE = { usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } };

async function drainRun(response, drainGraceMs = 30) {
  const store = makeStore();
  const session = store.create({ mode: "auto" });
  const { gateway } = gatewayReturning([response]);
  const items = await collect(runChatTurn({
    gateway, session, request: turn(store, session), url: "http://x/v1/chat/completions", store, drainGraceMs,
  }));
  return { items, store, session };
}

test("Stage 3.3 boundary 1: finish then usage is captured before EOF", async () => {
  const { items } = await drainRun(controlledSse({ frames: [FINISH, USAGE], closeMs: 0 }));
  const final = items.at(-1);
  assert.equal(final.event.type, "done");
  assert.equal(final.state.status, "done");
  assert.deepEqual(final.state.usage, { promptTokens: 1, completionTokens: 2, totalTokens: 3 });
  assert.equal(final.state.usageUnavailable, false);
});

test("Stage 3.3 boundary 2: finish with no usage ends with usageUnavailable at EOF", async () => {
  const { items } = await drainRun(controlledSse({ frames: [FINISH], closeMs: 0 }));
  const final = items.at(-1);
  assert.equal(final.event.type, "done");
  assert.equal(final.state.usage, null);
  assert.equal(final.state.usageUnavailable, true);
});

test("Stage 3.3 boundary 3: finish immediately followed by EOF still sends done", async () => {
  const response = sseResponse([FINISH]);
  const { items } = await drainRun(response);
  assert.equal(items.at(-1).event.type, "done");
  assert.equal(items.at(-1).state.finishReason, "stop");
});

test("Stage 3.3 boundary 4: delayed usage inside the grace period is captured", async () => {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(FINISH)}\n\n`));
      setTimeout(() => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(USAGE)}\n\n`));
        controller.close();
      }, 5);
    },
  });
  const response = new Response(body, { headers: { "content-type": "text/event-stream" } });
  const { items } = await drainRun(response, 100);
  assert.equal(items.at(-1).event.type, "done");
  assert.equal(items.at(-1).state.usage.totalTokens, 3);
});

test("Stage 3.3 boundary 5: a connection held open after finish is bounded by drain grace", async () => {
  const { items } = await drainRun(controlledSse({ frames: [FINISH] }), 20);
  assert.equal(items.at(-1).event.type, "done");
  assert.equal(items.at(-1).state.finishReason, "stop");
  assert.equal(items.at(-1).state.usageUnavailable, true);
});

test("Stage 3.3 boundary 6: interruption after finish is a completed turn with unavailable usage", async () => {
  const { items, store, session } = await drainRun(controlledSse({ frames: [FINISH], errorMs: 5 }), 100);
  const final = items.at(-1);
  assert.equal(final.event.type, "done");
  assert.equal(final.state.status, "done");
  assert.equal(final.state.usageUnavailable, true);
  assert.equal(store.get(session.conversationId).messages.length, 1);
});
