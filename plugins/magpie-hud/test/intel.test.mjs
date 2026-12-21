import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  extractMcpText,
  parseAihotResetMarkdown,
  parseAihotHotTopics,
  parseAihotDaily,
  parseAihotSearch,
} = await import("../lib/intel/providers/aihot.mjs");
const { parseSiResetSummary, parseSiResetRss } = await import("../lib/intel/providers/si-reset.mjs");
const { parseStatuspageSummary } = await import("../lib/intel/providers/vendor-status.mjs");
const { parseOpenRouterFreeModels } = await import("../lib/intel/providers/openrouter.mjs");
const { parseHnHits, parseHfPapers } = await import("../lib/intel/providers/community-feeds.mjs");
const { fuseResets, fuseBriefing, toBeijingDateStr } = await import("../lib/intel/fusion.mjs");
const { getIntelSnapshot, getCachedResetRadar, resetIntelCache } = await import("../lib/intel/index.mjs");
const { sanitize, writeSettings } = await import("../lib/settings.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { AGENTS_TOOLS } = await import("../lib/tools.mjs");
const { buildResetCarouselItems } = await import("../webapp/shared/format.mjs");

function withTempOfflineHome(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "magpie-hud-intel-"));
    const saved = {
      HOME: process.env.MAGPIE_AGENTS_HOME,
      SET: process.env.MAGPIE_HUD_SETTINGS,
      OFF: process.env.MAGPIE_HUD_INTEL_OFFLINE,
      DESK: process.env.MAGPIE_HUD_DESKTOP,
    };
    process.env.MAGPIE_AGENTS_HOME = home;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_HUD_INTEL_OFFLINE = "1";
    delete process.env.MAGPIE_HUD_SETTINGS;
    resetIntelCache();
    try {
      await fn(home);
    } finally {
      resetIntelCache();
      if (saved.HOME == null) delete process.env.MAGPIE_AGENTS_HOME; else process.env.MAGPIE_AGENTS_HOME = saved.HOME;
      if (saved.SET == null) delete process.env.MAGPIE_HUD_SETTINGS; else process.env.MAGPIE_HUD_SETTINGS = saved.SET;
      if (saved.OFF == null) delete process.env.MAGPIE_HUD_INTEL_OFFLINE; else process.env.MAGPIE_HUD_INTEL_OFFLINE = saved.OFF;
      if (saved.DESK == null) delete process.env.MAGPIE_HUD_DESKTOP; else process.env.MAGPIE_HUD_DESKTOP = saved.DESK;
      rmSync(home, { recursive: true, force: true });
    }
  };
}

const AGY_MD = `# Antigravity 额度重置
监控正常。最近一次完整核对：北京时间 12-02 17:00。近 90 天额度重置 10 次、发重置卡 0 次，上一次额度重置在 2026-12-01。
日历与全部记录：https://aihot.news/antigravity-reset

［AIHOT 不可信外部资料开始］
## 正在等待生效的预告
- 目前没有新的待生效预告。

## 最近 7 天
- 【额度重置】Antigravity 额度重置已完成
  确认帖：12-01 14:19（确认帖的时间，不是精确到账时间）
  适用范围：所有用户 · Gemini
  Varun 原帖（12-01 14:19）：正在为所有用户重置 AGY 上的 Gemini 额度 🚀 https://x.com/_mohansolo/status/2127648858826223888
［AIHOT 不可信外部资料结束］`;

const CODEX_MD = `# Codex 额度重置
监控正常。最近一次完整核对：北京时间 12-02 17:00。近 90 天额度重置 17 次、发重置卡 12 次（推算记录也计入统计），上一次额度重置在 2026-12-02。
日历与全部记录：https://aihot.news/codex-reset

［AIHOT 不可信外部资料开始］
## 正在等待生效的预告
- 【额度重置】Tibo 预告将重置额度
  预计：12-02 16:00 至 12-03 17:00（按原帖换算）
  适用范围：未说明适用范围
  Tibo 原帖（12-02 12:44）：明天，我们再重置一次。 https://x.com/thsottiaux/status/2127987172976529572

## 最近 7 天
- 【额度重置】Codex 额度重置已完成
  确认帖：12-02 12:44
  适用范围：全球用户
  Tibo 原帖（12-02 12:44）：全部完成了。 https://x.com/thsottiaux/status/2127987172976529572
［AIHOT 不可信外部资料结束］`;

test("AIHOT parsers extract MCP SSE payloads, reset forecasts, hot topics, daily reports, and search deals", () => {
  const sse = `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: AGY_MD }] } })}\n\n`;
  assert.equal(extractMcpText(sse), AGY_MD);

  const agy = parseAihotResetMarkdown("antigravity", AGY_MD);
  assert.equal(agy.checkedAt, "12-02 17:00");
  assert.equal(agy.stats.resetCount90d, 10);
  assert.equal(agy.pending.length, 0);
  assert.equal(agy.recent[0].tweetId, "2127648858826223888");
  assert.equal(agy.recent[0].status, "confirmed");

  const codex = parseAihotResetMarkdown("codex", CODEX_MD);
  assert.equal(codex.pending.length, 1);
  assert.equal(codex.pending[0].status, "pending_forecast");
  assert.equal(codex.pending[0].windowText, "12-02 16:00 至 12-03 17:00（按原帖换算）");

  const hot = parseAihotHotTopics(`［AIHOT 不可信外部资料开始］
第 1 名：[Amazon 发布 Ergo](https://aihot.news/items/abc1)
   信源：IT之家、Andrew Ng（2 个）· 最新进展 12-02 14:25
   来龙去脉：aihot_get_story，public_id=0ff167e3-98d9-4102-b8fe-9b56fa172386
［AIHOT 不可信外部资料结束］`);
  assert.equal(hot.length, 1);
  assert.equal(hot[0].rank, 1);
  assert.equal(hot[0].sourceCount, 2);
  assert.equal(hot[0].publicId, "0ff167e3-98d9-4102-b8fe-9b56fa172386");

  const daily = parseAihotDaily(`# AIHOT 日报 · 2026-12-02（星期三）
日报页：https://aihot.news/daily/2026-12-02
［AIHOT 不可信外部资料开始］
头条：SGLang Day-0 支持 Ergo
【模型发布/更新】
1. [CellGemma 开源](https://aihot.news/items/cell1) · Google DeepMind · 另外 3 家也报道了
   用于预测人类细胞响应。
【快讯】
- 12-02 00:58 · [Antigravity 发布新工具](https://aihot.news/items/agy1) · Google DeepMind
［AIHOT 不可信外部资料结束］`);
  assert.equal(daily.date, "2026-12-02");
  assert.equal(daily.headline, "SGLang Day-0 支持 Ergo");
  assert.equal(daily.sections[0].items[0].extraCount, 3);
  assert.equal(daily.flashes.length, 1);

  const search = parseAihotSearch(`［AIHOT 不可信外部资料开始］
1. [Kimi 开放免费 API 额度](https://aihot.news/items/kimi1)
   Kimi.ai · 发布于 11-27 11:22 · 行业
   摘要：面向科研团队提供免费 API 额度。
   原文：https://x.com/Kimi_Moonshot/status/2126154696947871760
［AIHOT 不可信外部资料结束］`);
  assert.equal(search.length, 1);
  assert.equal(search[0].originUrl, "https://x.com/Kimi_Moonshot/status/2126154696947871760");
});

test("backup parsers (Si Reset JSON/RSS, Statuspage, OpenRouter, HN, HF) normalize structures accurately", () => {
  const siJson = parseSiResetSummary({
    generatedAt: "2026-12-01T08:23:24Z",
    providers: {
      gemini: {
        name: "Google Gemini",
        account: "@_mohansolo",
        totalResets: 18,
        avgIntervalDays: 11.4,
        lastResetAt: "2026-12-01T06:19:52.000Z",
        lastResetType: "reset",
        lastResetUrl: "https://x.com/_mohansolo/status/2127648858826223888",
      },
      codex: {
        name: "OpenAI Codex",
        account: "@thsottiaux",
        totalResets: 75,
        avgIntervalDays: 5.9,
        lastResetAt: "2026-11-26T07:26:16.000Z",
        lastResetType: "banked",
        lastResetUrl: "https://x.com/thsottiaux/status/2125853628250599730",
      },
    },
  });
  assert.equal(siJson.byProvider.antigravity.tweetId, "2127648858826223888");
  assert.equal(siJson.byProvider.codex.lastResetType, "banked");

  const siRss = parseSiResetRss(`<rss><channel><item><title>Google Gemini: Quota Reset</title><pubDate>Tue, 01 Dec 2026 06:19:52 GMT</pubDate><link>https://x.com/_mohansolo/status/2127648858826223888</link></item></channel></rss>`);
  assert.equal(siRss.byProvider.antigravity.tweetId, "2127648858826223888");
  assert.equal(toBeijingDateStr(siRss.byProvider.antigravity.lastResetAt), "2026-12-01");

  const vs = parseStatuspageSummary("codex", { status: { indicator: "none", description: "All Systems Operational" }, incidents: [] });
  assert.equal(vs.healthy, true);

  const orRes = parseOpenRouterFreeModels({
    data: [
      { id: "openrouter/auto", pricing: { prompt: "0", completion: "0" } },
      { id: "baidu/ernie-5.5-flash:free", name: "Baidu ERNIE Free", context_length: 1024000, created: 1794333533, pricing: { prompt: "0", completion: "0" } },
      { id: "openai/gpt-5", pricing: { prompt: "0.00001", completion: "0.00003" } },
    ],
  });
  assert.equal(orRes.totalModels, 3);
  assert.equal(orRes.freeCount, 1);
  assert.equal(orRes.freeModels[0].id, "baidu/ernie-5.5-flash:free");

  assert.equal(parseHnHits({ hits: [{ objectID: "123", title: "AI tool", points: 99, num_comments: 10 }] }).length, 1);
  assert.equal(parseHfPapers([{ paper: { id: "2612.001", upvotes: 12, ai_summary: "Great" }, title: "Paper 1" }]).length, 1);
});

test("fuseResets cross-verifies consensus, flags ahead sources, and fails over cleanly when AIHOT is down", () => {
  const aihot = {
    byProvider: {
      antigravity: parseAihotResetMarkdown("antigravity", AGY_MD),
      codex: parseAihotResetMarkdown("codex", CODEX_MD),
    },
  };
  const siReset = parseSiResetSummary({
    providers: {
      gemini: {
        lastResetAt: "2026-12-01T06:19:52.000Z",
        lastResetUrl: "https://x.com/_mohansolo/status/2127648858826223888",
        totalResets: 18,
        avgIntervalDays: 11.4,
      },
      codex: {
        lastResetAt: "2026-11-26T07:26:16.000Z",
        lastResetUrl: "https://x.com/thsottiaux/status/2125853628250599730",
        totalResets: 75,
        avgIntervalDays: 5.9,
      },
    },
  });
  const fused = fuseResets({ aihot, siReset });
  const agy = fused.providers.find((p) => p.provider === "antigravity");
  const codex = fused.providers.find((p) => p.provider === "codex");

  assert.equal(agy.comparison.consensus, "agreed");
  assert.equal(codex.comparison.consensus, "ahead");
  assert.equal(codex.comparison.aheadSource, "aihot");
  assert.equal(fused.pendingCount, 1);
  assert.equal(fused.agreedCount, 1);

  // Failover test: AIHOT missing -> Si Reset still serves AGY & Codex
  const failover = fuseResets({ aihot: null, siReset });
  const agyFb = failover.providers.find((p) => p.provider === "antigravity");
  assert.equal(agyFb.comparison.consensus, "single");
  assert.equal(agyFb.latest.tweetId, "2127648858826223888");
  assert.equal(agyFb.stats.avgIntervalDays, 11.4);

  const briefFb = fuseBriefing({ aihotHot: [], aihotDaily: null, hn: [{ id: "1", title: "HN AI" }], hf: [] });
  assert.equal(briefFb.fallbackActive, true);
});

test("buildResetCarouselItems prepends official pending forecasts without overwriting personal quota metrics", () => {
  const personal = [
    { provider: "codex", name: "codex", window: "30 days", usedPct: 100, resetsAt: "2026-12-25T17:50:15+08:00" },
  ];
  const fused = fuseResets({
    aihot: { byProvider: { codex: parseAihotResetMarkdown("codex", CODEX_MD) } },
  });
  const items = buildResetCarouselItems(personal, { providers: [] }, { limit: 6, intelResets: fused });
  assert.equal(items.length, 2);
  assert.equal(items[0].isOfficialAlert, true);
  assert.equal(items[0].provider, "codex");
  assert.equal(items[1].isOfficialAlert, undefined);
  assert.equal(items[1].usedPct, 100);
});

test("intel resilience under partial failure, settings merge, offline pageservice routes, and 3 new MCP tools", withTempOfflineHome(async () => {
  // 1. Settings sanitize & nested provider merge
  const next = writeSettings({ intel: { providers: { openrouter: false } } });
  assert.equal(next.intel.enabled, true);
  assert.equal(next.intel.notifyResets, true);
  assert.equal(next.intel.injectHudCarousel, true);
  assert.equal(next.intel.providers.openrouter, false);
  assert.equal(next.intel.providers.aihot, true);
  assert.equal(sanitize({ intel: { enabled: "bad" } }).intel.enabled, true);

  // 2. Simulated failover with AIHOT failing & Si Reset + OpenRouter succeeding (bypass offline env temporarily)
  const prevHudOffline = process.env.MAGPIE_HUD_OFFLINE;
  delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
  delete process.env.MAGPIE_HUD_OFFLINE;
  try {
    const mockFetch = async (url) => {
      if (url.includes("aihot.news")) throw new Error("timeout");
      if (url.includes("si-reset.com/data/summary.json")) {
        return new Response(JSON.stringify({
          providers: { gemini: { lastResetAt: "2026-12-01T06:19:52.000Z", lastResetUrl: "https://x.com/_mohansolo/status/2127648858826223888", totalResets: 18 } },
        }), { status: 200 });
      }
      if (url.includes("status.openai.com")) {
        return new Response(JSON.stringify({ status: { indicator: "none", description: "Operational" }, incidents: [] }), { status: 200 });
      }
      if (url.includes("openrouter.ai")) {
        return new Response(JSON.stringify({ data: [{ id: "m/free:free", name: "Free", pricing: { prompt: "0", completion: "0" } }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ hits: [] }), { status: 200 });
    };
    const snap = await getIntelSnapshot({
      settings: writeSettings({ intel: { enabled: true, providers: { openrouter: true } } }),
      section: "all",
      force: true,
      fetchImpl: mockFetch,
    });
    const aihotHealth = snap.providersHealth.find((h) => h.id === "aihot");
    const siHealth = snap.providersHealth.find((h) => h.id === "si-reset");
    assert.equal(aihotHealth.status, "offline");
    assert.equal(siHealth.status, "online");
    assert.equal(snap.resets.providers.find((p) => p.provider === "antigravity").latest.tweetId, "2127648858826223888");
    assert.equal(snap.briefing.fallbackActive, false);
  } finally {
    process.env.MAGPIE_HUD_INTEL_OFFLINE = "1";
    if (prevHudOffline === undefined) delete process.env.MAGPIE_HUD_OFFLINE;
    else process.env.MAGPIE_HUD_OFFLINE = prevHudOffline;
    resetIntelCache();
  }

  // 3. Offline pageservice + /api/intel + /api/hud-snapshot + 3 new MCP tools
  const cached = getCachedResetRadar(sanitize({}));
  assert.equal(cached.enabled, true);
  assert.equal(Array.isArray(cached.providers), true);

  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    const rIntel = await fetch(`http://127.0.0.1:${port}/api/intel?section=resets`);
    assert.equal(rIntel.status, 200);
    const jIntel = await rIntel.json();
    assert.equal(jIntel.offline, true);
    assert.equal(jIntel.resets.providers.length, 8);
    assert.ok(jIntel.resets.providers.some((p) => p.provider === "minimax"));
    assert.ok(jIntel.resets.providers.some((p) => p.provider === "kimi"));
    assert.ok(jIntel.resets.providers.some((p) => p.provider === "copilot"));
    assert.ok(jIntel.resets.providers.some((p) => p.provider === "cursor"));

    const rSnap = await fetch(`http://127.0.0.1:${port}/api/hud-snapshot`);
    const jSnap = await rSnap.json();
    assert.ok(jSnap.intelResets && Array.isArray(jSnap.intelResets.providersHealth));

    const rView = await fetch(`http://127.0.0.1:${port}/app/view-intel.mjs`);
    assert.equal(rView.status, 200);
  } finally {
    await svc.stop();
  }

  for (const toolName of ["get_reset_radar", "get_ai_briefing", "get_free_token_deals"]) {
    const t = AGENTS_TOOLS[toolName];
    assert.ok(t, `${toolName} registered`);
    assert.equal(t.args.additionalProperties, false);
    const out = JSON.parse(await t.execute({}));
    assert.equal(out.enabled, true);
  }
}));

test("auto-probed offline does not poison intel cache and force refresh recovers immediately", async () => {
  const { probeNetworkEnvironment, resetNetworkState } = await import("../lib/network.mjs");
  const prevOff = process.env.MAGPIE_HUD_OFFLINE;
  const prevIntelOff = process.env.MAGPIE_HUD_INTEL_OFFLINE;
  delete process.env.MAGPIE_HUD_OFFLINE;
  delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
  resetNetworkState();
  resetIntelCache();
  try {
    const settings = { intel: { enabled: true }, network: { profile: "auto", offlineMode: false } };
    // 1. Transient blackout probe marks network auto-offline
    const black = await probeNetworkEnvironment({
      force: true,
      settings,
      fetchImpl: async () => { throw new Error("transient timeout"); },
      timeoutMs: 50,
    });
    assert.equal(black.profile, "offline");

    // 2. Non-forced read sees offline without poisoning long-term cache
    let callsDuringOffline = 0;
    const offlineSnap = await getIntelSnapshot({
      settings,
      force: false,
      fetchImpl: async () => { callsDuringOffline += 1; throw new Error("should not fetch"); },
    });
    assert.equal(offlineSnap.offline, true);
    assert.equal(callsDuringOffline, 0);

    // 3. Force refresh clears auto-offline and fetches live data immediately
    const liveFetch = async (url) => {
      const u = String(url);
      if (u.includes("openrouter.ai")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [{ id: "demo/model:free", name: "Demo Free", context_length: 128000, pricing: { prompt: "0", completion: "0" } }] }),
          text: async () => "",
        };
      }
      if (u.includes("huggingface.co")) {
        return {
          ok: true,
          status: 200,
          json: async () => ([{ paper: { id: "2501.00001", title: "Live Paper", summary: "ok", upvotes: 42 } }]),
          text: async () => "",
        };
      }
      if (u.includes("status.openai.com") || u.includes("status.anthropic.com")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: { indicator: "none", description: "All Systems Operational" } }),
          text: async () => "",
        };
      }
      return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
    };
    const recovered = await getIntelSnapshot({ settings, force: true, fetchImpl: liveFetch });
    assert.equal(recovered.offline, false);
    assert.equal(recovered.deals.freeCount, 1);
    assert.equal(recovered.briefing.hf.length, 1);

    // 4. Explicit offline mode still performs zero fetches even with force: true
    let explicitCalls = 0;
    const explicitSnap = await getIntelSnapshot({
      settings: { intel: { enabled: true }, network: { profile: "offline", offlineMode: true } },
      force: true,
      fetchImpl: async () => { explicitCalls += 1; throw new Error("must not fetch in explicit offline"); },
    });
    assert.equal(explicitSnap.offline, true);
    assert.equal(explicitCalls, 0);
  } finally {
    resetNetworkState();
    resetIntelCache();
    if (prevOff !== undefined) process.env.MAGPIE_HUD_OFFLINE = prevOff;
    if (prevIntelOff !== undefined) process.env.MAGPIE_HUD_INTEL_OFFLINE = prevIntelOff;
  }
});
