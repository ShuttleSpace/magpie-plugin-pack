import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createControlCenterServer } from "../src/server/http.js";

const TEST_SECRET = "{{SECRET_cctest0123456789abcdef0123456789abcdef}}";
const CONVERSATION_ID = "conv_0123456789abcdef0123456789abcdef";

function rawRequest(port, { method = "GET", path = "/api/chat", headers = {}, body = null, rawBody = null } = {}) {
  const merged = { "X-Magpie-Host-Secret": TEST_SECRET, Host: `127.0.0.1:${port}`, ...headers };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers: merged, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (rawBody !== null) req.write(rawBody);
    else if (body !== null) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

async function openSse(port, { path = "/api/chat", headers = {}, body = null } = {}) {
  const merged = {
    "X-Magpie-Host-Secret": TEST_SECRET,
    Host: `127.0.0.1:${port}`,
    "Content-Type": "application/json",
    "Content-Length": String(Buffer.byteLength(typeof body === "string" ? body : JSON.stringify(body))),
    ...headers,
  };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: "POST", path, headers: merged, agent: false }, (res) => {
      let text = "";
      let raw = "";
      const frames = [];
      res.on("data", (chunk) => {
        const chunkText = chunk.toString("utf8");
        raw += chunkText;
        text += chunkText;
        let boundary;
        while ((boundary = text.indexOf("\n\n")) !== -1) {
          const frame = text.slice(0, boundary);
          text = text.slice(boundary + 2);
          frames.push(frame);
        }
      });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, frames, body: raw }));
    });
    req.on("error", reject);
    req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

function parseSseFrames(rawFrames) {
  return rawFrames.filter(Boolean).map((frame) => {
    let event = "message";
    let id = null;
    const data = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("id:")) id = line.slice(3).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    return { id, event, data: JSON.parse(data.join("\n")) };
  });
}

async function withServer(service, fn) {
  const base = {
    async snapshot() { return { generatedAt: "2026-12-21T00:00:00.000Z", sources: {} }; },
    async sessionRoute() { return { status: "unavailable" }; },
  };
  const server = createControlCenterServer({
    port: 0,
    service: { ...base, ...service },
    serviceInfo: { name: "magpie-nest-manager", version: "9.9.9" },
    hostSecret: TEST_SECRET,
  });
  await server.start();
  try { return await fn(server); } finally { await server.stop(); }
}

test("POST /api/chat rejects invalid requests before opening a stream", async () => {
  const fake = { chatTurn: async function* () { throw new Error("must not run"); } };
  await withServer(fake, async (server) => {
    const base = {
      conversationId: CONVERSATION_ID,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
    };
    const cases = [
      { body: "not-json", contentType: "application/json", status: 400 },
      { body: JSON.stringify(base), contentType: "text/plain", status: 415 },
      { body: JSON.stringify({ ...base, conversationId: "bad" }), contentType: "application/json", status: 400 },
      { body: JSON.stringify({ ...base, messages: [] }), contentType: "application/json", status: 400 },
      { body: JSON.stringify({ ...base, accountRef: "acct_0123456789abcdef" }), contentType: "application/json", status: 400 },
      { body: JSON.stringify({ ...base, messages: [{ role: "user", content: "x".repeat(300_000) }] }), contentType: "application/json", status: 413 },
    ];
    for (const item of cases) {
      const res = await rawRequest(server.port, {
        method: "POST",
        path: "/api/chat",
        headers: { "Content-Type": item.contentType, "Content-Length": String(Buffer.byteLength(item.body)) },
        rawBody: item.body,
      });
      assert.equal(res.status, item.status, item.body.slice(0, 60));
      const payload = JSON.parse(res.body);
      assert.equal(typeof payload.error.code, "string");
      assert.equal(payload.error.code, "INVALID_REQUEST");
      assert.equal(payload.error.message.includes("{{SECRET_"), false);
    }
  });
});

test("POST /api/chat streams typed events over the existing server pipeline", async () => {
  const seen = [];
  const fake = {
    async *chatTurn(request, signal) {
      seen.push({ request, aborted: Boolean(signal?.aborted) });
      yield { type: "text.delta", text: "hello" };
      yield { type: "usage", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } };
      yield { type: "done", finishReason: "stop", usageUnavailable: false };
    },
  };
  await withServer(fake, async (server) => {
    const body = {
      conversationId: CONVERSATION_ID,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 32,
    };
    const res = await openSse(server.port, { body, headers: { Accept: "text/event-stream" } });
    assert.equal(res.status, 200);
    assert.match(String(res.headers["content-type"]), /text\/event-stream/);
    const frames = parseSseFrames(res.frames);
    assert.deepEqual(frames.map((f) => f.event), ["text.delta", "usage", "done"]);
    assert.equal(frames[0].data.text, "hello");
    assert.equal(frames[2].data.finishReason, "stop");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].request.conversationId, CONVERSATION_ID);
    assert.equal(seen[0].request.model, "gpt-4o-mini");
  });
});

test("POST /api/chat maps backend failures to safe typed errors", async () => {
  const { ContractError, ERROR_CODES } = await import("../src/browser-runtime/contracts/runtime-errors.js");
  const fake = {
    async *chatTurn() {
      throw new ContractError(ERROR_CODES.ACCOUNT_DISABLED, "account acct_0123456789abcdef is disabled");
    },
  };
  await withServer(fake, async (server) => {
    const body = {
      conversationId: CONVERSATION_ID,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
    };
    const res = await openSse(server.port, { body });
    assert.equal(res.status, 409);
    const frames = parseSseFrames(res.frames);
    // before stream output starts we return JSON error; no SSE frame expected
    assert.equal(frames.length, 0);
    const payload = JSON.parse(res.body);
    assert.deepEqual(payload.error, { code: "ACCOUNT_UNAVAILABLE", message: "selected account is unavailable", status: 409 });
  });
});

test("POST /api/chat emits a typed error event when the stream fails after output starts", async () => {
  const fake = {
    async *chatTurn() {
      yield { type: "text.delta", text: "partial" };
      throw new Error("secret upstream token {{SECRET_qbdnfqwj}}");
    },
  };
  await withServer(fake, async (server) => {
    const body = {
      conversationId: CONVERSATION_ID,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
    };
    const res = await openSse(server.port, { body });
    assert.equal(res.status, 200);
    const frames = parseSseFrames(res.frames);
    assert.equal(frames[0].event, "text.delta");
    assert.equal(frames.at(-1).event, "error");
    assert.equal(frames.at(-1).data.code, "INTERNAL_ERROR");
    assert.equal(frames.at(-1).data.message, "chat request failed");
    assert.equal(res.body.includes("{{SECRET_qbdnfqwj}}"), false);
  });
});

test("POST /api/chat forwards client abort as request cancellation", async () => {
  let sawAbort = false;
  const fake = {
    async *chatTurn(_request, signal) {
      yield { type: "text.delta", text: "hello" };
      await new Promise((resolve) => {
        if (signal.aborted) { sawAbort = true; resolve(); return; }
        signal.addEventListener("abort", () => { sawAbort = true; resolve(); }, { once: true });
      });
      yield { type: "cancelled", reason: "cancelled by user" };
    },
  };
  await withServer(fake, async (server) => {
    const body = JSON.stringify({
      conversationId: CONVERSATION_ID,
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "hi" }],
    });
    const status = await new Promise((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1",
        port: server.port,
        method: "POST",
        path: "/api/chat",
        headers: {
          "X-Magpie-Host-Secret": TEST_SECRET,
          Host: `127.0.0.1:${server.port}`,
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
          Accept: "text/event-stream",
        },
        agent: false,
      }, (res) => {
        let gotDelta = false;
        res.on("data", (chunk) => {
          if (chunk.toString("utf8").includes("text.delta")) {
            gotDelta = true;
            req.destroy();
          }
        });
        res.on("close", () => resolve({ status: res.statusCode, gotDelta }));
      });
      req.on("error", reject);
      req.write(body);
      req.end();
    });
    assert.equal(status.status, 200);
    assert.equal(status.gotDelta, true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(sawAbort, true);
  });
});
