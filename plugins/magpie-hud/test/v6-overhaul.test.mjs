// 阶段 4 极限压测与核心准确性验收测试：
//   1. 高负载极限：520 历史会话 + 100,000 行网关账簿 + 50 并发 HTTP 请求零阻塞毫秒响应；
//   2. 数据准确性：Codex total_token_usage 单调差分防翻倍、混合口径按 (client, bucket) 精准去重 + extraSavedUsd、
//      陈旧额度 (>30m) 标记与防误报、后台挂机进程 online 不自动上屏；
//   3. 去 Logo 与拟真喜鹊契约验收；
//   4. 网络极端场景：断网离线、海外黑洞熔断、9 维体检与一键自愈重置。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

const { tokenUsage, resetTokenCache } = await import("../lib/usage/tokens.mjs");
const { resetLedgerCache } = await import("../lib/usage/ledger.mjs");
const { providerQuotas, resetProviderQuotaCache, quotaFreshness } = await import("../lib/usage/provider-quotas.mjs");
const { listSessions } = await import("../lib/sessions.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { bridgeEngine } = await import("../lib/engine.mjs");
const { DEFAULTS, resetSettingsCache, sanitize } = await import("../lib/settings.mjs");
const { getIntelSnapshot, resetIntelCache } = await import("../lib/intel/index.mjs");
const { getNetworkSnapshot, isCircuitOpen, probeNetworkEnvironment, recordNetworkFailure, resetNetworkState } = await import("../lib/network.mjs");
const { healSystem, invalidateLifecycleCache, runDoctor } = await import("../lib/lifecycle.mjs");
const { resolveHudEngines } = await import("../webapp/hud/engine-bar.mjs");

function withTempEnv(fn, { offline = true } = {}) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "mh-v6-"));
    const keys = [
      "MAGPIE_AGENTS_HOME",
      "MAGPIE_HUD_SETTINGS",
      "MAGPIE_HUD_CHANNEL",
      "MAGPIE_HUD_TODOS",
      "MAGPIE_USAGE_LEDGER",
      "MAGPIE_QUOTAS_JSON",
      "MAGPIE_MODELS_JSON",
      "MAGPIE_PRICING_JSON",
      "MAGPIE_HUD_SESSIONS_CACHE",
      "MAGPIE_AGENTS_TOKEN_CACHE",
      "MAGPIE_HUD_DESKTOP",
      "MAGPIE_HUD_OFFLINE",
      "MAGPIE_HUD_INTEL_OFFLINE",
      "MAGPIE_AGENTS_CLAUDE_CMD",
      "MAGPIE_AGENTS_CODEX_CMD",
      "DSH_HOME",
      "CODEX_HOME",
      "CLAUDE_CONFIG_DIR",
      "GEMINI_CLI_HOME",
    ];
    const saved = {};
    for (const k of keys) saved[k] = process.env[k];
    process.env.MAGPIE_AGENTS_HOME = home;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_AGENTS_CLAUDE_CMD = "definitely-missing-claude-test";
    process.env.MAGPIE_AGENTS_CODEX_CMD = "definitely-missing-codex-test";
    process.env.MAGPIE_HUD_SESSIONS_CACHE = join(home, ".magpie-hud", "sessions-cache.json");
    process.env.MAGPIE_AGENTS_TOKEN_CACHE = join(home, ".magpie-agents", "tokens-cache.json");
    if (offline) {
      process.env.MAGPIE_HUD_OFFLINE = "1";
      process.env.MAGPIE_HUD_INTEL_OFFLINE = "1";
    } else {
      delete process.env.MAGPIE_HUD_OFFLINE;
      delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
    }
    delete process.env.MAGPIE_HUD_SETTINGS;
    delete process.env.MAGPIE_HUD_CHANNEL;
    delete process.env.MAGPIE_HUD_TODOS;
    delete process.env.MAGPIE_USAGE_LEDGER;
    delete process.env.MAGPIE_QUOTAS_JSON;
    delete process.env.MAGPIE_MODELS_JSON;
    delete process.env.MAGPIE_PRICING_JSON;
    delete process.env.DSH_HOME;
    delete process.env.CODEX_HOME;
    delete process.env.CLAUDE_CONFIG_DIR;
    delete process.env.GEMINI_CLI_HOME;

    resetLedgerCache();
    resetTokenCache();
    resetProviderQuotaCache();
    resetSettingsCache();
    resetIntelCache();
    resetNetworkState();
    invalidateLifecycleCache();
    try {
      await fn(home);
    } finally {
      resetLedgerCache();
      resetTokenCache();
      resetProviderQuotaCache();
      resetSettingsCache();
      resetIntelCache();
      resetNetworkState();
      invalidateLifecycleCache();
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

test("Codex total_token_usage computes monotonic deltas instead of double-counting cumulative totals", withTempEnv(async (home) => {
  const dayDir = join(home, ".codex", "sessions", "2026", "12", "15");
  mkdirSync(dayDir, { recursive: true });
  const now = Date.now();
  const ts = (offsetSec) => new Date(now - offsetSec * 1000).toISOString();

  // 3 条累计 total_token_usage（无 last_token_usage）+ 1 次新回合重置
  const lines = [
    JSON.stringify({ timestamp: ts(60), type: "event_msg", payload: { type: "token_count", info: { model: "gpt-5", total_token_usage: { input_tokens: 1000, output_tokens: 200, cached_input_tokens: 300 } } } }),
    JSON.stringify({ timestamp: ts(45), type: "event_msg", payload: { type: "token_count", info: { model: "gpt-5", total_token_usage: { input_tokens: 2500, output_tokens: 500, cached_input_tokens: 800 } } } }),
    JSON.stringify({ timestamp: ts(30), type: "event_msg", payload: { type: "token_count", info: { model: "gpt-5", total_token_usage: { input_tokens: 4000, output_tokens: 900, cached_input_tokens: 1200 } } } }),
    // 重置后新回合
    JSON.stringify({ timestamp: ts(10), type: "event_msg", payload: { type: "token_count", info: { model: "gpt-5", total_token_usage: { input_tokens: 600, output_tokens: 100, cached_input_tokens: 100 } } } }),
  ].join("\n") + "\n";

  writeFileSync(join(dayDir, "rollout-delta-test.jsonl"), lines);
  const res = tokenUsage("24h", { scope: "local" });
  // 真实增量应为 4000 + 600 = 4600 输入，900 + 100 = 1000 输出，1200 + 100 = 1300 缓存读
  assert.equal(res.totals.in, 4600, "Codex 累计值应按单调差分计算，不应翻倍虚增");
  assert.equal(res.totals.out, 1000);
  assert.equal(res.totals.cacheRead, 1300);
}));

test("hybrid token reconciliation deduplicates per (client, bucket) and credits extraSavedUsd", withTempEnv(async (home) => {
  const cfgDir = join(home, ".config", "magpie");
  const cacheDir = join(home, ".cache", "magpie");
  const claudeDir = join(home, ".claude", "projects", "proj-a");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });

  writeFileSync(join(cacheDir, "models.json"), JSON.stringify({
    anthropic: {
      models: {
        "claude-sonnet-4": { id: "claude-sonnet-4", cost: { input: 3, output: 15, cache_read: 0.3 } },
        "claude-opus-4": { id: "claude-opus-4", cost: { input: 15, output: 75, cache_read: 1.5 } },
      },
    },
  }));

  const now = Date.now();
  const hourMs = 3_600_000;
  const bucketNow = Math.floor(now / hourMs) * hourMs + 1000;
  const bucketPrev = bucketNow - hourMs;

  // 网关账簿记录了 bucketPrev 的 claude-sonnet-4（10000 in / 2000 out）
  writeFileSync(join(cfgDir, "usage.jsonl"), JSON.stringify({
    t: new Date(bucketPrev).toISOString(),
    agent: "claude",
    provider: "anthropic",
    model: "claude-sonnet-4",
    served: "claude-sonnet-4",
    in: 10000,
    out: 2000,
    cache_read: 0,
    status: 200,
  }) + "\n");

  // 本地转录同时含 bucketPrev（与网关重合，应被精确去重）与 bucketNow（直连新模型带 1,000,000 cache_read）
  const localLines = [
    JSON.stringify({
      type: "assistant",
      timestamp: new Date(bucketPrev + 5000).toISOString(),
      message: { model: "claude-sonnet-4", usage: { input_tokens: 10000, output_tokens: 2000, cache_read_input_tokens: 0 } },
    }),
    JSON.stringify({
      type: "assistant",
      timestamp: new Date(bucketNow).toISOString(),
      message: { model: "claude-opus-4", usage: { input_tokens: 5000, output_tokens: 1000, cache_read_input_tokens: 1_000_000 } },
    }),
  ].join("\n") + "\n";
  writeFileSync(join(claudeDir, "s1.jsonl"), localLines);

  const res = tokenUsage("24h", { scope: "all" });
  assert.equal(res.source, "hybrid");
  // 总计应等于 12000 (网关 bucketPrev) + 6000 (本地直连 bucketNow) = 18000（bucketPrev 未重复计算！）
  assert.equal(res.totals.total, 18000);
  assert.equal(res.reconciliation.overlapDedupedTokens, 12000);
  assert.equal(res.reconciliation.addedLocalTokens, 6000);
  assert.ok(res.cost.cacheSavedUsd > 10, `应把补入本地模型的缓存省钱计入 cacheSavedUsd，实际 ${res.cost.cacheSavedUsd}`);
}));

test("stale quotas (>30m) are flagged honestly and idle background processes stay off HUD main bar", withTempEnv(async (home) => {
  const cfgDir = join(home, ".config", "magpie");
  mkdirSync(cfgDir, { recursive: true });
  const now = Date.now();
  writeFileSync(join(cfgDir, "quotas.json"), JSON.stringify({
    "codex/a": {
      quota: {
        provider: "codex",
        name: "Codex",
        readAt: new Date(now - 2 * 60_000).toISOString(),
        windows: [{ name: "5h", used: 25 }],
      },
    },
    "claude/b": {
      quota: {
        provider: "claude",
        name: "Claude",
        readAt: new Date(now - 90 * 60_000).toISOString(),
        windows: [{ name: "5h", used: 80 }],
      },
    },
  }));

  const q = providerQuotas();
  const codexP = q.providers.find((p) => p.provider === "codex");
  const claudeP = q.providers.find((p) => p.provider === "claude");
  assert.equal(codexP.freshness, "fresh");
  assert.equal(codexP.stale, false);
  assert.equal(claudeP.freshness, "stale");
  assert.equal(claudeP.stale, true);
  assert.equal(q.staleCount, 1);
  assert.equal(quotaFreshness(now - 20 * 60_000, now).freshness, "aging");

  // 后台仅挂机进程（running=true 但 runningSessions=0）默认不上 HUD 主栏，收入 backgroundProcs
  const resolved = resolveHudEngines({
    agents: {
      agents: [
        { id: "antigravity", name: "Antigravity", installed: true, running: true, lastActiveMs: now - 8 * 86_400_000 },
        { id: "claude", name: "Claude Code", installed: true, running: true, lastActiveMs: now - 3 * 3600_000 },
      ],
    },
    state: {
      sessions: [],
      byClient: {
        antigravity: { total: 40, running: 0, waiting: 0, latestMs: now - 8 * 86_400_000 },
        claude: { total: 12, running: 0, waiting: 0, latestMs: now - 3 * 3600_000 },
      },
    },
    channel: { asks: [], sessions: [] },
    settings: sanitize({}),
  });
  assert.equal(resolved.shown.length, 0, "未工作的后台挂机进程不应默认自动上屏");
  assert.equal(resolved.backgroundProcs.length, 2, "后台挂机进程应收纳进已打开·空闲分组");
  assert.ok(resolved.backgroundProcs[0].proof.stage.includes("挂机"));
}));

test("HUD removes self-branding logo and defaults pet skin to realistic magpie", () => {
  const modeBar = readFileSync(join(ROOT, "webapp", "hud", "mode-bar.mjs"), "utf8");
  const modeDock = readFileSync(join(ROOT, "webapp", "hud", "mode-dock.mjs"), "utf8");
  const modeOrb = readFileSync(join(ROOT, "webapp", "hud", "mode-orb.mjs"), "utf8");
  assert.equal(modeBar.includes("bar-brand"), false, "mode-bar.mjs 不应再渲染 .bar-brand Logo");
  assert.equal(modeDock.includes("bar-brand"), false, "mode-dock.mjs 不应再渲染 .bar-brand Logo");
  assert.equal(modeOrb.includes('"鹊楼"'), false, "mode-orb.mjs 空闲态不应回退显示「鹊楼」字样");
  assert.equal(DEFAULTS.pet.skin, "real", "默认桌宠皮肤应为写实林间喜鹊 real");
});

test("network resilience: offline zero-fetch, blackout circuit-breaker and 9-dim Doctor self-healing", withTempEnv(async () => {
  // 1. 离线探测零请求
  let fetchCalls = 0;
  const countingFetch = async () => { fetchCalls++; throw new Error("should not call"); };
  const offSnap = await probeNetworkEnvironment({
    force: true,
    settings: { network: { profile: "offline", offlineMode: true } },
    fetchImpl: countingFetch,
  });
  assert.equal(offSnap.profile, "offline");
  assert.equal(fetchCalls, 0);

  // 2. 海外黑洞模拟：国内源成功 + 海外源失败 → 判定为 cn-direct 并熔断海外源
  const cnOnlyFetch = async (url) => {
    if (String(url).includes("npmmirror") || String(url).includes("aihot")) {
      return { ok: true, status: 200, text: async () => "{}" };
    }
    throw new Error("ETIMEDOUT blackhole");
  };
  const cnSnap = await probeNetworkEnvironment({
    force: true,
    settings: { network: { profile: "auto", offlineMode: false } },
    fetchImpl: cnOnlyFetch,
  });
  assert.equal(cnSnap.profile, "cn-direct");
  assert.equal(cnSnap.recommendedMirror, "cn");

  // 3. 连续 2 次失败后熔断器打开，9 维 Doctor 检出可自愈，healSystem 一键重置恢复
  recordNetworkFailure("aihot", "ETIMEDOUT");
  recordNetworkFailure("aihot", "ETIMEDOUT");
  recordNetworkFailure("hn", "ETIMEDOUT");
  recordNetworkFailure("hn", "ETIMEDOUT");
  recordNetworkFailure("hf", "ETIMEDOUT");
  recordNetworkFailure("hf", "ETIMEDOUT");
  assert.equal(isCircuitOpen("hn"), true, "连续 2 次失败应自动打开熔断器");

  // 熔断期间 getIntelSnapshot 应 0ms 跳过全部熔断源（不阻塞）
  const tIntel = performance.now();
  const intel = await getIntelSnapshot({
    settings: { intel: { enabled: true }, network: { profile: "cn-direct", offlineMode: false } },
    section: "briefing",
    fetchImpl: undefined,
  });
  const intelMs = performance.now() - tIntel;
  assert.ok(intel.network && intel.network.profile === "cn-direct");
  assert.ok(intelMs < 200, `全源熔断期间应毫秒级直接降级，实际 ${intelMs.toFixed(1)}ms`);
  assert.equal(intel.providersHealth.find((p) => p.id === "hn")?.status, "circuit-open");

  const docBefore = runDoctor({ env: process.env });
  assert.ok(docBefore.checks.length >= 9, `Doctor 应包含至少 9 维体检，实际 ${docBefore.checks.length}`);
  const netChk = docBefore.checks.find((c) => c.id === "network-connectivity");
  assert.equal(netChk.status, "warn");
  assert.equal(netChk.healable, true);

  const healed = healSystem({ env: process.env, restartDesktop: false });
  assert.equal(isCircuitOpen("hn"), false, "一键自愈应清空外网熔断冷却状态");
  assert.ok(healed.actions.some((a) => a.id === "network-connectivity" && a.status === "fixed"));
}, { offline: false }));

test("high-load stress: 520 sessions + 100,000 ledger rows + 100 concurrent requests without blocking", withTempEnv(async (home) => {
  const cfgDir = join(home, ".config", "magpie");
  const cacheDir = join(home, ".cache", "magpie");
  const claudeDir = join(home, ".claude", "projects", "stress-proj");
  mkdirSync(cfgDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });

  writeFileSync(join(cacheDir, "models.json"), JSON.stringify({
    openai: { models: { "gpt-5": { id: "gpt-5", cost: { input: 2, output: 8, cache_read: 0.2 } } } },
  }));

  // 1. 生成 520 个历史会话文件
  const sampleSession = JSON.stringify({ type: "user", message: { role: "user", content: "stress test session prompt" } }) + "\n";
  for (let i = 0; i < 520; i++) {
    writeFileSync(join(claudeDir, `sess-${String(i).padStart(4, "0")}.jsonl`), sampleSession);
  }

  // 2. 生成 100,000 行网关账簿（模拟重度用户 90 天流水，末尾 500 行落在最近 24h）
  const now = Date.now();
  const oldIso = new Date(now - 40 * 86_400_000).toISOString();
  const recentIso = new Date(now - 60_000).toISOString();
  const oldLine = `{"t":"${oldIso}","agent":"codex","provider":"openai","model":"gpt-5","served":"gpt-5","in":400,"out":100,"cache_read":50,"ms":420,"ttft_ms":120,"status":200}\n`;
  const recentLine = `{"t":"${recentIso}","agent":"codex","provider":"openai","model":"gpt-5","served":"gpt-5","in":800,"out":200,"cache_read":100,"ms":380,"ttft_ms":110,"status":200}\n`;
  const chunks = [];
  for (let i = 0; i < 99_500; i++) chunks.push(oldLine);
  for (let i = 0; i < 500; i++) chunks.push(recentLine);
  writeFileSync(join(cfgDir, "usage.jsonl"), chunks.join(""));

  // 3. 验证扫描与冷/热查询速度
  const sessRes = await listSessions();
  assert.equal(sessRes.total, 520);
  assert.equal(sessRes.sessions.length, 80, "列表按公平配额封顶 80，total 保留真实 520");

  // 首次热身建立增量账簿索引
  const tokWarm = tokenUsage("24h", { scope: "gateway" });
  assert.equal(tokWarm.totals.events, 500);
  assert.equal(tokWarm.totals.in, 500 * 800);

  // 4. 启动本地服务并打 100 并发混合请求压测
  const engine = await bridgeEngine();
  const svc = createPageService({ port: 0, engine });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const endpoints = [
      "/api/hud-snapshot?period=24h&scope=all",
      "/api/tokens?period=24h&scope=gateway",
      "/api/state",
      "/api/quotas",
      "/api/network",
    ];
    // 先对全部 5 个目标接口各预热 1 次，避免首命中冷路径抖动计入并发样本
    for (const ep of endpoints) {
      const pre = await fetch(`${base}${ep}`);
      assert.equal(pre.status, 200);
      await pre.text();
    }

    const concurrency = 100;
    const t0 = performance.now();
    const latencies = await Promise.all(
      Array.from({ length: concurrency }, async (_, idx) => {
        const st = performance.now();
        const r = await fetch(base + endpoints[idx % endpoints.length]);
        assert.equal(r.status, 200);
        await r.text();
        return performance.now() - st;
      }),
    );
    const totalWallMs = performance.now() - t0;
    latencies.sort((a, b) => a - b);
    const p99 = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.99))];
    assert.ok(p99 < 400, `${concurrency} 并发压测 P99 应低于 400ms，实际 ${p99.toFixed(1)}ms（总耗时 ${totalWallMs.toFixed(1)}ms）`);
    assert.ok(totalWallMs < 1500, `${concurrency} 并发压测总耗时应低于 1500ms，实际 ${totalWallMs.toFixed(1)}ms（P99 ${p99.toFixed(1)}ms）`);
  } finally {
    await svc.stop();
  }
}));
