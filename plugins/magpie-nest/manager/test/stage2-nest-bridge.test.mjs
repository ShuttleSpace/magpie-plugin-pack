import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createNestBridge } from "../src/ui/nest-bridge.js";
import { FIXTURES, parseAccounts, parseQuotas, toPublicAccounts, toPublicQuotas } from "../src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOW = Date.parse("2026-12-20T12:00:00.000Z");
const OBSERVED = "2026-12-20T11:55:00.000Z";

function makeSnapshot() {
  const accounts = toPublicAccounts(parseAccounts(FIXTURES.accounts.summary, { modelsMode: "summary" }))
    .map((account, index) => ({ ...account, accountRef: `acct_ref_${index}` }));
  const quotas = toPublicQuotas(parseQuotas(FIXTURES.quotas));
  const models = [
    { kind: "summary", id: "fixture/alpha-1", displayName: "Fixture Alpha 1" },
    { kind: "summary", id: "fixture/beta-1", displayName: "Fixture Beta 1" },
  ];
  const fresh = (data) => ({ status: "fresh", data, observedAt: OBSERVED, source: "fixture", error: null });
  return {
    generatedAt: OBSERVED,
    sources: {
      hello: fresh({ name: "magpie", version: "0.1.6863" }),
      models: fresh({ models }),
      accounts: fresh({ accounts }),
      quotas: fresh({ object: "list", quotas }),
    },
  };
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function transportWith(getSnapshot) {
  return {
    request: async (requestPath) => {
      if (requestPath === "/api/snapshot") {
        const snapshot = getSnapshot();
        if (!snapshot) return new Response("unavailable", { status: 503 });
        return new Response(JSON.stringify(snapshot), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("not found", { status: 404 });
    },
  };
}

test("NestBridge exposes read-only provider, account, model and quota data from the snapshot", async () => {
  const bridge = createNestBridge({ transport: transportWith(makeSnapshot), storage: memoryStorage(), now: () => NOW });
  try {
    await bridge.initialize();
    assert.equal(bridge.getState().status, "ready");

    const status = await bridge.system.getStatus();
    assert.equal(status.data.reachable, true);
    assert.equal(status.freshness.state, "fresh");

    const providers = await bridge.providers.list();
    assert.equal(providers.data.length, 1);
    assert.equal(providers.data[0].name, "Fixture Provider");
    assert.equal(providers.accounts.length, 3);

    const accounts = await bridge.accounts.list("fixture-provider");
    assert.equal(accounts.data.length, 3);
    assert.equal(accounts.data.some((account) => account.accountRef === "acct_ref_0"), true);

    const account = await bridge.accounts.get("acct_ref_0");
    assert.equal(account.data.title, "Masked acct-one");

    const models = await bridge.models.list();
    assert.equal(models.data.length, 2);

    const quotas = await bridge.quotas.list();
    assert.ok(quotas.data.length > 0);
    assert.ok(Array.isArray(quotas.data[0].windows));

    const activity = await bridge.activity.list();
    assert.equal(activity.freshness.state, "fresh");
  } finally {
    bridge.dispose();
  }
});

test("NestBridge keeps previous data visible as stale after a failed refresh", async () => {
  let available = true;
  const bridge = createNestBridge({
    transport: transportWith(() => (available ? makeSnapshot() : null)),
    storage: memoryStorage(),
    now: () => NOW,
  });
  try {
    await bridge.initialize();
    available = false;
    await bridge.refresh();
    assert.equal(bridge.getState().status, "stale");
    assert.ok(bridge.getState().snapshot);
    const providers = await bridge.providers.list();
    assert.equal(providers.freshness.state, "stale");
    assert.equal(providers.data.length, 1);
  } finally {
    bridge.dispose();
  }
});

test("NestBridge settings, local activity and remaining stage locks stay honest", async () => {
  const bridge = createNestBridge({ transport: transportWith(makeSnapshot), storage: memoryStorage(), now: () => NOW });
  try {
    await bridge.initialize();
    const updated = await bridge.settings.update({ theme: "dark", refreshMs: 15_000, compact: true });
    assert.equal(updated.data.theme, "dark");
    assert.equal(updated.data.refreshMs, 15_000);
    assert.equal(updated.data.compact, true);

    bridge.logActivity("error", "security", "Authorization: Bearer sk-secret123 must be redacted");
    const activity = await bridge.activity.list({ kind: "security" });
    assert.equal(activity.data.length, 1);
    assert.equal(activity.data[0].message.includes("sk-secret123"), false);
    bridge.clearActivity();
    assert.equal((await bridge.activity.list()).data.length, 0);

    await assert.rejects(
      (async () => { for await (const event of bridge.chat.sendMessage({})) void event; })(),
      (error) => error.code === "INVALID_REQUEST",
    );
    await assert.rejects(bridge.browser.start(), (error) => error.code === "STAGE_LOCKED");
    const sessions = await bridge.chat.listSessions();
    assert.deepEqual(sessions.data, []);
    assert.equal(sessions.freshness.state, "unavailable");
    const engines = await bridge.browser.listEngines();
    assert.ok(engines.data.length > 0);
    assert.equal(engines.freshness.state, "unknown");
  } finally {
    bridge.dispose();
  }
});

test("Nest UI assets avoid demo data, external network and inline script/style handlers", async () => {
  const [html, app, css, webIcon, pageIcon, nestIcon] = await Promise.all([
    readFile(path.join(root, "web/index.html"), "utf8"),
    readFile(path.join(root, "web/app.js"), "utf8"),
    readFile(path.join(root, "web/styles.css"), "utf8"),
    readFile(path.join(root, "web/icon.svg"), "utf8"),
    readFile(path.join(root, "page/icon.svg"), "utf8"),
    readFile(path.join(root, "../icon.svg"), "utf8"),
  ]);
  assert.equal(webIcon, nestIcon);
  assert.equal(pageIcon, nestIcon);
  for (const content of [html, app, css]) {
    assert.equal(/https?:\/\//i.test(content), false, "UI assets must not reference external URLs");
    assert.equal(/示例数据|DESIGN PREVIEW|fixture-provider\/acct-one/i.test(content), false, "demo or secret data must not remain");
  }
  assert.equal(/\sstyle\s*=/i.test(html), false, "CSP forbids inline style attributes");
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, "CSP forbids inline event handlers");
  assert.equal(/["']style["']\s*:/.test(app), false, "app must not create inline style attributes");
  assert.match(html, /src="\.\/app\.js" type="module"|type="module" src="\.\/app\.js"/);
  assert.match(app, /createNestBridge/);
  assert.match(app, /createPageTransport/);
  for (const view of ["Overview", "Providers", "Chat", "Browser", "Activity", "Settings"]) {
    assert.match(app, new RegExp(`function ${view}\\(`), `the app renders the ${view} view`);
  }
  assert.equal(/\bfetch\s*\(|XMLHttpRequest|EventSource|WebSocket/.test(app), false);
});
