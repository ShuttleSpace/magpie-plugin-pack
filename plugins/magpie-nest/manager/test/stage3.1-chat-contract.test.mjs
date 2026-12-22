import test from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_MESSAGE_ROLES, CHAT_STREAM_EVENT_TYPES, CHAT_STATUSES,
  normalizeChatRequest, normalizeChatStreamEvent, createChatStreamState,
  applyChatStreamEvent, parseChatSsePayload,
} from "../src/index.js";

const ACCOUNT_REF = "acct_0123456789abcdef0123456789abcdef";

test("Stage 3.1 chat request accepts auto mode and normalizes messages", () => {
  const request = normalizeChatRequest({
    model: "claude-sonnet-4",
    messages: [{ role: "user", content: "你好" }, { role: "assistant", content: "hi" }],
  });
  assert.equal(request.mode, "auto");
  assert.equal(request.accountRef, null);
  assert.equal(request.stream, true);
  assert.equal(request.maxOutputTokens, null);
  assert.equal(request.messages.length, 2);
  assert.ok(Object.isFrozen(request));
  assert.deepEqual(CHAT_MESSAGE_ROLES, ["system", "user", "assistant", "tool"]);
});

test("Stage 3.1 chat request requires a pinned account reference in pinned mode", () => {
  const pinned = normalizeChatRequest({
    model: "claude-sonnet-4",
    messages: [{ role: "user", content: "hi" }],
    mode: "pinned",
    accountRef: ACCOUNT_REF,
  });
  assert.equal(pinned.mode, "pinned");
  assert.equal(pinned.accountRef, ACCOUNT_REF);

  assert.throws(
    () => normalizeChatRequest({ model: "m", messages: [{ role: "user", content: "x" }], mode: "pinned" }),
    /pinned mode requires an accountRef/,
  );
  assert.throws(
    () => normalizeChatRequest({ model: "m", messages: [{ role: "user", content: "x" }], mode: "pinned", accountRef: "not-a-ref" }),
    (error) => error.code === "ACCOUNT_UNKNOWN",
  );
  assert.throws(
    () => normalizeChatRequest({ model: "m", messages: [{ role: "user", content: "x" }], mode: "auto", accountRef: ACCOUNT_REF }),
    /auto mode must not carry an accountRef/,
  );
});

test("Stage 3.1 chat request rejects credentials, tools and malformed input", () => {
  const base = { model: "m", messages: [{ role: "user", content: "x" }] };
  assert.throws(() => normalizeChatRequest({ ...base, apiKey: "sk-live" }), /secret-bearing/);
  assert.throws(() => normalizeChatRequest({ ...base, headers: { authorization: "Bearer x" } }), /headers are owned by the gateway/);
  assert.throws(
    () => normalizeChatRequest({ ...base, messages: [{ role: "user", content: "x", token: "t" }] }),
    /secret-bearing/,
  );
  assert.throws(() => normalizeChatRequest({ ...base, tools: [{ name: "shell" }] }), (e) => e.code === "TOOLS_DISABLED");
  assert.throws(() => normalizeChatRequest({ ...base, model: "   " }), (e) => e.code === "MODEL_COMPATIBILITY_UNKNOWN");
  assert.throws(() => normalizeChatRequest({ ...base, messages: [] }), /at least one message/);
  assert.throws(() => normalizeChatRequest({ ...base, messages: [{ role: "wizard", content: "x" }] }), /role must be one of/);
  assert.throws(() => normalizeChatRequest({ ...base, messages: [{ role: "user", content: "" }] }), /must not be empty/);
  assert.throws(
    () => normalizeChatRequest({ ...base, messages: [{ role: "user", content: [{ type: "image" }] }] }),
    /multimodal parts are not enabled/,
  );
  assert.throws(() => normalizeChatRequest({ ...base, maxOutputTokens: 0 }), /positive integer/);
});

test("Stage 3.1 tool messages must name their tool call", () => {
  const withTool = normalizeChatRequest({
    model: "m",
    messages: [{ role: "tool", content: "result", toolCallId: "call_1" }],
  });
  assert.equal(withTool.messages[0].toolCallId, "call_1");
  assert.throws(
    () => normalizeChatRequest({ model: "m", messages: [{ role: "tool", content: "result" }] }),
    /toolCallId is required/,
  );
});

test("Stage 3.1 stream event validation refuses unknown types and empty payloads", () => {
  assert.deepEqual(
    CHAT_STREAM_EVENT_TYPES,
    ["text.delta", "reasoning.delta", "tool_call.delta", "usage", "done", "error", "cancelled"],
  );
  assert.deepEqual(CHAT_STATUSES, ["idle", "streaming", "done", "error", "cancelled"]);
  const text = normalizeChatStreamEvent({ type: "text.delta", text: "hi", provider: "anthropic" });
  assert.equal(text.text, "hi");
  assert.throws(() => normalizeChatStreamEvent({ type: "text.delta", text: "" }), /non-empty text/);
  assert.throws(() => normalizeChatStreamEvent({ type: "bogus" }), (e) => e.code === "CHAT_STREAM_INVALID");
  assert.throws(
    () => normalizeChatStreamEvent({ type: "tool_call.delta", index: 0 }),
    /carries no id, name or arguments/,
  );
  const usage = normalizeChatStreamEvent({ type: "usage", usage: { prompt_tokens: 3, completion_tokens: 5 } });
  assert.deepEqual({ ...usage.usage }, { promptTokens: 3, completionTokens: 5, totalTokens: null });
  const error = normalizeChatStreamEvent({ type: "error", message: "boom" });
  assert.equal(error.code, "CHAT_REQUEST_FAILED");
});

test("Stage 3.1 stream folding accumulates text, reasoning and usage", () => {
  let state = createChatStreamState({ mode: "pinned", accountRef: ACCOUNT_REF });
  assert.equal(state.status, "idle");
  assert.equal(state.mode, "pinned");

  state = applyChatStreamEvent(state, { type: "reasoning.delta", text: "think", provider: "anthropic" });
  state = applyChatStreamEvent(state, { type: "text.delta", text: "Hel", provider: "anthropic" });
  state = applyChatStreamEvent(state, { type: "text.delta", text: "lo", provider: "anthropic" });
  state = applyChatStreamEvent(state, { type: "usage", usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 }, provider: "anthropic" });
  assert.equal(state.status, "streaming");
  assert.equal(state.text, "Hello");
  assert.equal(state.reasoning, "think");
  assert.equal(state.provider, "anthropic");
  assert.equal(state.usage.totalTokens, 3);

  state = applyChatStreamEvent(state, { type: "done", finishReason: "stop" });
  assert.equal(state.status, "done");
  assert.equal(state.finishReason, "stop");
  assert.throws(() => applyChatStreamEvent(state, { type: "text.delta", text: "x" }), /already done/);
});

test("Stage 3.1 stream folding refuses a provider switch after the first token", () => {
  let state = createChatStreamState();
  state = applyChatStreamEvent(state, { type: "text.delta", text: "partial", provider: "anthropic" });
  assert.throws(
    () => applyChatStreamEvent(state, { type: "text.delta", text: "more", provider: "openai" }),
    (error) => error.code === "CHAT_PROVIDER_SWITCH",
  );
  // A provider switch before any output is still allowed: nothing was rendered yet.
  let fresh = createChatStreamState();
  fresh = applyChatStreamEvent(fresh, { type: "usage", usage: { promptTokens: 0 }, provider: "anthropic" });
  fresh = applyChatStreamEvent(fresh, { type: "text.delta", text: "ok", provider: "openai" });
  assert.equal(fresh.provider, "openai");
  assert.equal(fresh.text, "ok");
});

test("Stage 3.1 stream folding merges tool call deltas by index", () => {
  let state = createChatStreamState();
  state = applyChatStreamEvent(state, { type: "tool_call.delta", index: 0, id: "call_1", name: "search", argumentsDelta: '{"q":' });
  state = applyChatStreamEvent(state, { type: "tool_call.delta", index: 0, argumentsDelta: '"cats"}' });
  state = applyChatStreamEvent(state, { type: "tool_call.delta", index: 1, id: "call_2", name: "fetch", argumentsDelta: "{}" });
  assert.equal(state.toolCalls.length, 2);
  assert.equal(state.toolCalls[0].id, "call_1");
  assert.equal(state.toolCalls[0].name, "search");
  assert.equal(state.toolCalls[0].arguments, '{"q":"cats"}');
  assert.equal(state.toolCalls[1].name, "fetch");
});

test("Stage 3.1 SSE payload parsing maps OpenAI-compatible chunks to typed events", () => {
  assert.deepEqual([...parseChatSsePayload("")], []);
  assert.deepEqual([...parseChatSsePayload("[DONE]")], [{ type: "done", finishReason: null, protocol: true }]);
  assert.throws(() => parseChatSsePayload("not json"), (e) => e.code === "SSE_PROTOCOL_ERROR");

  const events = parseChatSsePayload(JSON.stringify({
    provider: "anthropic",
    choices: [{
      delta: {
        content: "hi",
        reasoning_content: "why",
        tool_calls: [{ index: 0, id: "call_9", function: { name: "lookup", arguments: '{"a"' } }],
      },
      finish_reason: "tool_calls",
    }],
    usage: { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 },
  }));
  const types = events.map((event) => event.type);
  assert.deepEqual(types, ["text.delta", "reasoning.delta", "tool_call.delta", "done", "usage"]);
  assert.equal(events[0].provider, "anthropic");
  assert.equal(events[2].name, "lookup");
  assert.equal(events[3].finishReason, "tool_calls");
  assert.equal(events[4].usage.totalTokens, 9);

  const upstreamError = parseChatSsePayload(JSON.stringify({ error: { message: "rate limited" } }));
  assert.equal(upstreamError.length, 1);
  assert.equal(upstreamError[0].type, "error");
  assert.equal(upstreamError[0].message, "rate limited");
});

test("Stage 3.1 SSE payloads fold into a stream state without inventing content", () => {
  let state = createChatStreamState();
  for (const payload of [
    JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }),
    JSON.stringify({ choices: [{ delta: { content: "He" } }], provider: "anthropic" }),
    JSON.stringify({ choices: [{ delta: { content: "llo" }, finish_reason: "stop" }], provider: "anthropic" }),
  ]) {
    for (const event of parseChatSsePayload(payload)) state = applyChatStreamEvent(state, event);
  }
  assert.equal(state.text, "Hello");
  assert.equal(state.status, "done");
  assert.equal(state.finishReason, "stop");
});
