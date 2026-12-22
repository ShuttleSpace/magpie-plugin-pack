import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createNestBridge } from "../src/ui/nest-bridge.js";
import { createChatService } from "../src/magpie-page/chat-service.js";
import {
  createDesktopChatStreamTransport,
  createDesktopBridgeStreamTransport,
  createWebChatStreamTransport,
} from "../src/magpie-page/chat-stream-adapters.js";
import { applyChatStreamEvent, createChatStreamState } from "../src/magpie/chat-contract.js";
import { parseMarkdown, parseInline } from "../src/ui/chat-view-model.js";
import { createControlCenterServer } from "../src/server/http.js";
import { ChatGateway } from "../src/magpie/chat-gateway.js";
import { ERROR_CODES } from "../src/browser-runtime/contracts/runtime-errors.js";
import {
  HOST_SECRET,
  WEB_TOKEN,
  WEB_CAPABILITY,
  startMockGateway,
  startManagerStack,
  createDesktopBridge,
  createLowLevelDesktopBridge,
  startWebProxy,
} from "./fixtures/stage3.4.4-harness.mjs";
import { MagpieNestManagerPlugin } from "../src/server/plugin.js";

/**
 * Stage 3.4.4 Mock E2E: Chat UI surface (bridge + view model) → Desktop/Web
 * transport → POST /api/chat → manager service → ChatGateway → runChatTurn →
 * deterministic mock provider → SSE → stream state. No real Magpie Host,
 * provider account, or user process is touched.
 */

async function waitFor(predicate, ms = 2000, label = "condition") {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms: ${label}`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function startStack({ web = false } = {}) {
  const gateway = await startMockGateway();
  const manager = await startManagerStack({ gatewayPort: gateway.port });
  const proxy = web ? await startWebProxy({ managerPort: manager.port }) : null;
  return {
    gateway,
    manager,
    proxy,
    async teardown() {
      if (proxy) await proxy.stop();
      await manager.stop();
      await gateway.stop();
    },
  };
}

function highLevelDesktopBridge(managerPort) {
  const hostBridge = createDesktopBridge({ managerPort });
  const transport = createDesktopChatStreamTransport({ bridge: hostBridge });
  return { transport, bridge: createNestBridge({ transport }) };
}

function lowLevelDesktopBridge(managerPort) {
  const low = createLowLevelDesktopBridge({ managerPort });
  const transport = createDesktopBridgeStreamTransport({
    call: (method, params) => low.call(method, params),
    onEvent: low.onEvent,
    offEvent: low.offEvent,
  });
  return { low, transport, bridge: createNestBridge({ transport }) };
}

function webBridge(proxy, overrides = {}) {
  const transport = createWebChatStreamTransport({
    origin: proxy.origin,
    token: WEB_TOKEN,
    capability: WEB_CAPABILITY,
    ...overrides,
  });
  return { transport, bridge: createNestBridge({ transport }) };
}

async function runTurn(bridge, conversationId, content, options = {}) {
  const { model = "nest/mock-chat", signal, onEvent } = options;
  let { messages } = options;
  if (!messages) {
    const current = (await bridge.chat.getSession(conversationId)).data;
    messages = [...(current?.messages ?? []), { role: "user", content }];
  }
  const events = [];
  let state = createChatStreamState({ mode: "auto", accountRef: null });
  let cancelledError = null;
  let thrown = null;
  try {
    const iterator = bridge.chat.sendMessage(
      { conversationId, model, messages },
      signal ? { signal } : {},
    );
    for await (const event of iterator) {
      events.push(event);
      state = applyChatStreamEvent(state, event);
      if (onEvent) await onEvent(event, state);
    }
  } catch (error) {
    if (error?.code === "REQUEST_CANCELLED") cancelledError = error;
    else thrown = error;
  }
  const cancelled =
    Boolean(cancelledError) || state.status === "cancelled" || events.some((event) => event.type === "cancelled");
  return { events, state, types: events.map((event) => event.type), cancelled, cancelledError, thrown };
}

function rawHttp(port, { method = "POST", path = "/api/chat", headers = {}, body = null } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const cleanHeaders = Object.fromEntries(Object.entries({ connection: "close", ...headers }).filter(([, value]) => value !== undefined));
    const req = http.request(
      { host: "127.0.0.1", port, method, path, headers: cleanHeaders, agent: false },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          done({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    req.setTimeout(1500, () => {
      req.destroy();
      done({ status: 0, error: "timeout" });
    });
    req.on("error", (error) => done({ status: 0, error }));
    if (body) req.write(body);
    req.end();
  });
}

test("Stage 3.4.4 Mock E2E: normal chat completes through Desktop high-level, Desktop low-level base64 and Web tokenized transports", async () => {
  const stack = await startStack({ web: true });
  const { gateway, manager, proxy } = stack;
  const desktopHigh = highLevelDesktopBridge(manager.port);
  const desktopLow = lowLevelDesktopBridge(manager.port);
  const web = webBridge(proxy);
  try {
    const routes = [
      ["desktop-high", desktopHigh.bridge],
      ["desktop-low", desktopLow.bridge],
      ["web", web.bridge],
    ];
    for (const [name, bridge] of routes) {
      const created = await bridge.chat.createSession({ mode: "auto" });
      assert.equal(created.data.mode, "auto", `${name}: auto session`);
      const before = gateway.countFor("nest/mock-chat");
      const { events, state, types, thrown } = await withTimeout(
        runTurn(bridge, created.data.conversationId, `你好-${name}`),
        4000,
        `${name} normal chat`,
      );
      assert.equal(thrown, null, `${name}: no client error`);
      assert.equal(state.status, "done", `${name}: done`);
      assert.equal(state.text, "你好，世界🙂！");
      assert.equal(state.reasoning, "先推理两步。");
      assert.deepEqual(
        state.toolCalls.map((call) => [call.name, call.arguments]),
        [
          ["lookup_weather", '{"city":"北京"}'],
          ["search_docs", '{"q":"nest"}'],
        ],
      );
      assert.deepEqual(state.usage, { promptTokens: 11, completionTokens: 7, totalTokens: 18 });
      assert.equal(state.finishReason, "stop");
      assert.equal(state.usageUnavailable, false);
      assert.equal(types.filter((type) => type === "reasoning.delta").length, 2);
      assert.equal(types.filter((type) => type === "text.delta").length, 3);
      assert.equal(types.filter((type) => type === "tool_call.delta").length, 3);
      assert.equal(types.filter((type) => type === "usage").length, 1);
      assert.equal(types.at(-1), "done");
      assert.equal(gateway.countFor("nest/mock-chat"), before + 1, `${name}: one upstream request, tool calls not executed`);

      const stored = (await bridge.chat.getSession(created.data.conversationId)).data;
      assert.equal(stored.messages.length, 2);
      assert.equal(stored.messages[0].role, "user");
      assert.equal(stored.messages[0].content, `你好-${name}`);
      assert.equal(stored.messages[1].role, "assistant");
      assert.equal(stored.messages[1].content, "你好，世界🙂！");
      assert.equal(stored.messages[1].reasoning, "先推理两步。");
      assert.equal(stored.messages[1].toolCalls.length, 2);
      assert.equal(stored.title, `你好-${name}`);
    }

    // Low-level Desktop Host bridge timing: one open, strict seq, base64 chunking, clean lifecycle.
    const opens = desktopLow.low.calls.filter((entry) => entry.method === "service.stream.open" && entry.params.path === "/api/chat" && entry.params.method === "POST");
    assert.equal(opens.length, 1);
    assert.ok(opens[0].params.sid);
    const streamed = desktopLow.low.calls.filter((entry) => entry.method === "service.stream");
    assert.equal(streamed.length, 0, "chunks arrive as Host events, not calls");
    await waitFor(() => desktopLow.low.activeCount === 0, 1000, "desktop-low stream closed");
    assert.equal(desktopLow.low.listenerCount, 0, "desktop-low listeners released");
    assert.deepEqual(desktopLow.low.aborts, [], "completed stream sends no abort");

    // Web tokenized proxy: capability + single-use nonce used for every mutating chat call.
    assert.equal(proxy.log.nonceRequests, 2, "createSession and chat POST each obtained a single-use nonce; GET session reads need none");
    assert.deepEqual(proxy.log.rejected, [], "no rejected page proxy requests");

    desktopHigh.bridge.dispose();
    desktopLow.bridge.dispose();
    web.bridge.dispose();
  } finally {
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: session switch, per-session selection, rename, history and delete stay isolated", async () => {
  const stack = await startStack();
  const { gateway, manager } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    await bridge.refresh();
    const accounts = (await bridge.accounts.list()).data;
    const on = accounts.find((account) => account.enabled.state === "enabled");
    const off = accounts.find((account) => account.enabled.state !== "enabled");
    assert.ok(on && off, "mock roster exposes enabled and disabled accounts");

    const auto = (await bridge.chat.createSession({ mode: "auto" })).data;
    const pinned = (await bridge.chat.createSession({ mode: "pinned", accountRef: off.accountRef })).data;
    assert.equal(pinned.mode, "pinned");
    assert.equal(pinned.accountRef, off.accountRef);

    const first = await runTurn(bridge, auto.conversationId, "会话 A 第一句");
    assert.equal(first.state.status, "done");
    const second = await runTurn(bridge, auto.conversationId, "会话 A 第二句");
    assert.equal(second.state.status, "done");

    // Rename and switch selection on one session do not touch the other.
    const renamed = await bridge.chat.updateSession(auto.conversationId, { title: "重命名的会话" });
    assert.equal(renamed.data.title, "重命名的会话");
    await bridge.chat.updateSession(auto.conversationId, { mode: "pinned", accountRef: on.accountRef });
    const pinnedAgain = (await bridge.chat.getSession(pinned.conversationId)).data;
    assert.equal(pinnedAgain.mode, "pinned");
    assert.equal(pinnedAgain.accountRef, off.accountRef);
    assert.equal(pinnedAgain.messages.length, 0);

    // Reload: a fresh bridge instance reads the same in-memory sessions from the service.
    bridge.dispose();
    const reloaded = highLevelDesktopBridge(manager.port);
    try {
      const listed = (await reloaded.bridge.chat.listSessions()).data;
      const ids = listed.map((session) => session.conversationId);
      assert.ok(ids.includes(auto.conversationId));
      assert.ok(ids.includes(pinned.conversationId));
      const autoRestored = (await reloaded.bridge.chat.getSession(auto.conversationId)).data;
      assert.equal(autoRestored.title, "重命名的会话");
      assert.equal(autoRestored.mode, "pinned");
      assert.equal(autoRestored.accountRef, on.accountRef);
      assert.equal(autoRestored.messages.length, 4);
      assert.deepEqual(
        autoRestored.messages.map((message) => message.role),
        ["user", "assistant", "user", "assistant"],
      );
      assert.equal(autoRestored.messages[0].content, "会话 A 第一句");
      assert.equal(autoRestored.messages[2].content, "会话 A 第二句");

      const deleted = await reloaded.bridge.chat.deleteSession(pinned.conversationId);
      assert.equal(deleted.data?.deleted ?? true, true);
      const after = (await reloaded.bridge.chat.listSessions()).data.map((session) => session.conversationId);
      assert.deepEqual(after, [auto.conversationId]);
      await assert.rejects(reloaded.bridge.chat.getSession(pinned.conversationId), (error) => error.code === "SESSION_NOT_FOUND");
    } finally {
      reloaded.bridge.dispose();
    }

    // Only the auto session ever reached the provider (2 turns); the pinned-off session never sent a request.
    assert.equal(gateway.countFor("nest/mock-chat"), 2);
  } finally {
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: shared provider concurrent sessions — cancelling A leaves B streaming with its own messages and usage", async () => {
  const stack = await startStack();
  const { gateway, manager } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    const sessionA = (await bridge.chat.createSession({ mode: "auto" })).data;
    const sessionB = (await bridge.chat.createSession({ mode: "auto" })).data;
    let cancelledA = false;
    const turnA = runTurn(bridge, sessionA.conversationId, "A 的消息", {
      model: "nest/mock-slow",
      onEvent: (event) => {
        if (event.type === "text.delta" && !cancelledA) {
          cancelledA = bridge.chat.cancel(sessionA.conversationId);
          assert.equal(cancelledA, true, "cancel accepted for the active session");
        }
      },
    });
    const turnB = runTurn(bridge, sessionB.conversationId, "B 的消息", { model: "nest/mock-slow" });
    const [resultA, resultB] = await withTimeout(Promise.all([turnA, turnB]), 5000, "concurrent turns");

    assert.equal(cancelledA, true);
    assert.equal(resultA.thrown, null, "A ends through cancellation, not an unhandled error");
    assert.equal(resultA.cancelled, true, "A cancelled");
    assert.notEqual(resultA.state.status, "done", "A never completes");
    assert.equal(resultA.state.usage, null, "A has no usage");
    assert.ok(resultA.events.some((event) => event.type === "text.delta"), "A had started streaming before cancel");

    assert.equal(resultB.thrown, null);
    assert.equal(resultB.cancelled, false);
    assert.equal(resultB.state.status, "done", "B completes");
    assert.equal(resultB.state.text, "慢1慢2慢3");
    assert.deepEqual(resultB.state.usage, { promptTokens: 5, completionTokens: 3, totalTokens: 8 });
    assert.ok(!resultB.events.some((event) => event.type === "cancelled" || event.type === "error"));

    assert.notStrictEqual(resultA.state, resultB.state, "stream states are not shared");
    assert.notStrictEqual(resultA.events, resultB.events, "event buffers are not shared");

    await waitFor(
      () => gateway.requestsFor("nest/mock-slow").length === 2 && gateway.requestsFor("nest/mock-slow").every((entry) => entry.closed),
      2000,
      "both mock-slow requests closed",
    );
    const slow = gateway.requestsFor("nest/mock-slow");
    assert.equal(slow.length, 2, "both sessions reached the same provider independently");
    assert.deepEqual(
      slow.map((entry) => entry.messages.at(-1).content).sort(),
      ["A 的消息", "B 的消息"],
      "each upstream request carried only its own session message",
    );
    assert.ok(slow.every((entry) => entry.closed), "both upstream requests closed");

    const storedA = (await bridge.chat.getSession(sessionA.conversationId)).data;
    const storedB = (await bridge.chat.getSession(sessionB.conversationId)).data;
    assert.equal(storedA.messages.length, 1, "A kept the user turn only");
    assert.equal(storedA.messages[0].content, "A 的消息");
    assert.equal(storedB.messages.length, 2);
    assert.equal(storedB.messages[0].content, "B 的消息");
    assert.equal(storedB.messages[1].content, "慢1慢2慢3");
    assert.equal(storedB.messages[1].usage.totalTokens, 8);
    assert.ok(!JSON.stringify(storedA).includes("慢1"), "A's log has no B output");
    assert.ok(!JSON.stringify(storedB).includes("A 的消息"), "B's log has no A output");
    assert.ok(gateway.requestsFor("nest/mock-slow").every((entry) => !entry.pinHeader), "auto sessions send no pin header");
  } finally {
    bridge.dispose();
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: deleting a streaming session cancels its stream first", async () => {
  const stack = await startStack();
  const { gateway, manager } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    const session = (await bridge.chat.createSession({ mode: "auto" })).data;
    let deleted = null;
    const turn = runTurn(bridge, session.conversationId, "马上删除", {
      model: "nest/mock-slow",
      onEvent: async (event) => {
        if (event.type === "text.delta" && !deleted) {
          deleted = await bridge.chat.deleteSession(session.conversationId);
        }
      },
    });
    const result = await withTimeout(turn, 4000, "delete during stream");
    assert.ok(deleted, "delete completed during the stream");
    assert.equal(result.thrown, null, "stream ends through cancellation");
    assert.ok(result.cancelled, "cancelled before completion");
    assert.notEqual(result.state.status, "done");
    await waitFor(
      () => gateway.requestsFor("nest/mock-slow").length === 1 && gateway.requestsFor("nest/mock-slow")[0].closed,
      2000,
      "upstream aborted after delete",
    );
    assert.equal(gateway.requestsFor("nest/mock-slow")[0].closed, true, "upstream closed");
    const listed = (await bridge.chat.listSessions()).data.map((entry) => entry.conversationId);
    assert.ok(!listed.includes(session.conversationId), "session gone after delete");
    await assert.rejects(bridge.chat.getSession(session.conversationId), (error) => error.code === "SESSION_NOT_FOUND");
  } finally {
    bridge.dispose();
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: cancel while waiting for the first SSE event aborts immediately", async () => {
  const stack = await startStack();
  const { gateway, manager } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    const session = (await bridge.chat.createSession({ mode: "auto" })).data;
    const turn = runTurn(bridge, session.conversationId, "等待首事件", { model: "nest/mock-hold" });
    await waitFor(() => gateway.requestsFor("nest/mock-hold").length === 1, 2000, "mock-hold request started");
    assert.equal(gateway.requestsFor("nest/mock-hold")[0].closed, false, "server is waiting for the first event");
    const started = Date.now();
    assert.equal(bridge.chat.cancel(session.conversationId), true, "cancel reaches the active session");
    const result = await withTimeout(turn, 1000, "cancel during first-event wait");
    const elapsed = Date.now() - started;
    assert.equal(result.thrown, null);
    assert.ok(result.cancelled, "turn is cancelled, not completed");
    assert.ok(elapsed < 700, `cancel took ${elapsed}ms; expected immediate abort`);
    await waitFor(() => gateway.requestsFor("nest/mock-hold")[0].closed, 1000, "upstream closed after cancel");
    const stored = (await bridge.chat.getSession(session.conversationId)).data;
    assert.equal(stored.messages.filter((message) => message.role === "assistant").length, 0);
  } finally {
    bridge.dispose();
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: pre-acceptance failure replayed once, mid-stream disconnect interrupted and never replayed", async () => {
  const stack = await startStack();
  const { gateway, manager } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    const prefail = (await bridge.chat.createSession({ mode: "auto" })).data;
    const failed = await withTimeout(runTurn(bridge, prefail.conversationId, "会失败", { model: "nest/mock-prefail" }), 4000, "prefail");
    assert.equal(failed.thrown, null, "failure arrives as an SSE error event");
    assert.equal(failed.state.status, "error");
    assert.equal(failed.state.error.code, "PROVIDER_ERROR");
    assert.equal(failed.types.at(-1), "error");
    assert.equal(gateway.countFor("nest/mock-prefail"), 2, "one bounded safe replay");
    const prefailStored = (await bridge.chat.getSession(prefail.conversationId)).data;
    assert.equal(prefailStored.messages.length, 1, "failed turn never stores an assistant message");
    assert.equal(prefailStored.messages[0].role, "user");

    const interrupted = (await bridge.chat.createSession({ mode: "auto" })).data;
    const broken = await withTimeout(runTurn(bridge, interrupted.conversationId, "会中断", { model: "nest/mock-interrupt" }), 4000, "interrupt");
    assert.equal(broken.thrown, null);
    assert.equal(broken.state.status, "error");
    assert.equal(broken.state.error.code, "CHAT_STREAM_INTERRUPTED");
    assert.equal(broken.state.text, "部分输出");
    assert.ok(broken.events.some((event) => event.type === "text.delta"), "partial output reached the UI");
    assert.equal(gateway.countFor("nest/mock-interrupt"), 1, "interrupted turn is never replayed");
    const interruptedStored = (await bridge.chat.getSession(interrupted.conversationId)).data;
    assert.equal(interruptedStored.messages.length, 1, "interrupted turn stores no assistant message");
    assert.equal(broken.types.includes("retry"), false, "no retry state exists for interrupted turns");
  } finally {
    bridge.dispose();
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: pinned account failures return errors and never fall back to another account", async () => {
  const stack = await startStack();
  const { gateway, manager } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    await bridge.refresh();
    const accounts = (await bridge.accounts.list()).data;
    const on = accounts.find((account) => account.enabled.state === "enabled");
    const off = accounts.find((account) => account.enabled.state !== "enabled");
    assert.ok(on && off);

    const disabled = (await bridge.chat.createSession({ mode: "pinned", accountRef: off.accountRef })).data;
    const beforeDisabled = gateway.countFor("nest/mock-chat");
    const disabledTurn = await withTimeout(runTurn(bridge, disabled.conversationId, "不应发往上游"), 4000, "disabled pin");
    assert.equal(disabledTurn.thrown, null);
    assert.equal(disabledTurn.state.status, "error");
    assert.equal(disabledTurn.state.error.code, "ACCOUNT_UNAVAILABLE", "disabled pin is reported without fallback");
    assert.equal(gateway.countFor("nest/mock-chat"), beforeDisabled, "no upstream request and no account switch");
    assert.equal(gateway.requestsFor("nest/mock-chat").some((entry) => entry.pinHeader), false);

    const rejected = (await bridge.chat.createSession({ mode: "pinned", accountRef: on.accountRef })).data;
    const rejectedTurn = await withTimeout(
      runTurn(bridge, rejected.conversationId, "pinned 403", { model: "nest/mock-pinned-403" }),
      4000,
      "pinned 403",
    );
    assert.equal(rejectedTurn.thrown, null);
    assert.equal(rejectedTurn.state.status, "error");
    assert.equal(rejectedTurn.state.error.code, "PROVIDER_ERROR");
    assert.equal(gateway.countFor("nest/mock-pinned-403"), 1, "pinned rejection is not retried or sent elsewhere");
    const seen = gateway.requestsFor("nest/mock-pinned-403");
    assert.equal(seen[0].pinHeader, "nest-mock/acct-on");
    assert.ok(!JSON.stringify(rejectedTurn.state.text).includes("世界"), "no output was fabricated");

    // An auto session still works and never borrows the pin header.
    const auto = (await bridge.chat.createSession({ mode: "auto" })).data;
    const autoTurn = await runTurn(bridge, auto.conversationId, "auto 正常");
    assert.equal(autoTurn.state.status, "done");
    const autoRequests = gateway.requestsFor("nest/mock-chat").filter((entry) => !entry.pinHeader);
    assert.equal(autoRequests.length, 1, "auto turn sent one unpinned request");
  } finally {
    bridge.dispose();
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: capability, nonce, header smuggling and HTTP body edges fail closed", async () => {
  const stack = await startStack({ web: true });
  const { gateway, manager, proxy } = stack;
  const { bridge } = highLevelDesktopBridge(manager.port);
  try {
    const session = (await bridge.chat.createSession({ mode: "auto" })).data;
    const chatBody = JSON.stringify({
      conversationId: session.conversationId,
      model: "nest/mock-chat",
      messages: [{ role: "user", content: "边界" }],
    });
    const base = {
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(chatBody)),
    };

    // Invalid capability on the nonce endpoint and on the service path.
    const badCapNonce = await fetch(
      `${proxy.origin}${proxy.servicePath}/_magpie/nonce?method=POST&path=%2Fapi%2Fchat`,
      { headers: { "X-Magpie-Page-Capability": "44".repeat(32) } },
    );
    assert.equal(badCapNonce.status, 403);
    const badCapService = await fetch(`${proxy.origin}${proxy.servicePath}/api/chat`, {
      method: "POST",
      headers: { ...base, "X-Magpie-Page-Capability": "44".repeat(32) },
      body: chatBody,
    });
    assert.equal(badCapService.status, 403);

    // A web transport with a wrong capability cannot even obtain a nonce: HttpError before SSE.
    const badWeb = webBridge(proxy, { capability: "44".repeat(32) });
    const badTurn = await withTimeout(runTurn(badWeb.bridge, session.conversationId, "错误 capability", { messages: [{ role: "user", content: "错误 capability" }] }), 3000, "bad capability");
    assert.ok(badTurn.thrown, "transport failure surfaces as a thrown error");
    assert.match(String(badTurn.thrown.message), /transport|capability|403|failed/i);

    // Missing and replayed nonces on the service path.
    const noNonce = await fetch(`${proxy.origin}${proxy.servicePath}/api/chat`, {
      method: "POST",
      headers: { ...base, "X-Magpie-Page-Capability": WEB_CAPABILITY },
      body: chatBody,
    });
    assert.equal(noNonce.status, 403);
    const nonceResponse = await fetch(
      `${proxy.origin}${proxy.servicePath}/_magpie/nonce?method=POST&path=%2Fapi%2Fchat`,
      { headers: { "X-Magpie-Page-Capability": WEB_CAPABILITY } },
    );
    assert.equal(nonceResponse.status, 200);
    const { nonce } = await nonceResponse.json();
    assert.match(nonce, /^[0-9a-f]{64}$/);
    const firstUse = await fetch(`${proxy.origin}${proxy.servicePath}/api/chat`, {
      method: "POST",
      headers: { ...base, "X-Magpie-Page-Capability": WEB_CAPABILITY, "X-Magpie-Request-Nonce": nonce },
      body: chatBody,
    });
    assert.equal(firstUse.status, 200);
    assert.match(firstUse.headers.get("content-type") ?? "", /text\/event-stream/);
    await firstUse.text();
    const replay = await fetch(`${proxy.origin}${proxy.servicePath}/api/chat`, {
      method: "POST",
      headers: { ...base, "X-Magpie-Page-Capability": WEB_CAPABILITY, "X-Magpie-Request-Nonce": nonce },
      body: chatBody,
    });
    assert.equal(replay.status, 403);

    // Header smuggling: the page proxy refuses account/secret headers outright.
    const getNonce = async () => {
      const response = await fetch(
        `${proxy.origin}${proxy.servicePath}/_magpie/nonce?method=POST&path=%2Fapi%2Fchat`,
        { headers: { "X-Magpie-Page-Capability": WEB_CAPABILITY } },
      );
      return (await response.json()).nonce;
    };
    for (const forbidden of ["X-Magpie-Account", "X-Magpie-Host-Secret", "Cookie", "Origin"]) {
      const response = await fetch(`${proxy.origin}${proxy.servicePath}/api/chat`, {
        method: "POST",
        headers: {
          ...base,
          "X-Magpie-Page-Capability": WEB_CAPABILITY,
          "X-Magpie-Request-Nonce": await getNonce(),
          [forbidden]: forbidden === "Origin" ? "https://evil.example" : "smuggled",
        },
        body: chatBody,
      });
      assert.equal(response.status, 403, `proxy must reject ${forbidden}`);
    }

    // Direct manager access without the Host secret is refused.
    const direct = await fetch(`http://127.0.0.1:${manager.port}/api/chat`, { method: "POST", headers: base, body: chatBody });
    assert.equal(direct.status, 403);

    // HTTP body boundary checks (unmodified service path; raw HTTP to control framing).
    const beforeCounts = gateway.countFor("nest/mock-chat");
    const withSecret = { ...base, "x-magpie-host-secret": HOST_SECRET };
    const cases = [
      ["query string", { path: "/api/chat?x=1", headers: withSecret, body: chatBody }, 400],
      ["wrong content-type", { path: "/api/chat", headers: { "content-type": "text/plain", "content-length": String(Buffer.byteLength(chatBody)), "x-magpie-host-secret": HOST_SECRET }, body: chatBody }, 415],
      ["zero content-length", { path: "/api/chat", headers: { ...withSecret, "content-length": "0" }, body: null }, 413],
      ["oversized content-length", { path: "/api/chat", headers: { ...withSecret, "content-length": "70000" }, body: "{}" }, 413],
      ["chunked body", { path: "/api/chat", headers: { ...withSecret, "transfer-encoding": "chunked", "content-length": undefined }, body: "5\r\nhello\r\n0\r\n\r\n" }, 400],
      ["invalid json", { path: "/api/chat", headers: { ...withSecret, "content-length": "3" }, body: "{x}" }, 400],
      ["account smuggling", { path: "/api/chat", headers: { ...withSecret, "content-length": String(Buffer.byteLength(JSON.stringify({ ...JSON.parse(chatBody), mode: "pinned", accountRef: "nest-mock/acct-on" }))) }, body: JSON.stringify({ ...JSON.parse(chatBody), mode: "pinned", accountRef: "nest-mock/acct-on" }) }, 400],
      ["unknown conversation", { path: "/api/chat", headers: { ...withSecret, "content-length": String(Buffer.byteLength(JSON.stringify({ ...JSON.parse(chatBody), conversationId: "conv_00000000000000000000000000000000" }))) }, body: JSON.stringify({ ...JSON.parse(chatBody), conversationId: "conv_00000000000000000000000000000000" }) }, 400],
    ];
    for (const [label, request, expected] of cases) {
      const response = await rawHttp(manager.port, { method: "POST", ...request });
      assert.equal(response.status, expected, `${label}: status`);
      if (expected !== 413 || label !== "chunked body") {
        assert.match(response.headers["content-type"] ?? "", /application\/json/, `${label}: JSON error before SSE`);
      }
      const parsed = JSON.parse(response.text);
      assert.ok(parsed.error, `${label}: public error`);
      if (label !== "chunked body") assert.ok(parsed.error?.code, `${label}: public error code`);
    }
    assert.equal(gateway.countFor("nest/mock-chat"), beforeCounts, "rejected boundary requests never reached the provider");

    // Missing Host secret: official Magpie compatibility mode still binds loopback.
    const compat = createControlCenterServer({ port: 0, hostSecret: undefined });
    await compat.start();
    try {
      const res = await fetch(`http://127.0.0.1:${compat.port}/api/ping`, { headers: { Origin: "null" } });
      assert.equal(res.status, 200, "compat server accepts sandboxed-origin ping");
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
    } finally {
      await compat.stop();
    }

    badWeb.bridge.dispose();
  } finally {
    bridge.dispose();
    await stack.teardown();
  }
});

test("Stage 3.4.4 Mock E2E: model output is rendered as data — no HTML, script or URL injection", async () => {
  const stack = await startStack({ web: true });
  const { gateway, manager, proxy } = stack;
  const web = webBridge(proxy);
  try {
    const session = (await web.bridge.chat.createSession({ mode: "auto" })).data;
    const turn = await withTimeout(runTurn(web.bridge, session.conversationId, "输出危险内容", { model: "nest/mock-xss" }), 4000, "xss turn");
    assert.equal(turn.state.status, "done");
    assert.equal(
      turn.state.text,
      '<img src=x onerror="window.__xss=1">\n\n<script>window.__xss=2</script>\n\n[click](javascript:alert(1)) and <b>bold</b>',
    );
    const blocks = parseMarkdown(turn.state.text);
    const allowed = new Set(["paragraph", "heading", "list", "quote", "code"]);
    for (const block of blocks) {
      assert.ok(allowed.has(block.type), `unexpected block type ${block.type}`);
      for (const key of Object.keys(block)) {
        assert.notEqual(key, "href", "renderer never emits href");
        assert.notEqual(key, "html", "renderer never emits raw html");
      }
    }
    assert.equal(JSON.stringify(blocks).includes('"href"'), false);
    const inlineTypes = new Set();
    for (const block of blocks) {
      for (const token of parseInline(block.text ?? "")) inlineTypes.add(token.type);
    }
    for (const type of inlineTypes) assert.ok(["text", "code", "strong", "em"].includes(type), `unexpected inline type ${type}`);
    assert.ok(turn.state.text.includes('<img src=x onerror="window.__xss=1">'), "dangerous text is preserved literally, not executed");
    assert.ok(turn.state.text.includes("[click](javascript:alert(1))"), "javascript URL stays plain text");
    assert.equal(gateway.countFor("nest/mock-xss"), 1);
  } finally {
    web.bridge.dispose();
    await stack.teardown();
  }
});

async function freePort() {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function portListening(port) {
  const net = await import("node:net");
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => { socket.destroy(); resolve(false); });
  });
}

test("Stage 3.4.4 Mock E2E: manager service unavailable fails closed; missing secret lifecycle is inert", async () => {
  const stack = await startStack();
  const { manager } = stack;
  try {
    // Host service unavailable: bridge yields unavailable results/errors, never fabricated data.
    const bridge = highLevelDesktopBridge(manager.port).bridge;
    await bridge.refresh();
    await stack.teardown();
    const listed = await bridge.chat.listSessions();
    assert.equal(listed.freshness.state, "unavailable");
    assert.deepEqual(listed.data, []);
    assert.ok(listed.warnings.length > 0);
    const createdError = await bridge.chat.createSession({ mode: "auto" }).then(() => null, (error) => error);
    assert.ok(createdError, "creating a session fails closed instead of fabricating one");
    assert.match(String(createdError.safeMessage ?? createdError.message), /fetch failed|unavailable/i);
    bridge.dispose();
  } catch (error) {
    await stack.teardown().catch(() => {});
    throw error;
  }

  // Missing MAGPIE_SERVICE_SECRET: official Magpie compatibility mode starts the service.
  const saved = process.env.MAGPIE_SERVICE_SECRET;
  delete process.env.MAGPIE_SERVICE_SECRET;
  const port = await freePort();
  let plugin = null;
  try {
    plugin = await MagpieNestManagerPlugin({}, { port });
    assert.equal(plugin.unavailable, undefined);
    assert.equal(plugin.service?.port, port);
    assert.equal(typeof plugin.stop, "function");
    assert.equal(await portListening(port), true, "compat plugin binds the loopback port");
    await plugin.stop();
    plugin.stop();
    assert.equal(await portListening(port), false, "stop() releases the compat port");
    // With MAGPIE_SERVICE_SECRET present, the strict Host lifecycle resumes and stop() still releases the port.
    process.env.MAGPIE_SERVICE_SECRET = HOST_SECRET;
    const started = await MagpieNestManagerPlugin({}, { port });
    assert.ok(started.service?.url, `plugin starts once the secret is present: ${started.reason ?? ""}`);
    assert.equal(started.service.port, port);
    assert.equal(started.unavailable, undefined);
    await started.stop();
    assert.equal(await portListening(port), false, "stop() releases the port");
    const restarted = await MagpieNestManagerPlugin({}, { port });
    assert.equal(restarted.service?.port, port, "a fresh start after stop() reuses the port");
    await restarted.stop();
    plugin.stop();
  } finally {
    if (saved === undefined) delete process.env.MAGPIE_SERVICE_SECRET;
    else process.env.MAGPIE_SERVICE_SECRET = saved;
  }
});

test("Stage 3.4.4 Mock E2E: page close cancels its stream and Host shutdown releases listeners", async () => {
  // Page close: bridge.dispose() aborts the active turn and closes its upstream request.
  const stack = await startStack();
  const { gateway, manager } = stack;
  let page = highLevelDesktopBridge(manager.port);
  try {
    const session = (await page.bridge.chat.createSession({ mode: "auto" })).data;
    let events = 0;
    const turn = await withTimeout(
      runTurn(page.bridge, session.conversationId, "关闭页面", {
        model: "nest/mock-slow",
        onEvent: async (event) => {
          if (event.type === "text.delta" && events++ === 0) page.bridge.dispose();
        },
      }),
      2000,
      "page close turn",
    );
    assert.equal(turn.thrown, null);
    assert.ok(turn.cancelled, "closing the page cancels the active turn");
    assert.equal(page.transport.activeCount, 0, "dispose closes the transport's active streams");
    await waitFor(() => gateway.requestsFor("nest/mock-slow")[0]?.closed, 1000, "upstream closed after page close");
    const reader = highLevelDesktopBridge(manager.port);
    try {
      const stored = (await reader.bridge.chat.getSession(session.conversationId)).data;
      assert.equal(stored.messages.filter((message) => message.role === "assistant").length, 0, "a closed page stores no assistant message");
    } finally {
      reader.bridge.dispose();
    }
  } finally {
    await stack.teardown().catch(() => {});
  }

  // Host shutdown mid-stream: the turn ends as interrupted, is never replayed, and releases the listener.
  const second = await startStack();
  const page2 = highLevelDesktopBridge(second.manager.port);
  try {
    const session = (await page2.bridge.chat.createSession({ mode: "auto" })).data;
    let stopping = null;
    const pending = runTurn(page2.bridge, session.conversationId, "宿主断开", {
      model: "nest/mock-slow",
      onEvent: async (event) => {
        if (event.type === "text.delta" && !stopping) stopping = second.manager.stop();
      },
    });
    const turn = await withTimeout(pending, 3000, "host shutdown turn");
    await stopping;
    assert.equal(turn.thrown?.code, "CHAT_STREAM_INTERRUPTED", "host shutdown surfaces as an interrupted stream");
    assert.equal(second.gateway.countFor("nest/mock-slow"), 1, "host shutdown turn is never replayed");
    assert.equal(page2.transport.activeCount, 0, "transport releases the stream after disconnect");
    page2.bridge.dispose();
  } finally {
    page2.bridge.dispose();
    await second.teardown().catch(() => {});
  }
});

test("Stage 3.4.4 Mock E2E: retry evidence — only a proven pre-acceptance failure carries retryable: true", async () => {
  const mock = await startMockGateway();
  const chatGateway = new ChatGateway();
  try {
    // One gateway call, no runChatTurn: the mock's 503 must be classified by the
    // gateway as a proven pre-acceptance refusal, not inferred from absent output.
    await assert.rejects(
      () => chatGateway.requestChat({
        url: `http://127.0.0.1:${mock.port}/v1/chat/completions`,
        model: "nest/mock-prefail",
        mode: "auto",
        body: { model: "nest/mock-prefail", messages: [{ role: "user", content: "x" }], stream: true },
      }),
      (error) => {
        assert.equal(error.code, ERROR_CODES.CHAT_REQUEST_FAILED);
        assert.equal(error.status, 503);
        assert.equal(error.retryable, true, "gateway proves the request was not accepted");
        assert.equal(error.indeterminate, false);
        return true;
      },
    );
    assert.equal(mock.countFor("nest/mock-prefail"), 1);

    // An accepted response that yields no output is NOT a pre-acceptance failure.
    const interrupted = await fetch(`http://127.0.0.1:${mock.port}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "nest/mock-interrupt", messages: [{ role: "user", content: "x" }], stream: true }),
    });
    assert.equal(interrupted.status, 200, "accepted by the gateway");
  } finally {
    await mock.stop();
  }
});
