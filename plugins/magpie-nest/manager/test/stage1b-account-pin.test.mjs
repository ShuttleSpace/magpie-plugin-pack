import test from "node:test";
import assert from "node:assert/strict";
import { AccountPinResolver, ChatGateway, FIXTURES, ERROR_CODES } from "../src/index.js";

function rosterWith(accounts) {
  return { object: "list", data: accounts };
}

function baseAccounts() {
  return FIXTURES.accounts.summary.data.map((row) => ({ ...row, models: [...row.models] }));
}

test("opaque accountRef hides canonical pins and listAccounts returns no pins", async () => {
  const resolver = new AccountPinResolver({
    loadRoster: async () => FIXTURES.accounts.summary,
    modelsMode: "summary",
  });
  const accounts = await resolver.listAccounts();
  const first = accounts[0];
  assert.match(first.accountRef, /^acct_[A-Za-z0-9_-]{16,}$/);
  assert.equal(first.accountRef.includes("fixture-provider"), false);
  assert.equal(JSON.stringify(accounts).includes("fixture-provider/acct-one"), false);
  const resolution = await resolver.resolve({ accountRef: first.accountRef, model: "fixture/alpha-1" });
  assert.equal(resolution.ok, true);
  assert.equal(resolution.canonicalPin, "fixture-provider/acct-one");
});

test("resolver refreshes roster each call and rejects stale mappings", async () => {
  const accounts = baseAccounts();
  let loads = 0;
  const resolver = new AccountPinResolver({
    loadRoster: async () => { loads += 1; return rosterWith(accounts); },
    modelsMode: "summary",
  });
  const { accountRef } = (await resolver.listAccounts())[0];
  const before = await resolver.resolve({ accountRef, model: "fixture/alpha-1" });
  assert.equal(before.ok, true);
  accounts[0].on = false; // server-side change after first resolution
  const after = await resolver.resolve({ accountRef, model: "fixture/alpha-1" });
  assert.equal(after.ok, false);
  assert.equal(after.code, ERROR_CODES.ACCOUNT_DISABLED);
  assert.equal(after.zeroOutbound, true);
  assert.equal(loads, 3, "each listAccounts/resolve performs a fresh roster fetch");
});

test("resolver refuses disabled, not-enabled, unknown and model-mismatched accounts", async () => {
  const resolver = new AccountPinResolver({
    loadRoster: async () => FIXTURES.accounts.summary,
    modelsMode: "summary",
  });
  const accounts = await resolver.listAccounts();
  const [enabled, off, missingOn] = accounts;
  const offResult = await resolver.resolve({ accountRef: off.accountRef, model: "fixture/alpha-1" });
  assert.equal(offResult.ok, false);
  assert.equal(offResult.code, ERROR_CODES.ACCOUNT_DISABLED);
  const missingOnResult = await resolver.resolve({ accountRef: missingOn.accountRef, model: "fixture/alpha-1" });
  assert.equal(missingOnResult.code, ERROR_CODES.ACCOUNT_NOT_ENABLED);
  const unknown = await resolver.resolve({ accountRef: "acct_" + "0".repeat(32), model: "fixture/alpha-1" });
  assert.equal(unknown.code, ERROR_CODES.ACCOUNT_UNKNOWN);
  const mismatch = await resolver.resolve({ accountRef: enabled.accountRef, model: "fixture/gamma-1" });
  assert.equal(mismatch.code, ERROR_CODES.MODEL_MISMATCH);
  const caseMismatch = await resolver.resolve({ accountRef: enabled.accountRef, model: "FIXTURE/ALPHA-1" });
  assert.equal(caseMismatch.code, ERROR_CODES.MODEL_MISMATCH);
  const wildcard = await resolver.resolve({ accountRef: enabled.accountRef, model: "*" });
  assert.equal(wildcard.code, ERROR_CODES.MODEL_MISMATCH);
  const noModel = await resolver.resolve({ accountRef: enabled.accountRef, model: "" });
  assert.equal(noModel.code, ERROR_CODES.MODEL_COMPATIBILITY_UNKNOWN);
});

test("roster unavailable or malformed fails closed with no fallback", async () => {
  let mode = "ok";
  const resolver = new AccountPinResolver({
    loadRoster: async () => {
      if (mode === "ok") return FIXTURES.accounts.summary;
      if (mode === "down") throw new Error("ECONNREFUSED");
      return { object: "list", data: "not-an-array" };
    },
    modelsMode: "summary",
  });
  const { accountRef } = (await resolver.listAccounts())[0];
  mode = "down";
  const down = await resolver.resolve({ accountRef, model: "fixture/alpha-1" });
  assert.equal(down.code, ERROR_CODES.ROSTER_UNAVAILABLE);
  mode = "malformed";
  const bad = await resolver.resolve({ accountRef, model: "fixture/alpha-1" });
  assert.equal(bad.code, ERROR_CODES.ROSTER_MALFORMED);
});

test("gateway sends canonical pin only when pinned and omits header in auto mode", async () => {
  const calls = [];
  const resolver = new AccountPinResolver({
    loadRoster: async () => FIXTURES.accounts.summary,
    modelsMode: "summary",
  });
  const gateway = new ChatGateway({
    resolver,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response("ok", { status: 200 }); },
  });
  const { accountRef } = (await resolver.listAccounts())[0];
  const auto = await gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "fixture/alpha-1", body: { messages: [] } });
  assert.equal(auto.pinned, false);
  assert.equal(calls[0].init.headers["X-Magpie-Account"], undefined);
  assert.equal(Object.keys(calls[0].init.headers).some((h) => h.toLowerCase() === "x-magpie-account"), false);
  const pinned = await gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "fixture/alpha-1", accountRef, body: { messages: [] } });
  assert.equal(pinned.pinned, true);
  assert.equal(calls[1].init.headers["X-Magpie-Account"], "fixture-provider/acct-one");
});

test("ineligible pins make zero chat outbound calls and caller pin headers are rejected", async () => {
  let fetches = 0;
  const resolver = new AccountPinResolver({
    loadRoster: async () => FIXTURES.accounts.summary,
    modelsMode: "summary",
  });
  const gateway = new ChatGateway({ resolver, fetchImpl: async () => { fetches += 1; return new Response("ok"); } });
  const accounts = await resolver.listAccounts();
  const disabled = accounts[1];
  await assert.rejects(
    gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "fixture/alpha-1", accountRef: disabled.accountRef }),
    (e) => e.code === ERROR_CODES.ACCOUNT_DISABLED,
  );
  await assert.rejects(
    gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "unknown-model", accountRef: accounts[0].accountRef }),
    (e) => e.code === ERROR_CODES.MODEL_MISMATCH,
  );
  await assert.rejects(
    gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "fixture/alpha-1", headers: { "x-magpie-account": "evil/pin" } }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT,
  );
  assert.equal(fetches, 0, "no outbound chat request for ineligible pins or raw pin headers");
});

test("pinned 403/404/429 never retry or fall back, and network failure is indeterminate", async () => {
  for (const status of [403, 404, 429]) {
    let fetches = 0;
    const resolver = new AccountPinResolver({ loadRoster: async () => FIXTURES.accounts.summary, modelsMode: "summary" });
    const gateway = new ChatGateway({
      resolver,
      fetchImpl: async () => { fetches += 1; return new Response("upstream failure", { status }); },
    });
    const { accountRef } = (await resolver.listAccounts())[0];
    await assert.rejects(
      gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "fixture/alpha-1", accountRef }),
      (e) => e.code === ERROR_CODES.PINNED_REQUEST_FAILED && e.status === status && e.retryable === false && e.indeterminate === false,
    );
    assert.equal(fetches, 1, `status ${status} makes exactly one pinned attempt`);
  }
  let networkFetches = 0;
  const resolver = new AccountPinResolver({ loadRoster: async () => FIXTURES.accounts.summary, modelsMode: "summary" });
  const gateway = new ChatGateway({ resolver, fetchImpl: async () => { networkFetches += 1; throw new TypeError("socket hang up"); } });
  const { accountRef } = (await resolver.listAccounts())[0];
  await assert.rejects(
    gateway.requestChat({ url: "http://127.0.0.1:3425/v1/chat/completions", model: "fixture/alpha-1", accountRef }),
    (e) => e.code === ERROR_CODES.PINNED_REQUEST_FAILED && e.indeterminate === true && e.retryable === false,
  );
  assert.equal(networkFetches, 1);
});

test("resolver accepts a provider-qualified model only for the pinned account's own provider", async () => {
  const resolver = new AccountPinResolver({
    loadRoster: async () => FIXTURES.accounts.summary,
    modelsMode: "summary",
  });
  const accounts = await resolver.listAccounts();
  const enabled = accounts.find((account) => account.enabled === true);
  const raw = enabled.models.models[0].id;
  const sameProvider = await resolver.resolve({ accountRef: enabled.accountRef, model: `${enabled.provider}/${raw}` });
  assert.equal(sameProvider.ok, true);
  const otherProvider = await resolver.resolve({ accountRef: enabled.accountRef, model: `nest-chatgpt-web/${raw}` });
  assert.equal(otherProvider.code, ERROR_CODES.MODEL_MISMATCH);
});
