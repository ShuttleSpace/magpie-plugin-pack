import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createControlCenterServer } from "../src/server/http.js";

const TEST_SECRET = "{{SECRET_cctest0123456789abcdef0123456789abcdef}}";

function rawRequest(port, { method = "GET", path = "/api/ping", headers = {}, body = null } = {}) {
  const merged = { "X-Magpie-Host-Secret": TEST_SECRET, ...headers };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers: merged, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

async function withServer(service, fn) {
  const server = createControlCenterServer({ port: 0, service, serviceInfo: { name: "magpie-nest-manager", version: "9.9.9" }, hostSecret: TEST_SECRET });
  await server.start();
  try { return await fn(server); } finally { await server.stop(); }
}

const fakeService = {
  async snapshot() { return { generatedAt: "2026-12-19T10:00:00.000Z", sources: { hello: { status: "unavailable", error: "down" } } }; },
  async sessionRoute(session) {
    if (session === "bad") throw Object.assign(new Error("invalid"), { name: "ContractError" });
    if (session === "boom") throw new Error("internal secret detailed failure");
    return { status: "fresh", data: { session, seq: 0, route: null }, observedAt: "2026-12-19T10:00:00.000Z", source: "magpie-gateway" };
  },
};

test("HTTP service exposes ping, snapshot and session route without query or bodies", async () => {
  await withServer(fakeService, async (server) => {
    const host = { Host: `127.0.0.1:${server.port}` };
    let res = await rawRequest(server.port, { path: "/api/ping", headers: host });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { ok: true, service: "magpie-nest-manager", version: "9.9.9" });
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["referrer-policy"], "no-referrer");
    res = await rawRequest(server.port, { path: "/api/ping?x=1", headers: host });
    assert.equal(res.status, 200, "ping ignores an unsafe query? checks below document endpoint rules");
    res = await rawRequest(server.port, { path: "/api/snapshot", headers: host });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).sources.hello.status, "unavailable");
    res = await rawRequest(server.port, { path: "/api/snapshot?x=1", headers: host });
    assert.equal(res.status, 400);
    res = await rawRequest(server.port, { path: "/api/session-route?session=conv_1", headers: host });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).data.session, "conv_1");
    res = await rawRequest(server.port, { path: "/api/session-route", headers: host });
    assert.equal(res.status, 400);
    res = await rawRequest(server.port, { path: "/api/session-route?session=a&session=b", headers: host });
    assert.equal(res.status, 400);
    res = await rawRequest(server.port, { path: "/api/session-route?session=a&extra=1", headers: host });
    assert.equal(res.status, 400);
    res = await rawRequest(server.port, { path: "/api/session-route?session=bad", headers: host });
    assert.equal(res.status, 400);
    res = await rawRequest(server.port, { path: "/api/session-route?session=boom", headers: host });
    assert.equal(res.status, 500);
    assert.equal(res.body.includes("secret"), false);
    res = await rawRequest(server.port, { path: "/api/unknown", headers: host });
    assert.equal(res.status, 404);
    res = await rawRequest(server.port, { method: "HEAD", path: "/api/snapshot", headers: host });
    assert.equal(res.status, 200);
    assert.equal(res.body, "");
    res = await rawRequest(server.port, { method: "POST", path: "/api/ping", headers: host });
    assert.equal(res.status, 405);
    assert.equal(res.headers.allow, "GET, HEAD");
    res = await rawRequest(server.port, { method: "OPTIONS", path: "/api/ping", headers: host });
    assert.equal(res.status, 405);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  });
});

test("HTTP service rejects host, origin, credentials and request bodies", async () => {
  await withServer(fakeService, async (server) => {
    const host = { Host: `127.0.0.1:${server.port}` };
    const checks = [
      [{ Host: `127.0.0.1:${server.port}`, "X-Magpie-Host-Secret": "" }, 403],
      [{ Host: `127.0.0.1:${server.port}`, "X-Magpie-Host-Secret": "wrong-secret" }, 403],
      [{ ...host, Origin: "null" }, 403],
      [{ ...host, Origin: "http://evil.test" }, 403],
      [{ ...host, Origin: "http://127.0.0.1:1" }, 403],
      [{ Host: "evil.test:80" }, 403],
      [{ ...host, Cookie: "sid=secret" }, 400],
      [{ ...host, Authorization: "Bearer secret" }, 400],
      [{ ...host, "Proxy-Authorization": "Basic secret" }, 400],
      [{ ...host, "X-Magpie-Account": "raw-pin" }, 400],
      [{ ...host, "Content-Length": "1" }, 400],
    ];
    for (const [headers, status] of checks) {
      const res = await rawRequest(server.port, { path: "/api/ping", headers });
      assert.equal(res.status, status, JSON.stringify(headers));
    }
    const validOrigins = [`http://127.0.0.1:${server.port}`, `http://localhost:${server.port}`, `http://[::1]:${server.port}`];
    for (const origin of validOrigins) {
      const res = await rawRequest(server.port, { path: "/api/ping", headers: { ...host, Origin: origin } });
      assert.equal(res.status, 200, origin);
    }
  });
});

test("HTTP static UI applies strict CSP and only allows the bounded library allowlist", async () => {
  await withServer(fakeService, async (server) => {
    const host = { Host: `127.0.0.1:${server.port}` };
    let res = await rawRequest(server.port, { path: "/", headers: host });
    assert.equal(res.status, 200);
    assert.match(res.headers["content-security-policy"], /default-src 'none'/);
    assert.match(res.headers["content-security-policy"], new RegExp(`connect-src 'self' http://127\\.0\\.0\\.1:${server.port}(?:;|$)`));
    assert.doesNotMatch(res.headers["content-security-policy"], /http:\/\/127\.0\.0\.1:\*/);
    assert.match(res.headers["content-security-policy"], new RegExp(`style-src 'self' 'unsafe-inline' http://127\\.0\\.0\\.1:${server.port}`));
    assert.match(res.headers["content-type"], /text\/html/);
    const scripts = res.body.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.equal(scripts.length, 2);
    assert.match(scripts[0], /^<script src="\.\.\/bridge\.js"><\/script>$/);
    assert.match(scripts[1], /^<script type="module" src="\.\/app\.js"><\/script>$/);
    assert.equal(res.body.includes("href=\"./styles.css\""), true);
    res = await rawRequest(server.port, { path: "/app.js", headers: host });
    assert.equal(res.status, 200);
    // a sandboxed frame's module fetch is cross-origin: static files allow it
    assert.equal(res.headers["access-control-allow-origin"], "*");
    res = await rawRequest(server.port, { path: "/lib/magpie-page/service-client.js", headers: host });
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /text\/javascript/);
    res = await rawRequest(server.port, { path: "/lib/ui/view-model.js", headers: host });
    assert.equal(res.status, 200);
    assert.equal(res.headers["access-control-allow-origin"], "*");
    assert.match(res.headers["content-type"], /text\/javascript/);
    res = await rawRequest(server.port, { path: "/lib/server/http.js", headers: host });
    assert.equal(res.status, 404);
    res = await rawRequest(server.port, { path: "/lib/../package.json", headers: host });
    assert.equal(res.status, 404);
    res = await rawRequest(server.port, { path: "/package.json", headers: host });
    assert.equal(res.status, 404);
    res = await rawRequest(server.port, { path: "/%2e%2e/package.json", headers: host });
    assert.equal(res.status, 404);
    res = await rawRequest(server.port, { path: "/styles.css", headers: host });
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /text\/css/);
    res = await rawRequest(server.port, { path: "/icon.svg", headers: host });
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /image\/svg\+xml/);
  });
});

test("service requires the per-process host secret and stops cleanly", async () => {
  const server = createControlCenterServer({ port: 0, service: fakeService, serviceInfo: { name: "magpie-nest-manager", version: "9.9.9" }, hostSecret: TEST_SECRET });
  await server.start();
  try {
    assert.equal(server.running, true);
    const host = { Host: `127.0.0.1:${server.port}` };
    assert.equal((await rawRequest(server.port, { path: "/api/ping", headers: { ...host, "X-Magpie-Host-Secret": "" } })).status, 403);
    assert.equal((await rawRequest(server.port, { path: "/api/ping", headers: { ...host, "X-Magpie-Host-Secret": "wrong" } })).status, 403);
    assert.equal((await rawRequest(server.port, { path: "/api/ping", headers: host })).status, 200);
  } finally {
    await server.stop();
  }
  assert.equal(server.running, false);
});

function openSse(port, { path = "/api/events", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: "GET", path, headers: { Host: `127.0.0.1:${port}`, "X-Magpie-Host-Secret": TEST_SECRET, ...headers }, agent: false }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; if (body.includes("\n\n")) resolve({ res, req, body, close: () => req.destroy() }); });
      res.on("end", () => resolve({ res, req, body, close: () => {} }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("HTTP service exposes a read-only SSE stream with heartbeat and clean shutdown", async () => {
  const server = createControlCenterServer({ port: 0, service: fakeService, serviceInfo: { name: "magpie-nest-manager", version: "9.9.9" }, hostSecret: TEST_SECRET });
  await server.start();
  const host = { Host: `127.0.0.1:${server.port}` };
  const bad = await rawRequest(server.port, { path: "/api/events?x=1", headers: host });
  assert.equal(bad.status, 400);
  const headRes = await rawRequest(server.port, { method: "HEAD", path: "/api/events", headers: host });
  assert.equal(headRes.status, 405);
  const stream = await openSse(server.port);
  assert.equal(stream.res.statusCode, 200);
  assert.match(stream.res.headers["content-type"], /text\/event-stream/);
  assert.equal(stream.res.headers["cache-control"], "no-cache");
  assert.equal(stream.res.headers["x-content-type-options"], "nosniff");
  assert.match(stream.body, /^retry: 5000\nevent: ready\ndata: \{[^\n]+\}\n\n/);
  const ready = JSON.parse(stream.body.split("data: ")[1].split("\n")[0]);
  assert.equal(ready.service, "magpie-nest-manager");
  assert.equal(JSON.stringify(ready).includes("secret"), false);
  await server.stop();
  stream.close();
  assert.equal(server.running, false);
});
