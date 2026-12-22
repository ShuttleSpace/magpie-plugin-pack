import test from "node:test";
import assert from "node:assert/strict";
import { createMagpieClient, normalizeGatewayAddress, UpstreamError } from "../src/server/upstream.js";
import { createControlCenterService } from "../src/server/service.js";
import { FIXTURES } from "../src/magpie/fixtures/stage0.js";

test("gateway address normalization accepts loopback and refuses non-loopback or credentialed origins", () => {
  assert.equal(normalizeGatewayAddress("127.0.0.1:3425"), "http://127.0.0.1:3425");
  assert.equal(normalizeGatewayAddress("0.0.0.0:3425"), "http://127.0.0.1:3425");
  assert.equal(normalizeGatewayAddress("http://localhost:3425"), "http://localhost:3425");
  for (const raw of ["http://evil.test:3425", "http://user:pass@127.0.0.1:3425", "http://127.0.0.1:3425/path", "not a url"]) {
    assert.throws(() => normalizeGatewayAddress(raw), UpstreamError);
  }
});

test("upstream client accepts nested Magpie API paths and rejects traversal or credential-shaped paths", async () => {
  const seen = [];
  const client = createMagpieClient({
    address: "127.0.0.1:3495",
    fetchImpl: async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const okPath = "/v1/magpie/accounts?models=1";
  assert.deepEqual(await client.getJson(okPath), { ok: true });
  assert.equal(seen[0].url, `http://127.0.0.1:3495${okPath}`);
  assert.equal(seen[0].init.method, "GET");
  assert.equal(seen[0].init.credentials, "omit");
  assert.equal(seen[0].init.redirect, "error");
  assert.deepEqual(seen[0].init.headers, { accept: "application/json" });
  for (const bad of ["/v1/magpie/../accounts", "/v1//magpie/accounts", "https://evil.test/v1/x", "/api/x#frag", "api/x", "/v1/x y", null]) {
    await assert.rejects(() => client.getJson(bad), UpstreamError);
  }
});

test("service snapshot uses real nested Magpie paths and returns only public account and quota records", async () => {
  const urls = [];
  const payloads = {
    "/api/hello": FIXTURES.hello,
    "/v1/models": FIXTURES.models.full,
    "/v1/magpie/accounts?models=1": FIXTURES.accounts.summary,
    "/v1/magpie/quotas?kept=1": FIXTURES.quotas,
  };
  const fetchImpl = async (url) => {
    urls.push(url);
    const base = "http://127.0.0.1:3495";
    const key = url.startsWith(base) ? url.slice(base.length) : "";
    if (key === "/v1/magpie/route?session=sess-one") {
      return new Response(JSON.stringify({ route: null, seq: 0, session: "sess-one" }), { status: 200 });
    }
    assert.ok(Object.hasOwn(payloads, key), `unexpected URL ${url}`);
    return new Response(JSON.stringify(payloads[key]), { status: 200, headers: { "content-type": "application/json" } });
  };
  const service = createControlCenterService({ address: "127.0.0.1:3495", fetchImpl, now: () => new Date("2026-12-20T00:00:00Z") });
  const snapshot = await service.snapshot();
  for (const name of ["hello", "models", "accounts", "quotas"]) {
    assert.equal(snapshot.sources[name].status, "fresh", `${name}: ${snapshot.sources[name].error}`);
  }
  assert.equal(urls.includes("http://127.0.0.1:3495/v1/magpie/accounts?models=1"), true);
  assert.equal(urls.includes("http://127.0.0.1:3495/v1/magpie/quotas?kept=1"), true);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("fixture-provider/"), false, "canonical pins must not leave the server");
  const accounts = snapshot.sources.accounts.data.accounts;
  assert.equal(accounts.length, 3);
  for (const account of accounts) assert.match(account.accountRef, /^acct_[A-Za-z0-9_-]+$/);
  assert.equal(accounts[1].enabled, false);
  assert.equal(accounts[2].on, null);
  assert.equal(accounts[2].enabled, null);
  assert.equal(snapshot.sources.quotas.data.quotas.length, FIXTURES.quotas.data.length);
  const route = await service.sessionRoute("sess-one");
  assert.equal(route.status, "fresh");
  assert.equal(route.data.session, "sess-one");
});
