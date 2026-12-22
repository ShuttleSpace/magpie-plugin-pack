import http from "node:http";
import { randomBytes } from "node:crypto";
import { createControlCenterServer } from "../../src/server/http.js";
import { createControlCenterService } from "../../src/server/service.js";
import { FIXTURES } from "../../src/magpie/fixtures/stage0.js";

/**
 * Stage 3.4.4 Mock E2E harness: one deterministic mock upstream ("magpie
 * gateway + provider"), the real manager HTTP service, and the two documented
 * transports (Desktop Host bridge, Web tokenized proxy). Nothing here talks to a
 * real Magpie process or provider.
 */

export const HOST_SECRET = "11".repeat(32);
export const WEB_TOKEN = "22".repeat(32);
export const WEB_CAPABILITY = "33".repeat(32);

export const MOCK_MODEL_IDS = Object.freeze([
  "nest/mock-chat",
  "nest/mock-xss",
  "nest/mock-slow",
  "nest/mock-hold",
  "nest/mock-interrupt",
  "nest/mock-prefail",
  "nest/mock-pinned-403",
]);

export const MOCK_ACCOUNTS = Object.freeze({
  object: "list",
  data: [
    {
      id: "acct-mock-on",
      kind: "oauth",
      label: "Mock 已启用账号",
      models: [...MOCK_MODEL_IDS],
      on: true,
      pin: "nest-mock/acct-on",
      plan: "mock-plan",
      provider: "nest-mock",
      providerName: "Nest Mock",
      user: "masked-user",
    },
    {
      id: "acct-mock-off",
      kind: "oauth",
      label: "Mock 已停用账号",
      models: [...MOCK_MODEL_IDS],
      on: false,
      pin: "nest-mock/acct-off",
      plan: "mock-plan",
      provider: "nest-mock",
      providerName: "Nest Mock",
      user: "masked-user",
    },
  ],
});

function mockModelsPayload() {
  return {
    object: "list",
    data: MOCK_MODEL_IDS.map((id, index) => ({
      id,
      object: "model",
      created: 1700000000 + index,
      owned_by: "nest-mock",
      display_name: id.replace("nest/", "Nest Mock "),
      context_window: 128000,
      max_output_tokens: 4096,
      supported_parameters: ["temperature"],
    })),
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sseHeaders() {
  return {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  };
}

function frame(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function chunkFrame(delta, extra = {}) {
  return frame({ provider: "nest-mock", choices: [{ index: 0, delta, ...extra }] });
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

function closeServer(server) {
  server.closeAllConnections?.();
  return new Promise((resolve) => server.close(() => resolve()));
}

/**
 * Mock Magpie gateway + provider. Records every chat request, its headers and
 * whether the upstream response was completed or closed early (cancellation).
 */
export async function startMockGateway() {
  const requests = [];
  const counts = new Map();

  async function handle(req, res) {
    const url = new URL(req.url, "http://127.0.0.1");
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/api/hello") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(FIXTURES.hello));
      return;
    }
    if (req.method === "GET" && pathname === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(mockModelsPayload()));
      return;
    }
    if (req.method === "GET" && pathname === "/v1/magpie/accounts") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(MOCK_ACCOUNTS));
      return;
    }
    if (req.method === "GET" && pathname === "/v1/magpie/quotas") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(FIXTURES.quotas));
      return;
    }
    if (req.method !== "POST" || pathname !== "/v1/chat/completions") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "not_found", message: "mock route not found" } }));
      return;
    }

    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    const model = body.model;
    counts.set(model, (counts.get(model) ?? 0) + 1);
    const entry = {
      model,
      messages: body.messages,
      stream: body.stream,
      pinHeader: req.headers["x-magpie-account"] ?? null,
      closed: false,
      completed: false,
    };
    requests.push(entry);
    res.on("close", () => { entry.closed = true; });
    const finish = () => { entry.completed = true; res.end(); };

    if (model === "nest/mock-prefail") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "mock_overloaded", message: "mock upstream temporarily unavailable" } }));
      return;
    }
    if (model === "nest/mock-pinned-403" && entry.pinHeader) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "account_forbidden", message: "mock account rejected" } }));
      return;
    }
    if (model === "nest/mock-hold") {
      res.writeHead(200, sseHeaders());
      res.flushHeaders?.();
      return;
    }

    res.writeHead(200, sseHeaders());
    res.flushHeaders?.();

    if (model === "nest/mock-interrupt") {
      res.write(chunkFrame({ content: "部分输出" }));
      await delay(25);
      res.destroy();
      return;
    }
    if (model === "nest/mock-xss") {
      res.write(chunkFrame({ content: '<img src=x onerror="window.__xss=1">' }));
      res.write(chunkFrame({ content: "\n\n<script>window.__xss=2</script>\n\n" }));
      res.write(chunkFrame({ content: "[click](javascript:alert(1)) and <b>bold</b>" }));
      res.write(chunkFrame({}, { finish_reason: "stop" }));
      res.write(frame({ provider: "nest-mock", usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } }));
      res.write("data: [DONE]\n\n");
      finish();
      return;
    }
    if (model === "nest/mock-slow") {
      res.write(chunkFrame({ content: "慢1" }));
      await delay(120);
      res.write(chunkFrame({ content: "慢2" }));
      await delay(120);
      res.write(chunkFrame({ content: "慢3" }));
      res.write(chunkFrame({}, { finish_reason: "stop" }));
      res.write(frame({ provider: "nest-mock", usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } }));
      res.write("data: [DONE]\n\n");
      finish();
      return;
    }

    // Default: nest/mock-chat (and nest/mock-pinned-403 without a pin).
    res.write(chunkFrame({ reasoning_content: "先" }));
    await delay(5);
    res.write(chunkFrame({ reasoning_content: "推理两步。" }));
    res.write(chunkFrame({ tool_calls: [{ index: 0, id: "call_1", function: { name: "lookup_weather", arguments: '{"city":' } }] }));
    res.write(chunkFrame({ tool_calls: [{ index: 0, function: { arguments: '"北京"}' } }] }));
    await delay(5);
    res.write(chunkFrame({ tool_calls: [{ index: 1, id: "call_2", function: { name: "search_docs", arguments: '{"q":"nest"}' } }] }));
    res.write(chunkFrame({ content: "你好，" }));
    // Split one SSE frame inside the multibyte emoji to exercise streaming UTF-8.
    const split = Buffer.from(chunkFrame({ content: "世界🙂" }), "utf8");
    const emojiAt = split.indexOf(Buffer.from("🙂", "utf8"));
    res.write(split.subarray(0, emojiAt + 2));
    await delay(10);
    res.write(split.subarray(emojiAt + 2));
    res.write(chunkFrame({ content: "！" }));
    res.write(chunkFrame({}, { finish_reason: "stop" }));
    res.write(frame({ provider: "nest-mock", usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } }));
    res.write("data: [DONE]\n\n");
    finish();
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(error?.message ?? error));
    });
  });
  const port = await listen(server);
  return {
    port,
    address: `127.0.0.1:${port}`,
    requests,
    countFor(model) { return counts.get(model) ?? 0; },
    requestsFor(model) { return requests.filter((entry) => entry.model === model); },
    stop: () => closeServer(server),
  };
}

export async function startManagerStack({ gatewayPort, secret = HOST_SECRET } = {}) {
  const service = createControlCenterService({ address: `127.0.0.1:${gatewayPort}` });
  const server = createControlCenterServer({
    port: 0,
    service,
    serviceInfo: { name: "magpie-nest-manager", version: "0.0.0-mock-e2e" },
    hostSecret: secret,
  });
  await server.start();
  return {
    port: server.port,
    service,
    stop: () => server.stop(),
  };
}

/** High-level Desktop Host bridge: bridge.request performs the real HTTP call. */
export function createDesktopBridge({ managerPort, secret = HOST_SECRET } = {}) {
  return Object.freeze({
    async request(path, init = {}) {
      const headers = { ...(init.headers ?? {}), "X-Magpie-Host-Secret": secret };
      return fetch(`http://127.0.0.1:${managerPort}${path}`, {
        method: init.method ?? "GET",
        headers,
        body: init.body,
        signal: init.signal,
        redirect: "error",
      });
    },
  });
}

/**
 * Low-level Desktop Host bridge as audited in Stage 3.4.1:
 * service.stream.open / service.abort calls, base64 `service.stream` events
 * with `sid` and strict `seq`. `chunkSize` forces arbitrary chunk boundaries so
 * multibyte UTF-8 is split across base64 chunks deterministically.
 */
export function createLowLevelDesktopBridge({ managerPort, secret = HOST_SECRET, chunkSize = 7 } = {}) {
  const listeners = new Set();
  const active = new Map();
  const calls = [];
  const aborts = [];

  const emit = (message) => {
    for (const listener of [...listeners]) listener(message);
  };

  async function call(method, params = {}) {
    calls.push({ method, params });
    if (method === "service.abort") {
      aborts.push(params.sid);
      const state = active.get(params.sid);
      if (state && !state.controller.signal.aborted) state.controller.abort();
      return { ok: true };
    }
    if (method !== "service.stream.open") throw new Error(`unexpected Host bridge call: ${method}`);

    const { sid, method: verb, path, headers = {}, body } = params;
    const state = { controller: new AbortController(), closed: false, seq: 0 };
    active.set(sid, state);
    let response;
    try {
      response = await fetch(`http://127.0.0.1:${managerPort}${path}`, {
        method: verb,
        headers: { ...headers, "X-Magpie-Host-Secret": secret },
        body: body || undefined,
        signal: state.controller.signal,
      });
    } catch (error) {
      active.delete(sid);
      throw error;
    }

    (async () => {
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const bytes = Buffer.from(value);
          const step = chunkSize > 0 ? chunkSize : bytes.length;
          for (let offset = 0; offset < bytes.length; offset += step) {
            const piece = bytes.subarray(offset, offset + step);
            if (state.closed) break;
            emit({ event: "service.stream", sid, seq: state.seq++, chunk: piece.toString("base64") });
          }
        }
      } catch {
        // Aborting is expected for cancellation tests; the adapter sees done.
      } finally {
        state.closed = true;
        active.delete(sid);
        emit({ event: "service.stream", sid, done: true });
      }
    })();

    return { status: response.status, headers: Object.fromEntries(response.headers.entries()) };
  }

  return {
    call,
    onEvent(listener) { listeners.add(listener); },
    offEvent(listener) { listeners.delete(listener); },
    calls,
    aborts,
    get listenerCount() { return listeners.size; },
    get activeCount() { return active.size; },
  };
}

/**
 * Web tokenized Host proxy: mirrors the Host gatekeeper contract enforced by
 * createWebTokenProxyTransport — path-bound token, page capability, single-use
 * request nonce bound to method + path, forbidden headers refused, secret never
 * exposed to the page.
 */
export async function startWebProxy({
  managerPort,
  token = WEB_TOKEN,
  capability = WEB_CAPABILITY,
  secret = HOST_SECRET,
} = {}) {
  const nonces = new Map();
  const servicePath = `/_magpie/plugin/${token}/_magpie/service`;
  const noncePath = `${servicePath}/_magpie/nonce`;
  const log = { nonceRequests: 0, rejected: [] };

  function reject(res, status, reason) {
    log.rejected.push({ status, reason });
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: reason }));
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    try {
      if (url.pathname === noncePath && req.method === "GET") {
        log.nonceRequests += 1;
        if (req.headers["x-magpie-page-capability"] !== capability) {
          reject(res, 403, "invalid page capability");
          return;
        }
        const method = url.searchParams.get("method");
        const path = url.searchParams.get("path");
        const nonce = randomBytes(32).toString("hex");
        nonces.set(nonce, { method, path, used: false });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ nonce }));
        return;
      }
      if (url.pathname !== servicePath && !url.pathname.startsWith(`${servicePath}/`)) {
        reject(res, 404, "unknown page service path");
        return;
      }
      if (req.headers["x-magpie-page-capability"] !== capability) {
        reject(res, 403, "invalid page capability");
        return;
      }
      const method = String(req.method ?? "GET").toUpperCase();
      const needsNonce = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
      if (needsNonce) {
        const nonce = req.headers["x-magpie-request-nonce"];
        const record = typeof nonce === "string" ? nonces.get(nonce) : null;
        const relativePath = decodeURIComponent(url.pathname.slice(servicePath.length));
        if (!record || record.used || record.method !== method || record.path !== relativePath) {
          reject(res, 403, "invalid or replayed request nonce");
          return;
        }
        record.used = true;
      }
      for (const [name, value] of Object.entries(req.headers)) {
        const lower = name.toLowerCase();
        if (lower === "origin") {
          // Mirrors the Host's serviceOriginAllowed: a browser same-origin POST
          // carries its own origin; "null" or any other origin is rejected.
          const own = `http://${req.headers.host}`.toLowerCase();
          if (typeof value !== "string" || value.toLowerCase() !== own) {
            reject(res, 403, "forbidden header origin");
            return;
          }
          continue;
        }
        if (lower === "cookie" || lower === "x-magpie-account" || lower === "proxy-authorization" || lower === "x-magpie-host-secret") {
          reject(res, 403, `forbidden header ${lower}`);
          return;
        }
      }
      const targetPath = url.pathname.slice(servicePath.length) || "/";
      const bodyChunks = [];
      for await (const chunk of req) bodyChunks.push(chunk);
      const headers = { "X-Magpie-Host-Secret": secret };
      if (req.headers["content-type"]) headers["content-type"] = req.headers["content-type"];
      if (req.headers.accept) headers.accept = req.headers.accept;
      const abort = new AbortController();
      res.on("close", () => { if (!res.writableEnded) abort.abort(); });
      const upstream = await fetch(`http://127.0.0.1:${managerPort}${targetPath}`, {
        method,
        headers,
        body: bodyChunks.length ? Buffer.concat(bodyChunks) : undefined,
        signal: abort.signal,
        redirect: "error",
      });
      const outHeaders = {};
      for (const key of ["content-type", "cache-control", "connection", "x-accel-buffering"]) {
        const value = upstream.headers.get(key);
        if (value) outHeaders[key] = value;
      }
      res.writeHead(upstream.status, outHeaders);
      res.flushHeaders?.();
      if (upstream.body) {
        for await (const chunk of upstream.body) {
          if (res.writableEnded) break;
          res.write(chunk);
        }
      }
      if (!res.writableEnded) res.end();
    } catch (error) {
      if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
      if (!res.writableEnded) res.end(JSON.stringify({ error: String(error?.message ?? error) }));
    }
  });
  const port = await listen(server);
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    nonces,
    log,
    servicePath,
    stop: () => closeServer(server),
  };
}
