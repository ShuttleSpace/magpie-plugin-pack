import test from "node:test";
import assert from "node:assert/strict";
import {
  DATA_STATUSES, DATA_SOURCE_INTERFACES, createDataResult, assertDataSource,
  normalizeChatAccountMode, isFreshDataResult, FIXTURES, parseAccounts, parseQuotas,
} from "../src/index.js";

test("Stage 1 data result statuses preserve provenance and staleness", () => {
  assert.deepEqual(DATA_STATUSES, ["fresh", "stale", "unknown", "unavailable"]);
  const fresh = createDataResult({ status: "fresh", data: [{ id: "p1" }], observedAt: new Date().toISOString(), source: "test" });
  assert.equal(isFreshDataResult(fresh), true);
  assert.equal(fresh.source, "test");
  const stale = createDataResult({ status: "stale", data: [], observedAt: "2026-01-01T00:00:00Z" });
  assert.equal(isFreshDataResult(stale), false);
  assert.equal(stale.status, "stale");
  assert.ok(stale.observedAt);
  const unknown = createDataResult({ status: "unknown" });
  assert.equal(unknown.data, null);
  const unavailable = createDataResult({ status: "unavailable", error: "upstream down" });
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.error, "upstream down");
});

test("Stage 1 data result rejects malformed status payloads", () => {
  assert.throws(() => createDataResult({ status: "bogus" }), /unknown data status/);
  assert.throws(() => createDataResult({ status: "fresh" }), /fresh data result requires data/);
  assert.throws(() => createDataResult({ status: "stale", data: [] }), /stale data result requires data and observedAt/);
  assert.throws(() => createDataResult({ status: "stale", observedAt: "nope" }), /stale data result requires data and observedAt/);
  assert.throws(() => createDataResult({ status: "unavailable", error: "" }), /unavailable data result requires null data and an error/);
});

test("Stage 1 data source interfaces are explicit and checkable", () => {
  assert.deepEqual(DATA_SOURCE_INTERFACES, {
    ProviderCatalogSource: ["listProviders"],
    AccountSource: ["listAccounts"],
    ModelCatalogSource: ["listModels"],
    QuotaSource: ["readQuotas"],
    ChatGatewayClient: ["requestChat"],
  });
  for (const [name, methods] of Object.entries(DATA_SOURCE_INTERFACES)) {
    const implementation = Object.fromEntries(methods.map((method) => [method, () => null]));
    assert.equal(assertDataSource(implementation, name), implementation);
    assert.throws(() => assertDataSource({}, name), new RegExp(`${name}\\.${methods[0]}`));
  }
  assert.throws(() => assertDataSource({}, "Missing"), /unknown data source/);
  assert.throws(() => assertDataSource(null, "QuotaSource"), /must be an object/);
});

test("Stage 1 chat account mode only carries opaque references in pinned mode", () => {
  assert.deepEqual(normalizeChatAccountMode({}), { mode: "auto", accountRef: null });
  assert.deepEqual(normalizeChatAccountMode({ mode: "auto" }), { mode: "auto", accountRef: null });
  assert.deepEqual(normalizeChatAccountMode({ mode: "pinned", accountRef: "acct_ref_1" }), { mode: "pinned", accountRef: "acct_ref_1" });
  assert.deepEqual(normalizeChatAccountMode({ accountRef: "acct_ref_1" }), { mode: "pinned", accountRef: "acct_ref_1" });
  assert.throws(() => normalizeChatAccountMode({ mode: "auto", accountRef: "acct_ref_1" }), /auto mode must not carry/);
  assert.throws(() => normalizeChatAccountMode({ mode: "pinned" }), /pinned mode requires/);
  assert.throws(() => normalizeChatAccountMode({ mode: "manual" }), /account mode must be/);
});

test("Stage 1 counts reflect returned rows rather than a hard-coded provider cap", () => {
  const parsedAccounts = parseAccounts(FIXTURES.accounts.summary, { modelsMode: "summary" });
  assert.equal(parsedAccounts.accounts.length, FIXTURES.accounts.summary.data.length);
  assert.notEqual(parsedAccounts.accounts.length, FIXTURES.models.summary.data.length);
  const parsedQuotas = parseQuotas(FIXTURES.quotas);
  assert.equal(parsedQuotas.quotas.length, FIXTURES.quotas.data.length);
});
