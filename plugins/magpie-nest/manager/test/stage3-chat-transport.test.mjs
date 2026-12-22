import test from "node:test";
import assert from "node:assert/strict";
import { createDesktopBridgeStreamTransport, createDesktopChatStreamTransport, createWebChatStreamTransport } from "../src/magpie-page/chat-stream-adapters.js";
import { createChatService } from "../src/magpie-page/chat-service.js";

function sseResponse(chunks, { status = 200, contentType = "text/event-stream; charset=utf-8" } = {}) {
  return new Response(new ReadableStream({
    async start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }), { status, headers: { "content-type": contentType } });
}

function b64(text) { return Buffer.from(text, "utf8").toString("base64"); }

test("desktop bridge adapter maps sid/base64 chunks to a ReadableStream and preserves UTF-8 boundaries", async () => {
  const calls = [];
  const handlers = new Set();
  const bridge = {
    async call(method, params) {
      calls.push({ method, params });
      if (method === "service.stream.open") {
        queueMicrotask(() => {
          for (const h of handlers) h({ event: "service.stream", sid: params.sid, chunk: b64('event: text.delta\ndata: {"type":"text.delta","text":"你"}\n\n') });
          for (const h of handlers) h({ event: "service.stream", sid: params.sid, chunk: b64('event: text.delta\ndata: {"type":"text.delta","text":"好🙂"}\n\n') });
          for (const h of handlers) h({ event: "service.stream", sid: params.sid, chunk: b64('event: done\ndata: {"type":"done","finishReason":"stop","usageUnavailable":true}\n\n') });
          for (const h of handlers) h({ event: "service.stream", sid: params.sid, done: true });
        });
        return { status: 200, headers: { "content-type": "text/event-stream" } };
      }
      return { aborted: true };
    },
    onEvent(fn) { handlers.add(fn); },
    offEvent(fn) { handlers.delete(fn); },
  };
  const transport = createDesktopBridgeStreamTransport(bridge);
  const service = createChatService({ transport });
  const events = [];
  for await (const event of service.stream({
    conversationId: "conv_0123456789abcdef0123456789abcdef",
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
  })) events.push(event);

  assert.equal(calls[0].method, "service.stream.open");
  assert.equal(calls[0].params.path, "/api/chat");
  assert.deepEqual(events.map((e) => e.type), ["text.delta", "text.delta", "done"]);
  assert.equal(events[0].text + events[1].text, "你好🙂");
  assert.equal(transport.activeCount, 0);
});

test("desktop bridge adapter aborts after sid is known when cancel races open", async () => {
  const calls = [];
  const handlers = new Set();
  let resolveOpen;
  const bridge = {
    call(method, params) {
      calls.push({ method, params });
      if (method === "service.stream.open") return new Promise((resolve) => { resolveOpen = resolve; });
      return Promise.resolve({ aborted: true });
    },
    onEvent(fn) { handlers.add(fn); },
    offEvent(fn) { handlers.delete(fn); },
  };
  const transport = createDesktopBridgeStreamTransport(bridge);
  const service = createChatService({ transport });
  const controller = new AbortController();
  const pending = service.stream({
    conversationId: "conv_0123456789abcdef0123456789abcdef",
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
  }, { signal: controller.signal })[Symbol.asyncIterator]().next();
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  resolveOpen({ status: 200, headers: { "content-type": "text/event-stream" } });
  await assert.rejects(pending, (error) => error.name === "AbortError" || error.code === "REQUEST_CANCELLED");
  assert.equal(calls.some((c) => c.method === "service.abort"), true);
  assert.equal(transport.activeCount, 0);
});

test("desktop bridge adapter fails closed on invalid base64 and queue overflow", async () => {
  const handlers = new Set();
  const bridge = {
    async call(method, params) {
      if (method === "service.stream.open") {
        queueMicrotask(() => {
          for (const h of handlers) h({ event: "service.stream", sid: params.sid, chunk: "%%%not-base64%%%" });
        });
        return { status: 200, headers: { "content-type": "text/event-stream" } };
      }
      return { aborted: true };
    },
    onEvent(fn) { handlers.add(fn); },
    offEvent(fn) { handlers.delete(fn); },
  };
  const transport = createDesktopBridgeStreamTransport({ ...bridge, maxQueueBytes: 8 });
  const service = createChatService({ transport });
  await assert.rejects(async () => {
    for await (const _ of service.stream({ conversationId: "conv_0123456789abcdef0123456789abcdef", model: "m", messages: [{ role: "user", content: "hi" }] })) {
      // drain
    }
  }, (error) => error.code === "SSE_PROTOCOL_ERROR");
});

test("desktop bridge adapter reports queue overflow as typed backpressure", async () => {
  const handlers = new Set();
  const bridge = {
    async call(method, params) {
      if (method === "service.stream.open") {
        queueMicrotask(() => {
          for (const h of handlers) h({ event: "service.stream", sid: params.sid, chunk: Buffer.from("123456789").toString("base64") });
        });
        return { status: 200, headers: { "content-type": "text/event-stream" } };
      }
      return { aborted: true };
    },
    onEvent(fn) { handlers.add(fn); },
    offEvent(fn) { handlers.delete(fn); },
  };
  const transport = createDesktopBridgeStreamTransport({ ...bridge, maxQueueBytes: 8 });
  const service = createChatService({ transport });
  await assert.rejects(async () => {
    for await (const _ of service.stream({ conversationId: "conv_0123456789abcdef0123456789abcdef", model: "m", messages: [{ role: "user", content: "hi" }] })) {
      // drain
    }
  }, (error) => error.code === "STREAM_BACKPRESSURE");
});

test("desktop chat transport uses the authenticated Host bridge request() and tracks lifecycle abort", async () => {
  const seen = [];
  const bridge = {
    async request(path, init) {
      seen.push({ path, method: init.method, accept: init.headers.Accept, body: init.body });
      return sseResponse([
        'event: text.delta\ndata: {"type":"text.delta","text":"你"}\n\n',
        'event: done\ndata: {"type":"done","finishReason":"stop","usageUnavailable":true}\n\n',
      ]);
    },
  };
  const transport = createDesktopChatStreamTransport({ bridge });
  const service = createChatService({ transport });
  const events = [];
  for await (const event of service.stream({
    conversationId: "conv_0123456789abcdef0123456789abcdef",
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
  })) events.push(event);

  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].accept, "text/event-stream");
  assert.deepEqual(events.map((e) => e.type), ["text.delta", "done"]);
  assert.equal(transport.activeCount, 0);
});

test("desktop chat transport aborts active bridge requests on close", async () => {
  let aborted = false;
  const bridge = {
    request(_path, init) {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          aborted = true;
          reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
        }, { once: true });
      });
    },
  };
  const transport = createDesktopChatStreamTransport({ bridge });
  const service = createChatService({ transport });
  const pending = service.stream({
    conversationId: "conv_0123456789abcdef0123456789abcdef",
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
  })[Symbol.asyncIterator]().next();
  await new Promise((resolve) => setTimeout(resolve, 0));
  transport.close();
  await assert.rejects(pending, (error) => error.code === "REQUEST_CANCELLED");
  assert.equal(aborted, true);
});

test("web chat transport uses tokenized proxy POST+SSE and preserves nonce/capability refresh behavior", async () => {
  const calls = [];
  let nonceCount = 0;
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, headers: { ...(init.headers || {}) }, body: init.body });
    if (String(url).includes("/_magpie/nonce?")) {
      nonceCount += 1;
      return new Response(JSON.stringify({ nonce: "a".repeat(64) }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return sseResponse([
      'event: text.delta\ndata: {"type":"text.delta","text":"ok"}\n\n',
      'event: done\ndata: {"type":"done","finishReason":"stop","usageUnavailable":false}\n\n',
    ]);
  };
  const transport = createWebChatStreamTransport({
    origin: "http://127.0.0.1:55123",
    token: "b".repeat(64),
    capability: "c".repeat(64),
    fetchImpl,
  });
  const service = createChatService({ transport });
  const events = [];
  for await (const event of service.stream({
    conversationId: "conv_0123456789abcdef0123456789abcdef",
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "hi" }],
  })) events.push(event);

  assert.deepEqual(events.map((e) => e.type), ["text.delta", "done"]);
  assert.equal(nonceCount, 1);
  const post = calls.find((c) => c.method === "POST");
  assert.equal(post.url, "http://127.0.0.1:55123/_magpie/plugin/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/_magpie/service/api/chat");
  assert.equal(post.headers["X-Magpie-Page-Capability"], "c".repeat(64));
  assert.equal(post.headers["X-Magpie-Request-Nonce"], "a".repeat(64));
  assert.equal(post.headers["Accept"], "text/event-stream");
});

test("web chat transport does not duplicate POST on 403 (no Manager retry loop)", async () => {
  let postCount = 0;
  let nonceCount = 0;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes("/_magpie/nonce?")) {
      nonceCount += 1;
      return new Response(JSON.stringify({ nonce: String(nonceCount).padStart(64, "b") }), { status: 200, headers: { "content-type": "application/json" } });
    }
    postCount += 1;
    return new Response("forbidden", { status: 403, statusText: "Forbidden" });
  };
  const transport = createWebChatStreamTransport({
    origin: "http://127.0.0.1:55123",
    token: "b".repeat(64),
    capability: "c".repeat(64),
    fetchImpl,
  });
  const service = createChatService({ transport });
  await assert.rejects(async () => {
    for await (const _ of service.stream({
      conversationId: "conv_0123456789abcdef0123456789abcdef",
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
    })) { /* drain */ }
  }, (error) => Number(error.status) === 403);
  assert.equal(postCount, 1);
  assert.equal(nonceCount, 1);
});
