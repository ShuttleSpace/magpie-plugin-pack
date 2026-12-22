import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createControlCenterServer } from "../src/server/http.js";
import { createPageTransport } from "../src/ui/transport-adapter.js";

function rawRequest(port, { method = "GET", path = "/api/ping", headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

const fakeService = {
  async snapshot() { return { generatedAt: "2026-12-22T00:00:00.000Z", sources: {} }; },
  async sessionRoute(session) {
    return { status: "fresh", data: { session, seq: 0, route: null }, observedAt: "2026-12-22T00:00:00.000Z", source: "magpie-gateway" };
  },
  async *chatTurn() { yield { type: "done" }; },
};

async function withCompatServer(fn) {
  const server = createControlCenterServer({ port: 0, service: fakeService, serviceInfo: { name: "magpie-nest-manager", version: "1.0.0" }, hostSecret: undefined });
  await server.start();
  try { return await fn(server); } finally { await server.stop(); }
}

test("stock compat server allows loopback/opaque-sandbox origins and answers CORS preflight", async () => {
  await withCompatServer(async (server) => {
    const host = { Host: `127.0.0.1:${server.port}` };
    for (const Origin of [undefined, "null", `http://127.0.0.1:${server.port}`, `http://localhost:${server.port}`]) {
      const res = await rawRequest(server.port, { path: "/api/ping", headers: { ...host, ...(Origin ? { Origin } : {}) } });
      assert.equal(res.status, 200, `origin ${Origin}`);
      assert.equal(res.headers["access-control-allow-origin"], "*", `ACAO ${Origin}`);
      assert.equal(res.headers["x-content-type-options"], "nosniff");
    }
    const preflight = await rawRequest(server.port, {
      method: "OPTIONS",
      path: "/api/chat",
      headers: {
        ...host,
        Origin: "null",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers["access-control-allow-origin"], "*");
    assert.match(preflight.headers["access-control-allow-methods"], /POST/);
    assert.match(preflight.headers["access-control-allow-headers"], /Content-Type/);
    assert.equal(preflight.headers["cache-control"], "no-store");
  });
});

test("stock compat server still rejects foreign hosts, foreign origins, credentials and unchanged strict rules", async () => {
  await withCompatServer(async (server) => {
    const host = { Host: `127.0.0.1:${server.port}` };
    const checks = [
      [{ ...host, Origin: "http://evil.test" }, 403],
      [{ ...host, Origin: "http://127.0.0.1:1" }, 403],
      [{ Host: "evil.test:80" }, 403],
      [{ ...host, Origin: "null", Cookie: "sid=secret" }, 400],
      [{ ...host, "X-Magpie-Account": "raw-pin" }, 400],
      [{ ...host, "Content-Length": "1" }, 400],
    ];
    for (const [headers, status] of checks) {
      const res = await rawRequest(server.port, { path: "/api/ping", headers });
      assert.equal(res.status, status, JSON.stringify(headers));
    }
    const badPreflight = await rawRequest(server.port, { method: "OPTIONS", path: "/api/ping", headers: { ...host, Origin: "http://evil.test" } });
    assert.equal(badPreflight.status, 403);
    const chunked = await rawRequest(server.port, {
      method: "POST",
      path: "/api/chat",
      headers: { ...host, Origin: "null", "Content-Type": "application/json", "Transfer-Encoding": "chunked" },
    });
    assert.equal(chunked.status, 400);
  });
});

test("stock compat server serves the page CSP unchanged and routes reach chat validation", async () => {
  await withCompatServer(async (server) => {
    const host = { Host: `127.0.0.1:${server.port}` };
    const html = await rawRequest(server.port, { path: "/", headers: { ...host, Origin: "null" } });
    assert.equal(html.status, 200);
    assert.match(html.headers["content-security-policy"], new RegExp(`connect-src 'self' http://127\\.0\\.0\\.1:${server.port}(?:;|$)`));
    assert.match(html.headers["content-security-policy"], /default-src 'none'/);
    assert.equal(html.headers["access-control-allow-origin"], "*");
    const body = "{}";
    const chat = await rawRequest(server.port, {
      method: "POST",
      path: "/api/chat",
      headers: { ...host, Origin: "null", "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)) },
      body,
    });
    assert.equal(chat.status, 400);
    assert.equal(chat.headers["access-control-allow-origin"], "*");
    assert.match(ct(chat), /application\/json/);
  });
});

function ct(res) { return res.headers["content-type"] ?? ""; }

test("stock compat page transport reaches the loopback service directly", async () => {
  await withCompatServer(async (server) => {
    const transport = createPageTransport({
      locationLike: { origin: `http://127.0.0.1:${server.port}`, pathname: "/" },
      fetchImpl: globalThis.fetch,
      bridge: null,
    });
    assert.equal(transport.kind, "page-service");
    const res = await transport.request("/api/ping");
    assert.equal(res.status, 200);
    assert.equal((await res.json()).service, "magpie-nest-manager");
  });
});
