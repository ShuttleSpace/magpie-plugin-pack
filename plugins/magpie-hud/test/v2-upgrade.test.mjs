// 鹊楼 2.0 重构核心回归测试：
// 1) shared/format.mjs 额度极性、超额格式、币种换算与 Provider 汇总；
// 2) lib/usage/recommendations.mjs 高危预警与备用渠道推荐；
// 3) lib/settings.mjs 新字段校验；
// 4) lib/pageservice.mjs 新模块化静态白名单与 /api/recommendations；
// 5) lib/tools.mjs 新增 get_usage_summary / update_hud_settings MCP 契约。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fmtLatency, fmtMoney, quotaMetric, summarizeProviders } from "../webapp/shared/format.mjs";
import { recommendQuotas } from "../lib/usage/recommendations.mjs";
import { createPageService } from "../lib/pageservice.mjs";
import { sanitize, DEFAULTS } from "../lib/settings.mjs";
import { AGENTS_TOOLS } from "../lib/tools.mjs";

test("quotaMetric handles remaining/used polarity and >100% overflow cleanly", () => {
  const rem = quotaMetric(28, "remaining");
  assert.equal(rem.value, 72);
  assert.equal(rem.display, "剩余 72%");
  assert.equal(rem.level, "ok");

  const tight = quotaMetric(94, "remaining");
  assert.equal(tight.value, 6);
  assert.equal(tight.display, "剩余 6%");
  assert.equal(tight.level, "bad");

  const over = quotaMetric(128, "remaining");
  assert.equal(over.isOver, true);
  assert.equal(over.display, "超额 +28%");
  assert.equal(over.short, "0%");
  assert.equal(over.level, "bad");

  const used = quotaMetric(75, "used");
  assert.equal(used.display, "已用 75%");
  assert.equal(used.level, "warn");

  const empty = quotaMetric(null, "remaining");
  assert.equal(empty.display, "—");
  assert.equal(empty.level, "off");
});

test("fmtMoney supports USD/CNY conversion and fmtLatency formats ms/s", () => {
  assert.equal(fmtMoney(12.345, { currency: "USD" }), "$12.35");
  assert.equal(fmtMoney(10, { currency: "CNY", cnyRate: 7.2 }), "¥72.00");
  assert.equal(fmtMoney(null, {}), "—");
  assert.equal(fmtLatency(420), "420ms");
  assert.equal(fmtLatency(2350), "2.4s");
  assert.equal(fmtLatency(0), "—");
});

test("recommendQuotas flags at-risk windows and surfaces comfortable backup providers", () => {
  const rec = recommendQuotas({
    providers: [
      { provider: "claude", name: "Claude", windows: [{ name: "5h", percent: 94, resetsAt: null, runsOut: "30m 后耗尽" }] },
      { provider: "deepseek", name: "DeepSeek", windows: [{ name: "周额度", percent: 20, resetsAt: null, runsOut: null }] },
      { provider: "codex", name: "Codex", windows: [{ name: "5h", percent: 40, resetsAt: null, runsOut: null }] },
    ],
  });
  assert.equal(rec.atRisk.length, 1);
  assert.equal(rec.atRisk[0].provider, "claude");
  assert.equal(rec.alternatives.length, 2);
  assert.equal(rec.alternatives[0].provider, "deepseek");
  assert.equal(rec.alternatives[0].remainingPct, 80);
  assert.equal(rec.summary.tight, 1);
  assert.equal(rec.summary.ok, 2);
});

test("summarizeProviders falls back to CLI clients when provider list is empty", () => {
  const list = summarizeProviders({
    providers: [],
    clients: [
      { client: "claude", status: "ok", account: { plan: "Pro" }, quotas: [{ id: "q1", name: "5h", usedPercent: 62 }] },
    ],
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].provider, "claude");
  assert.equal(list[0].usedPct, 62);
});

test("settings sanitize validates v2 HUD mode, polarity, currency, and privacy fields", () => {
  const s = sanitize({
    hudMode: "notch",
    quotaPolarity: "used",
    currency: "CNY",
    cnyRate: 7.3,
    privacyMode: true,
    orbProviders: ["claude", "codex", "extra"],
    planBudgets: { claude: 20, invalid_neg: -5 },
  });
  assert.equal(s.hudMode, "notch");
  assert.equal(s.quotaPolarity, "used");
  assert.equal(s.currency, "CNY");
  assert.equal(s.cnyRate, 7.3);
  assert.equal(s.privacyMode, true);
  assert.deepEqual(s.orbProviders, ["claude", "codex"]);
  assert.deepEqual(s.planBudgets, { claude: 20 });

  // 旧版 orb / dock 自动平滑迁移至 bar（常规屏）
  assert.equal(sanitize({ hudMode: "orb" }).hudMode, "bar");
  assert.equal(sanitize({ hudMode: "dock" }).hudMode, "bar");

  const bad = sanitize({ hudMode: "flying", quotaPolarity: "bad", currency: "BTC", cnyRate: 999 });
  assert.equal(bad.hudMode, DEFAULTS.hudMode);
  assert.equal(bad.quotaPolarity, DEFAULTS.quotaPolarity);
  assert.equal(bad.currency, DEFAULTS.currency);
  assert.equal(bad.cnyRate, 20);
});

test("page service serves modular shared/app/hud assets and /api/recommendations", async () => {
  const engine = {
    listSessions: async () => ({ sessions: [] }),
    journal: () => ({ messages: [] }),
    listQuotas: async () => ({
      clients: [{ client: "claude", status: "ok", quotas: [{ id: "5h", name: "5h", usedPercent: 92 }] }],
    }),
  };
  const service = createPageService({ port: 0, engine });
  const port = await service.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    for (const file of [
      "shared/tokens.css",
      "shared/icons.mjs",
      "shared/format.mjs",
      "shared/api.mjs",
      "shared/components.mjs",
      "app/main.mjs",
      "app/view-overview.mjs",
      "app/view-sessions.mjs",
      "app/view-quotas.mjs",
      "app/view-usage.mjs",
      "app/view-messages.mjs",
      "app/view-settings.mjs",
      "hud/hud.mjs",
      "hud/interaction.mjs",
      "hud/telemetry.mjs",
      "hud/mode-bar.mjs",
      "hud/mode-notch.mjs",
      "hud/mode-orb.mjs",
      "hud/mode-dock.mjs",
    ]) {
      const res = await fetch(`${base}/${file}`);
      assert.equal(res.status, 200, file);
    }
    // ES module 在非 sandbox 页面（hud.html）会发同源 Origin 头：必须放行本机同源、继续拒绝外部 Origin
    assert.equal((await fetch(`${base}/hud.js`, { headers: { origin: base } })).status, 200);
    assert.equal((await fetch(`${base}/hud.js`, { headers: { origin: "https://evil.example" } })).status, 403);
    assert.equal((await fetch(`${base}/shared/../package.json`)).status, 404);

    const rec = await (await fetch(`${base}/api/recommendations`, { headers: { origin: "null" } })).json();
    assert.equal(rec.atRisk.length, 1);
    assert.equal(rec.atRisk[0].provider, "claude");
  } finally {
    await service.stop();
  }
});

test("new MCP tools get_usage_summary and update_hud_settings fulfill contract", async () => {
  const home = mkdtempSync(join(tmpdir(), "magpie-hud-v2-tools-"));
  const savedHome = process.env.MAGPIE_AGENTS_HOME;
  process.env.MAGPIE_AGENTS_HOME = home;
  try {
    const sum = JSON.parse(await AGENTS_TOOLS.get_usage_summary.execute({ period: "7d" }));
    assert.equal(sum.period, "7d");
    assert.ok(sum.totals && typeof sum.totals === "object");
    assert.ok(sum.recommendations && Array.isArray(sum.recommendations.atRisk));

    const updated = JSON.parse(await AGENTS_TOOLS.update_hud_settings.execute({ hudMode: "notch", currency: "CNY" }));
    assert.equal(updated.updated, true);
    assert.equal(updated.settings.hudMode, "notch");
    assert.equal(updated.settings.currency, "CNY");

    const readBack = JSON.parse(await AGENTS_TOOLS.update_hud_settings.execute({}));
    assert.equal(readBack.updated, false);
    assert.equal(readBack.settings.hudMode, "notch");
    assert.equal(readBack.settings.currency, "CNY");
  } finally {
    if (savedHome == null) delete process.env.MAGPIE_AGENTS_HOME; else process.env.MAGPIE_AGENTS_HOME = savedHome;
    rmSync(home, { recursive: true, force: true });
  }
});
