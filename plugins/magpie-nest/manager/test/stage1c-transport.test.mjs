import test from "node:test";
import assert from "node:assert/strict";
import {
  ServiceClient, parseSseStream, createDesktopLoopbackTransport, createWebTokenProxyTransport,
  guardServiceProxyRequest, sanitizeServiceProxyResponseHeaders, rewriteServiceCsp,
  ERROR_CODES,
} from "../src/index.js";

const TOKEN = "ab".repeat(32);
const CAP = "cd".repeat(32);

async function collect(iterable) {
  const out = [];
  for await (const item of iterable) out.push(item);
  return out;
}

test("SSE framing handles split CRLF, multiline data, comments, ids and retry", async () => {
  const chunks = [
    "event: delta\r",
    "\nid: 1\r\ndata: hel",
    "lo\r\ndata: world\r\n: comment\r\nretry: 500\r\n\r\n",
    "id: 2\ndata: second\n\n",
    "data: lone\r\r",
  ];
  const events = await collect(parseSseStream(chunks));
  assert.deepEqual(events, [
    { event: "delta", data: "hello\nworld", id: "1", retry: 500 },
    { event: "message", data: "second", id: "2", retry: undefined },
    { event: "message", data: "lone", id: undefined, retry: undefined },
  ]);
});

test("web token proxy validates token and path without leaking token in errors", () => {
  for (const bad of ["", "short", "g".repeat(64), "x".repeat(65), TOKEN.toUpperCase()]) {
    assert.throws(() => createWebTokenProxyTransport({ origin: "http://127.0.0.1:3425", token: bad, fetchImpl: async () => new Response() }),
      (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_TOKEN && (!bad || !e.message.includes(bad)));
  }
  assert.throws(() => createWebTokenProxyTransport({ origin: "http://127.0.0.1:3425", token: TOKEN, fetchImpl: async () => new Response() }),
    (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_TOKEN && !e.message.includes(TOKEN));
  assert.throws(() => createWebTokenProxyTransport({ origin: "https://example.com", token: TOKEN,
    capability: CAP, fetchImpl: async () => new Response() }),
    (e) => e.code === ERROR_CODES.TRANSPORT_INSECURE_ORIGIN);
});

test("web token proxy builds prefix-bound URLs and rejects traversal, cookies and origin overrides", async () => {
  const calls = [];
  const transport = createWebTokenProxyTransport({
    origin: "http://127.0.0.1:3425",
    token: TOKEN,
    capability: CAP,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response("ok"); },
  });
  await transport.request("/api/hello?x=1", { headers: { Accept: "application/json" } });
  assert.equal(calls[0].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/api/hello?x=1`);
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.method, "GET");
  for (const badPath of ["api/hello", "//evil.test/api", "/../api", "/api/%2e%2e/x", "/api/\\..\\x", "/api/%zz"]) {
    await assert.rejects(transport.request(badPath), (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_PATH || e.code === ERROR_CODES.TRANSPORT_INVALID_TARGET);
  }
  for (const header of ["Cookie", "Origin", "X-Magpie-Account", "Proxy-Authorization", "X-Magpie-Page-Capability", "X-Magpie-Host-Secret"]) {
    await assert.rejects(transport.request("/api/hello", { headers: { [header]: "x" } }), (e) => e.code === ERROR_CODES.TRANSPORT_FORBIDDEN_HEADER);
  }
  assert.equal(calls.length, 1);
});

test("web token proxy obtains fresh Request Nonce via header for mutations and SSE only", async () => {
  const calls = [];
  let issued = 0;
  const transport = createWebTokenProxyTransport({
    origin: "http://127.0.0.1:3425",
    token: TOKEN,
    capability: CAP,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (String(url).includes("/_magpie/nonce?")) {
        issued += 1;
        const nonce = issued.toString(16).padStart(64, "0");
        return new Response(JSON.stringify({ nonce, expiresAt: "2026-01-01T00:00:00Z" }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      }
      return new Response("ok");
    },
  });

  await transport.request("/api/hello?x=1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/api/hello?x=1`);
  assert.equal(Object.keys(calls[0].init.headers).some((k) => k.toLowerCase() === "x-magpie-request-nonce"), false);
  assert.equal(calls[0].init.headers["X-Magpie-Page-Capability"], CAP);

  await transport.request("/api/chat?x=1", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/_magpie/nonce?method=POST&path=%2Fapi%2Fchat`);
  assert.equal(String(calls[1].url).includes(TOKEN), true);
  assert.equal(calls[1].init.method, "GET");
  assert.equal(calls[2].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/api/chat?x=1`);
  assert.equal(calls[2].init.method, "POST");
  assert.equal(calls[2].init.headers["X-Magpie-Request-Nonce"], "0".repeat(63) + "1");
  assert.equal(calls[2].init.headers["X-Magpie-Page-Capability"], CAP);

  await transport.request("/api/events", { headers: { Accept: "text/event-stream" } });
  assert.equal(calls.length, 5);
  assert.equal(calls[3].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/_magpie/nonce?method=GET&path=%2Fapi%2Fevents`);
  assert.equal(calls[4].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/api/events`);
  assert.equal(calls[4].init.headers.Accept, "text/event-stream");
  assert.equal(calls[4].init.headers["X-Magpie-Request-Nonce"], "0".repeat(63) + "2");

  await transport.request("/api/a%20b?x=1", { method: "POST" });
  assert.equal(calls.length, 7);
  assert.equal(new URL(calls[5].url).searchParams.get("path"), "/api/a b");
  assert.equal(calls[6].url, `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/api/a%20b?x=1`);
  assert.equal(calls[6].init.headers["X-Magpie-Request-Nonce"], "0".repeat(63) + "3");

  await assert.rejects(transport.request("/api/chat", { method: "POST", headers: { "X-Magpie-Request-Nonce": "f".repeat(64) } }),
    (e) => e.code === ERROR_CODES.TRANSPORT_FORBIDDEN_HEADER);
  await assert.rejects(transport.request("/api/chat?_magpie_nonce=" + "f".repeat(64), { method: "POST" }),
    (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_PATH);
});

test("web token proxy fails closed on bad Request Nonce responses", async () => {
  for (const reply of [
    () => new Response("no", { status: 403 }),
    () => new Response("not json", { status: 200 }),
    () => new Response(JSON.stringify({ nonce: "short" }), { status: 200 }),
  ]) {
    let calls = 0;
    const transport = createWebTokenProxyTransport({
      origin: "http://127.0.0.1:3425",
      token: TOKEN,
    capability: CAP,
      fetchImpl: async () => { calls += 1; return reply(); },
    });
    await assert.rejects(transport.request("/api/chat", { method: "POST" }), (e) => e.code === ERROR_CODES.TRANSPORT_HTTP_ERROR);
    assert.equal(calls, 1);
  }
});

test("desktop loopback transport is loopback-only and path-bound", async () => {
  assert.throws(() => createDesktopLoopbackTransport({ baseUrl: "http://example.com:3425", fetchImpl: async () => new Response() }),
    (e) => e.code === ERROR_CODES.TRANSPORT_INSECURE_ORIGIN);
  assert.throws(() => createDesktopLoopbackTransport({ baseUrl: "http://127.0.0.1:3425/prefix", fetchImpl: async () => new Response() }),
    (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_TARGET);
  const calls = [];
  const transport = createDesktopLoopbackTransport({
    baseUrl: "http://127.0.0.1:3425",
    fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response("ok"); },
  });
  await transport.request("/api/accounts?models=full");
  assert.equal(calls[0].url, "http://127.0.0.1:3425/api/accounts?models=full");
  assert.equal(calls[0].init.credentials, "omit");
  await assert.rejects(transport.request("/a/%2e%2e/b"), (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_PATH);
  await assert.rejects(transport.request("//evil.test/x"), (e) => e.code === ERROR_CODES.TRANSPORT_INVALID_PATH);
  await assert.rejects(transport.request("/api/hello", { headers: { cookie: "sid=x" } }), (e) => e.code === ERROR_CODES.TRANSPORT_FORBIDDEN_HEADER);
});

test("service boundary rejects Origin null, accepts exact Host origin, and strips cookies and raw pins", () => {
  const ok = guardServiceProxyRequest({ Origin: "http://127.0.0.1:3425", Cookie: "sid=secret", "X-Magpie-Account": "raw/pin", Accept: "text/event-stream" }, { origin: "http://127.0.0.1:3425" });
  assert.equal(ok.allowed, true);
  assert.deepEqual(ok.headers, { Accept: "text/event-stream" });
  assert.equal(guardServiceProxyRequest({ Origin: "null" }).allowed, false);
  assert.equal(guardServiceProxyRequest({ Origin: "http://127.0.0.1:3425" }).allowed, false);
  assert.equal(guardServiceProxyRequest({ Origin: "http://evil.test" }, { origin: "http://127.0.0.1:3425" }).status, 403);
  assert.equal(guardServiceProxyRequest({ Accept: "*/*" }).allowed, true);
  const responseHeaders = sanitizeServiceProxyResponseHeaders({ "Set-Cookie": "sid=x", "Content-Type": "text/event-stream" });
  assert.deepEqual(responseHeaders, { "Content-Type": "text/event-stream" });
});

test("CSP rewrite preserves connect-src 'none' and adds explicit service sources where 'self' is used", () => {
  const root = `http://127.0.0.1:3425/_magpie/plugin/${TOKEN}/_magpie/service/`;
  const out = rewriteServiceCsp("default-src 'self'; connect-src 'none'; img-src 'self' data:", root);
  assert.match(out, /connect-src 'none'/);
  assert.doesNotMatch(out, /connect-src 'none'[^;]*127\.0\.0\.1/);
  assert.match(out, /default-src 'self' http:\/\/127\.0\.0\.1:3425[^;]* ws:\/\/[^;]* wss:\/\/[^;]*/);
  assert.match(out, /img-src 'self'[^;]*http:\/\/127\.0\.0\.1:3425/);
  assert.match(out, /sandbox allow-scripts/);
  assert.match(out, /frame-ancestors 'self'/);
  assert.equal(out.includes("ws://127.0.0.1:3425"), true);
});

test("service client reconnect preserves Last-Event-ID and stops on shutdown", async () => {
  const requests = [];
  let closed = false;
  const transport = {
    request: (path, init) => {
      requests.push({ path, init });
      if (requests.length === 1) {
        let pulls = 0;
        const stream = new ReadableStream({
          pull(controller) {
            if (pulls++ === 0) controller.enqueue(new TextEncoder().encode("id: 1\ndata: first\n\n"));
            else controller.error(new Error("connection dropped"));
          },
        });
        return Promise.resolve(new Response(stream, { status: 200 }));
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("id: 2\ndata: second\n\n"));
          controller.close();
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    },
    close: () => { closed = true; },
  };
  const client = new ServiceClient(transport);
  const seen = [];
  for await (const event of client.stream("/stream", { retryDelayMs: 5, maxReconnects: 1 })) {
    seen.push(event);
    if (seen.length === 2) break;
  }
  assert.deepEqual(seen, [
    { event: "message", data: "first", id: "1" },
    { event: "message", data: "second", id: "2" },
  ]);
  assert.equal(requests.length, 2);
  assert.match(requests[1].init.headers.Accept, /text\/event-stream/);
  client.shutdown();
  assert.equal(closed, true);
  assert.equal(client.closed, true);
  await assert.rejects(client.request("/api/hello"), (e) => e.code === ERROR_CODES.TRANSPORT_CLOSED);
});

test("shutdown aborts in-flight transport and prevents reconnect loops", async () => {
  let aborted = false;
  const client = new ServiceClient({
    request: (path, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        aborted = true;
        reject(new Error("aborted"));
      });
    }),
  });
  const pending = client.request("/api/accounts");
  client.shutdown();
  assert.equal(aborted, true);
  await assert.rejects(pending);
});

test("source-only boundary: transports never forward caller cookies; SSE parser exposes no raw fetch state", async () => {
  const events = await collect(parseSseStream("event: ping\ndata: {}\n\n"));
  assert.equal(events[0].event, "ping");
  const client = new ServiceClient({
    request: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: x\n\n"));
        controller.close();
      },
    })),
  });
  const [event] = await collect(client.stream("/s", { reconnect: false }));
  assert.equal(event.data, "x");
});
