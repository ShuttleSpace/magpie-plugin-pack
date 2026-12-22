import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTH_UNKNOWN, ENGINE_NAMES, REFRESH_CHOICES, buildProvidersView, buildOverview,
  buildRuntimeView, describeEnabled, describeModels, describeQuotaRow, describeResult,
  formatTimestamp, sanitizeActivityMessage, appendActivity, sanitizePreferences,
  parseBootContext, PREF_STORAGE_KEY,
} from "../src/ui/view-model.js";
import { FIXTURES, parseAccounts, parseQuotas, toPublicAccounts, toPublicQuotas } from "../src/index.js";

const NOW = Date.parse("2026-12-19T10:30:00.000Z");
const accountsParsed = parseAccounts(FIXTURES.accounts.summary, { modelsMode: "summary" });
const accounts = toPublicAccounts(accountsParsed).map((row, i) => ({ ...row, accountRef: `acct_ref_${i}` }));
const quotas = toPublicQuotas(parseQuotas(FIXTURES.quotas));
const freshAccounts = { status: "fresh", data: { accounts }, observedAt: "2026-12-19T10:25:00.000Z", source: "fixture", error: null };
const freshQuotas = { status: "fresh", data: { quotas }, observedAt: "2026-12-19T10:25:00.000Z", source: "fixture", error: null };
const freshModels = {
  status: "fresh", data: { models: [{ id: "fixture/alpha-1", displayName: "Fixture Alpha 1" }, { id: "fixture/beta-1", displayName: "Fixture Beta 1" }] },
  observedAt: "2026-12-19T10:25:00.000Z", source: "fixture", error: null,
};

test("view model maps only explicit on booleans to Enabled and never claims vendor authentication", () => {
  assert.equal(describeEnabled({ on: true }).state, "enabled");
  assert.equal(describeEnabled({ on: false }).state, "disabled");
  assert.equal(describeEnabled({}).state, "unknown");
  assert.equal(describeEnabled({ on: "true" }).state, "unknown");
  assert.deepEqual(describeEnabled({ on: true }).detail.includes("not vendor-authenticated"), true);
  const view = buildProvidersView({ accountsResult: freshAccounts, modelsResult: freshModels, quotasResult: freshQuotas, nowMs: NOW });
  assert.equal(view.accounts.length, 3);
  assert.deepEqual(view.accounts.map((a) => a.enabled.state), ["enabled", "disabled", "unknown"]);
  for (const account of view.accounts) assert.deepEqual(account.authentication, AUTH_UNKNOWN);
  assert.equal(view.accounts.every((a) => a.accountRef.startsWith("acct_ref_")), true);
  assert.equal(JSON.stringify(view).includes("fixture-provider/acct-one"), false);
});

test("visible models, missing models and unknown/disabled status remain distinct", () => {
  assert.equal(describeModels({ models: null }).state, "unknown");
  assert.equal(describeModels({ models: [] }).state, "none");
  assert.equal(describeModels({ models: [{ id: "m1" }, { id: "m2" }] }).state, "listed");
  assert.equal(describeModels({ models: [{ id: "m1" }] }).count, 1);
  const noOn = { ...freshAccounts, data: { accounts: [{ ...accounts[0], on: undefined, models: null }] } };
  const view = buildProvidersView({ accountsResult: noOn, quotasResult: freshQuotas, nowMs: NOW });
  assert.equal(view.accounts[0].enabled.state, "unknown");
  assert.equal(view.accounts[0].models.state, "unknown");
  assert.equal(describeResult({ status: "fresh", data: {}, observedAt: "not-a-time" }).observedAtText, "Unknown time");
  assert.equal(formatTimestamp("2026-12-19T10:00:00Z"), "2026-12-19 10:00:00 UTC");
  assert.equal(formatTimestamp("bad"), "Unknown time");
});

test("quota snapshots keep windows independent, surface errors, and validate readAt", () => {
  const ok = describeQuotaRow(quotas[0], NOW);
  assert.equal(ok.status, "cached-snapshot");
  assert.equal(ok.windows.length, 2);
  assert.deepEqual(ok.windows.map((w) => w.name), ["5h", "week"]);
  assert.equal(ok.readAtText, "2026-12-19 10:00:00 UTC");
  assert.equal(ok.lastServedText, "2026-12-19 11:30:00 UTC");
  const errorRow = describeQuotaRow(quotas[1], NOW);
  assert.equal(errorRow.status, "error");
  assert.equal(errorRow.windows.length, 1);
  assert.equal(errorRow.windows[0].display.includes("limit 50"), true);
  const invalid = describeQuotaRow({ ...quotas[2], readAt: "not-a-date", status: "unknown" }, NOW);
  assert.equal(invalid.status, "invalid-read-at");
  assert.equal(invalid.readAtText, "Unknown time");
  const unknown = describeQuotaRow({ provider: "p", windows: [] }, NOW);
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.lastServedText, "Unknown time");
  const rowError = describeQuotaRow({ provider: "p", readAt: "2026-12-19T10:00:00Z", error: "quota failed", windows: [] }, NOW);
  assert.equal(rowError.status, "error");
  assert.equal(rowError.error, "quota failed");
});

test("provider view search, filters and error statuses never fabricate data", () => {
  const enabled = buildProvidersView({ accountsResult: freshAccounts, modelsResult: freshModels, quotasResult: freshQuotas, filter: "enabled", nowMs: NOW });
  assert.equal(enabled.accounts.length, 1);
  assert.equal(enabled.accounts[0].enabled.state, "enabled");
  const disabled = buildProvidersView({ accountsResult: freshAccounts, filter: "disabled", nowMs: NOW });
  assert.equal(disabled.accounts.length, 1);
  const searched = buildProvidersView({ accountsResult: freshAccounts, search: "beta-1", nowMs: NOW });
  assert.equal(searched.accounts.length, 3);
  const none = buildProvidersView({ accountsResult: freshAccounts, search: "no-such-model", nowMs: NOW });
  assert.equal(none.accounts.length, 0);
  assert.equal(none.totalAccounts, 3);
  const unavailable = buildProvidersView({ accountsResult: { status: "unavailable", data: null, error: "upstream down" }, nowMs: NOW });
  assert.equal(unavailable.accounts.length, 0);
  assert.equal(unavailable.accountsStatus.label, "Unavailable");
  assert.deepEqual(unavailable.errors, ["upstream down"]);
  const stale = buildProvidersView({ accountsResult: { status: "stale", data: { accounts }, observedAt: "2026-12-19T10:00:00Z", error: "gateway timeout" }, nowMs: NOW });
  assert.equal(stale.accounts.length, 3);
  assert.equal(stale.accountsStatus.label, "Stale");
  assert.equal(stale.accounts[0].source.ageText, "30m ago");
});

test("overview reports reachability, counts, unknown states and known errors only", () => {
  const snapshot = {
    generatedAt: "2026-12-19T10:30:00.000Z",
    sources: {
      hello: { status: "fresh", data: { name: "magpie", version: "0.1.6758" }, observedAt: "2026-12-19T10:25:00Z", error: null },
      models: freshModels,
      accounts: freshAccounts,
      quotas: { ...freshQuotas, data: { quotas: [...quotas, { ...quotas[1], name: "Another", error: "quota warning" }] } },
    },
  };
  const overview = buildOverview(snapshot, NOW);
  assert.equal(overview.reachability.label, "Reachable");
  assert.match(overview.reachability.detail, /does not mean vendor accounts are authenticated/);
  assert.equal(overview.sources.providerCount, 1);
  assert.equal(overview.sources.accountsCount, 3);
  assert.equal(overview.sources.enabledCount, 1);
  assert.equal(overview.sources.disabledCount, 1);
  assert.equal(overview.sources.unknownCount, 1);
  assert.equal(overview.sources.quotaRowsCount, 4);
  assert.equal(overview.generatedAtText, "2026-12-19 10:30:00 UTC");
  assert.ok(overview.errors.some((e) => e.includes("quota warning")));
  const unavailable = buildOverview({ generatedAt: "bad", sources: { hello: { status: "unavailable", error: "down" }, models: { status: "unavailable" }, accounts: { status: "unavailable" }, quotas: { status: "unavailable" } } }, NOW);
  assert.equal(unavailable.reachability.label, "Unavailable");
  assert.equal(unavailable.sources.accountsCount, 0);
  assert.equal(unavailable.generatedAtText, "Unknown time");
  const stale = buildOverview({ generatedAt: "2026-12-19T10:30:00Z", sources: { hello: { status: "stale", data: {}, observedAt: "2026-12-19T10:00:00Z", error: "timeout" }, models: { status: "unavailable" }, accounts: { status: "unavailable" }, quotas: { status: "unavailable" } } }, NOW);
  assert.equal(stale.reachability.label, "Stale — last known reachable");
});

test("runtime inventory lists every Stage 4/5 engine as unknown and unverified", () => {
  const runtime = buildRuntimeView({ browserRuntime: { enabled: false, engines: { "chrome-for-testing": { enabled: true } } } });
  assert.equal(runtime.engines.length, 5);
  assert.deepEqual(runtime.engines.map((e) => e.id), ["playwright-chromium", "chrome-for-testing", "system-chrome", "lightpanda", "obscura"]);
  assert.equal(runtime.engines.every((e) => e.installation === "Unknown" && e.verification === "Unverified"), true);
  assert.equal(runtime.engines[1].configured, "Enabled in configuration");
  assert.equal(runtime.engines[0].configured, "Disabled in configuration");
  assert.equal(runtime.runtimeConfigured, false);
  assert.equal(ENGINE_NAMES["playwright-chromium"], "Playwright Chromium");
  assert.match(runtime.note, /not available in Stage 2/);
});

test("activity redaction removes credentials and bounded preferences reject unsafe fields", () => {
  const message = sanitizeActivityMessage("GET /v1/magpie/accounts?pin=abc123 failed; Authorization: Bearer xyz.abc_1 Cookie: sid=1 token: tok_123 0123456789abcdef0123456789abcdef");
  assert.equal(message.includes("abc123"), false);
  assert.equal(message.includes("xyz.abc_1"), false);
  assert.equal(message.includes("sid=1"), false);
  assert.equal(message.includes("tok_123"), false);
  assert.equal(message.includes("0123456789abcdef0123456789abcdef"), false);
  assert.match(message, /\[redacted\]/);
  assert.equal(sanitizeActivityMessage("x".repeat(500)).length, 301);
  const list = appendActivity([], { at: "2026-12-19T10:00:00Z", level: "error", kind: "refresh", message: "token: secret" });
  assert.equal(list.length, 1);
  assert.equal(list[0].message.includes("secret"), false);
  assert.equal(JSON.stringify(list).includes("secret"), false);
  assert.equal(appendActivity(list, { at: "bad", level: "unknown", kind: "x", message: "ok" })[1].level, "info");
  assert.equal(appendActivity(Array.from({ length: 5 }, (_, i) => ({ at: "2026-12-19T10:00:00Z", level: "info", kind: String(i), message: "m" })), { at: "2026-12-19T10:00:00Z", level: "info", kind: "new", message: "m" }, 3).length, 3);
  const prefs = sanitizePreferences({ theme: "dark", refreshMs: REFRESH_CHOICES[1], compact: true, token: "leak", cookie: "leak", refreshInterval: 1 });
  assert.deepEqual(prefs, { theme: "dark", refreshMs: 30000, compact: true });
  assert.equal(Object.keys(prefs).some((k) => /token|cookie|secret|pin/i.test(k)), false);
  assert.equal(sanitizePreferences({ theme: "neon", refreshMs: 1, compact: "yes" }).theme, "system");
  assert.equal(PREF_STORAGE_KEY.length > 0, true);
});

test("boot context hash parser accepts only bounded public metadata", () => {
  const payload = Buffer.from(JSON.stringify({ theme: "dark", providers: [{ id: "p1", name: "Provider One" }, { id: "p1", name: "Dup" }, { id: "p2" }] })).toString("base64url");
  const parsed = parseBootContext(`#boot=${payload}`);
  assert.equal(parsed.theme, "dark");
  assert.deepEqual(parsed.providers, [{ id: "p1", name: "Provider One" }, { id: "p2", name: "p2" }]);
  assert.deepEqual(parseBootContext(""), { theme: null, providers: [] });
  assert.deepEqual(parseBootContext("#boot=not base64!"), { theme: null, providers: [] });
  assert.deepEqual(parseBootContext("#x=1&boot=" + "a".repeat(70000)), { theme: null, providers: [] });
  assert.deepEqual(parseBootContext(`#boot=${Buffer.from("not json").toString("base64url")}`), { theme: null, providers: [] });
  assert.deepEqual(parseBootContext(`#boot=${Buffer.from(JSON.stringify({ theme: "neon", providers: "bad", token: "secret" })).toString("base64url")}`), { theme: null, providers: [] });
});

test("provider catalogue seeds all Nest channels and excludes providers outside the catalogue", () => {
  const catalogue = [
    { id: "nest-chatgpt-web", name: "鹊巢 · ChatGPT 网页版" },
    { id: "nest-deepseek-web", name: "鹊巢 · DeepSeek 网页版" },
  ];
  const accountsData = [
    { ...accounts[0], provider: "nest-chatgpt-web", providerName: "鹊巢 · ChatGPT 网页版", accountRef: "acct_a" },
    { ...accounts[1], provider: "other-provider", providerName: "Other", accountRef: "acct_b" },
  ];
  const view = buildProvidersView({
    accountsResult: { ...freshAccounts, data: { accounts: accountsData } },
    providerCatalogue: catalogue,
    nowMs: NOW,
  });
  assert.deepEqual(view.providers.map((p) => p.id).sort(), ["nest-chatgpt-web", "nest-deepseek-web"]);
  assert.equal(view.accounts.length, 1);
  assert.equal(view.providers.find((p) => p.id === "nest-deepseek-web").accounts.length, 0);
});
