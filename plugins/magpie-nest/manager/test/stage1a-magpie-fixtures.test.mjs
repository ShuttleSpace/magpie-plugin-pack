import test from "node:test";
import assert from "node:assert/strict";
import {
  FIXTURES, parseHello, parseModels, parseAccounts, toPublicAccounts,
  parseQuotas, toPublicQuotas, parseRoute, readCanonicalPin, assertQuotaReadFreshness,
  ERROR_CODES,
} from "../src/index.js";

test("hello fixture parses exactly name/version and rejects missing fields", () => {
  assert.deepEqual(parseHello(FIXTURES.hello), { name: "magpie", version: "0.1.6758" });
  assert.throws(() => parseHello({ name: "magpie" }), (e) => e.code === ERROR_CODES.ROSTER_MALFORMED);
});

test("summary model ids never become full objects and full mode rejects bare ids", () => {
  const summary = parseModels(FIXTURES.models.summary, { mode: "summary" });
  assert.deepEqual(summary.models[0], { kind: "summary", id: "fixture/alpha-1" });
  assert.throws(() => parseModels(FIXTURES.models.summary, { mode: "full" }), (e) => e.code === ERROR_CODES.ROSTER_MALFORMED);
  const full = parseModels(FIXTURES.models.full, { mode: "full" });
  assert.equal(full.models[0].kind, "full");
  assert.equal(full.models[0].displayName, "Fixture Alpha 1");
  assert.equal(full.models[0].contextWindow, 128_000);
  assert.throws(() => parseModels(FIXTURES.models.full, { mode: "summary" }), (e) => e.code === ERROR_CODES.ROSTER_MALFORMED);
});

test("account parsing keeps missing status fields unknown and maps on only to enabled", () => {
  const parsed = parseAccounts(FIXTURES.accounts.summary, { modelsMode: "summary" });
  const [on, off, missingOn] = parsed.accounts;
  assert.equal(on.enabled, true);
  assert.equal(off.enabled, false);
  assert.equal(missingOn.enabled, null);
  for (const account of parsed.accounts) {
    assert.deepEqual(account.auth, { status: "unknown" });
    assert.equal(account.valid, null);
    assert.equal(account.expired, null);
    assert.equal(account.status, "unknown");
  }
  assert.equal(readCanonicalPin(on), "fixture-provider/acct-one");
  const publicJson = JSON.stringify(toPublicAccounts(parsed));
  assert.equal(publicJson.includes("fixture-provider/acct-one"), false);
  assert.equal(publicJson.includes("\"pin\""), false);
  // Symbol-backed pin cannot leak via spread/JSON.
  assert.equal(Object.keys(on).includes("pin"), false);
  assert.equal(JSON.stringify(on).includes("fixture-provider/acct-one"), false);
});

test("account full models parse as full objects and malformed accounts fail closed", () => {
  const parsed = parseAccounts(FIXTURES.accounts.full, { modelsMode: "full" });
  assert.equal(parsed.accounts[0].models.mode, "full");
  assert.equal(parsed.accounts[0].models.models[0].displayName, "Fixture Alpha 1");
  assert.throws(() => parseAccounts({ object: "list", data: [{ id: "x" }] }), (e) => e.code === ERROR_CODES.ROSTER_MALFORMED);
});

test("quota rows preserve errors and independent windows, and never substitute lastServedAt for readAt", () => {
  const parsed = parseQuotas(FIXTURES.quotas);
  const [ok, errored, invalidReadAt] = parsed.quotas;
  assert.equal(ok.readAt, "2026-12-19T10:00:00.000Z");
  assert.equal(ok.lastServedAt, "2026-12-19T11:30:00.000Z");
  assert.equal(ok.windows.length, 2);
  assert.equal(errored.error, "upstream quota timeout");
  assert.equal(errored.status, "error");
  assert.equal(errored.windows.length, 1, "windows stay available alongside the quota error");
  assert.equal(invalidReadAt.readAt, null);
  assert.equal(invalidReadAt.status, "unknown");
  assert.equal(invalidReadAt.lastServedAt, "2026-12-19T12:00:00.000Z");
  assert.equal(assertQuotaReadFreshness(invalidReadAt, Date.now()).known, false);
  assert.equal(JSON.stringify(toPublicQuotas(parsed)).includes("\"pin\""), false);
});

test("route parsing preserves null route and removes secret-keyed fields defensively", () => {
  assert.deepEqual(parseRoute(FIXTURES.route.sessions.unrouted), {
    session: "stage-fixture-none", seq: 0, route: null,
  });
  const routed = parseRoute({ ...FIXTURES.route.sessions.routed, route: { provider: "p", pin: "p/secret", nested: { token: "t", ok: 1 } } });
  assert.equal(JSON.stringify(routed).includes("secret"), false);
  assert.equal(JSON.stringify(routed).includes("\"pin\""), false);
  assert.equal(routed.route.nested.ok, 1);
  assert.throws(() => parseRoute({ session: "s", seq: -1, route: null }), (e) => e.code === ERROR_CODES.ROSTER_MALFORMED);
});
