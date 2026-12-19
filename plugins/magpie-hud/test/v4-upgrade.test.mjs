import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { tokenUsage, resetTokenCache } = await import("../lib/usage/tokens.mjs");
const { providerQuotas, resetProviderQuotaCache } = await import("../lib/usage/provider-quotas.mjs");
const { recommendQuotas } = await import("../lib/usage/recommendations.mjs");
const { sanitize, readSettings } = await import("../lib/settings.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { bridgeEngine } = await import("../lib/engine.mjs");
const { detectAgents, matchProcessName } = await import("../lib/agents.mjs");
const { LAUNCH_SPECS } = await import("../lib/launcher.mjs");
const { resolveHudEngines } = await import("../webapp/hud/engine-bar.mjs");
const { computeAdaptiveBudget, measureBarNaturalWidth } = await import("../webapp/hud/adaptive.mjs");
const { buildResetCarouselItems, shortUntil, upcomingResets } = await import("../webapp/shared/format.mjs");
const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function withTempHome(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "magpie-hud-v4-"));
    const keys = ["MAGPIE_AGENTS_HOME", "MAGPIE_HUD_SETTINGS", "MAGPIE_QUOTAS_JSON", "MAGPIE_USAGE_JSONL", "MAGPIE_HUD_DESKTOP"];
    const saved = {};
    for (const k of keys) saved[k] = process.env[k];
    process.env.MAGPIE_AGENTS_HOME = home;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    delete process.env.MAGPIE_HUD_SETTINGS;
    delete process.env.MAGPIE_QUOTAS_JSON;
    delete process.env.MAGPIE_USAGE_JSONL;
    resetTokenCache();
    resetProviderQuotaCache();
    try {
      await fn(home);
    } finally {
      resetTokenCache();
      resetProviderQuotaCache();
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

test("dual-scope tokens strictly separate gateway ledger from full local+gateway hybrid", withTempHome(async (home) => {
  const magDir = join(home, ".config", "magpie");
  mkdirSync(magDir, { recursive: true });
  const nowIso = new Date().toISOString();
  writeFileSync(
    join(magDir, "usage.jsonl"),
    JSON.stringify({ t: nowIso, agent: "codex", provider: "codex", model: "gpt-5", in: 1200, out: 300, cache_read: 400, status: 200, ttft_ms: 650 }) + "\n",
  );
  const agyDir = join(home, ".gemini", "antigravity", "brain", "sess-v4-1", ".system_generated", "logs");
  mkdirSync(agyDir, { recursive: true });
  writeFileSync(
    join(agyDir, "transcript.jsonl"),
    JSON.stringify({ type: "PLANNER_RESPONSE", created_at: nowIso, input_tokens: 5000, output_tokens: 1000, cache_read_tokens: 2000, model: "gemini-4-neon-high" }) + "\n",
  );

  const gw = tokenUsage("24h", { scope: "gateway" });
  assert.equal(gw.scope, "gateway");
  assert.equal(gw.source, "ledger");
  assert.equal(gw.totals.total, 1500);
  assert.ok(!gw.byClient.antigravity, "gateway scope excludes local direct antigravity");

  const all = tokenUsage("24h", { scope: "all" });
  assert.equal(all.scope, "all");
  assert.equal(all.source, "hybrid");
  assert.equal(all.totals.total, 7500);
  assert.ok(all.byClient.codex && all.byClient.antigravity);
  assert.equal(all.dualScope.gateway.total, 1500);
  assert.equal(all.dualScope.local.total, 6000);
  assert.ok(all.peakHour && all.peakHour.total >= 6000);
}));

test("providerQuotas parses limit-notices.json and credits-daily.json, and recommendQuotas flags 429 rateLimited", withTempHome(async (home) => {
  const magDir = join(home, ".config", "magpie");
  mkdirSync(magDir, { recursive: true });
  const nowIso = new Date().toISOString();
  writeFileSync(join(magDir, "quotas.json"), JSON.stringify({
    "zcode/acc1": { quota: { provider: "zcode", name: "ZCode", user: "acc1", readAt: nowIso, windows: [{ name: "Monthly", used: 0, limit: 100 }] } },
    "kiro/acc2": { quota: { provider: "kiro", name: "Kiro", user: "acc2", readAt: nowIso, windows: [{ name: "Credits", used: 10, limit: 50 }] } },
  }));
  writeFileSync(join(magDir, "limit-notices.json"), JSON.stringify({
    "zcode@acc1": { key: "zcode@acc1", why: "quota", status: 429, error: "ZCode: exceed quota limit", at: nowIso },
  }));
  writeFileSync(join(magDir, "credits-daily.json"), JSON.stringify({
    "kiro|acc2|Credits": { since: "2026-12-01", last: { used: 10, total: 50, at: nowIso } },
  }));

  const q = providerQuotas();
  assert.equal(q.limitNotices.length, 1);
  assert.equal(q.limitNotices[0].provider, "zcode");
  assert.equal(q.limitNotices[0].status, 429);
  assert.equal(q.creditsDaily["kiro|acc2|Credits"].last.used, 10);

  const rec = recommendQuotas(q);
  assert.equal(rec.rateLimited.length, 1);
  assert.equal(rec.rateLimited[0].provider, "zcode");
  assert.ok(rec.atRisk.some((w) => w.provider === "zcode" && w.rateLimited));
}));

test("v4 settings default to active-only HUD and sanitize hudPinnedAgents, usageScope, receiptTheme", withTempHome(async () => {
  const def = readSettings();
  assert.equal(def.hudShowOnlyActive, true);
  assert.deepEqual(def.hudPinnedAgents, []);
  assert.equal(def.usageScope, "all");
  assert.equal(def.receiptTheme, "thermal");

  const clean = sanitize({
    hudPinnedAgents: ["Claude", "bad id!", "codex", "claude"],
    usageScope: "gateway",
    receiptTheme: "cyber",
  });
  assert.deepEqual(clean.hudPinnedAgents, ["claude", "codex"]);
  assert.equal(clean.usageScope, "gateway");
  assert.equal(clean.receiptTheme, "cyber");
  assert.equal(def.updates.autoCheck, true);
  assert.equal(def.updates.mode, "notify");
  assert.equal(def.updates.checkIntervalHours, 6);
  const badUpd = sanitize({ updates: { mode: "evil", checkIntervalHours: 99, useMirror: "bogus", ignoredVersion: "not valid!" } });
  assert.equal(badUpd.updates.mode, "notify");
  assert.equal(badUpd.updates.checkIntervalHours, 6);
  assert.equal(badUpd.updates.useMirror, "auto");
  assert.equal(badUpd.updates.ignoredVersion, "");
  const okUpd = sanitize({ updates: { mode: "auto", checkIntervalHours: 24, useMirror: "cn", ignoredVersion: "v0.3.9" } });
  assert.equal(okUpd.updates.mode, "auto");
  assert.equal(okUpd.updates.checkIntervalHours, 24);
  assert.equal(okUpd.updates.useMirror, "cn");
  assert.equal(okUpd.updates.ignoredVersion, "0.3.9");
}));

test("pageservice serves /api/hud-snapshot quickly and pushes SSE settings event on /api/events", withTempHome(async (home) => {
  const engine = await bridgeEngine();
  const svc = createPageService({ port: 0, engine });
  const port = await svc.start();
  try {
    const t0 = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/hud-snapshot?period=24h&scope=all`);
    const snap = await res.json();
    const elapsed = Date.now() - t0;
    assert.equal(res.status, 200);
    assert.ok(elapsed < 3000, `hud-snapshot took ${elapsed}ms`);
    assert.ok(snap.settings && snap.channel && snap.quotas && snap.tokens && snap.agents);

    const adaptRes = await fetch(`http://127.0.0.1:${port}/hud/adaptive.mjs`);
    assert.equal(adaptRes.status, 200);
    assert.match(adaptRes.headers.get("content-type") || "", /text\/javascript/);

    const ac = new AbortController();
    const sseRes = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: ac.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const dec = new TextDecoder();
    const chunk1 = await reader.read();
    const txt1 = dec.decode(chunk1.value);
    assert.match(txt1, /event: hello/);

    await fetch(`http://127.0.0.1:${port}/api/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hudShowOnlyActive: false }),
    });
    const chunk2 = await reader.read();
    const txt2 = dec.decode(chunk2.value);
    assert.match(txt2, /event: settings/);
    ac.abort();
  } finally {
    await svc.stop();
  }
}));

test("opacity range accepts 0.25–1, resolveHudEngines filters obsidian & 3min stale done, and Rust shell disables Win11 undecorated shadow", () => {
  assert.equal(sanitize({ opacity: 0.25 }).opacity, 0.25);
  assert.equal(sanitize({ opacity: 0.1 }).opacity, 0.25);

  const now = Date.now();
  const baseAgents = {
    agents: [
      { id: "obsidian", name: "Obsidian", installed: true, running: true },
      { id: "codex", name: "Codex", installed: true, running: false },
      { id: "claude", name: "Claude Code", installed: true, running: false },
    ],
  };
  const baseState = {
    sessions: [],
    byClient: {
      codex: { total: 2, running: 0, waiting: 0, latestMs: now - 60_000 },
      claude: { total: 3, running: 0, waiting: 0, latestMs: now - 5 * 60_000 },
    },
  };

  const resDefault = resolveHudEngines({
    agents: baseAgents,
    state: baseState,
    channel: { asks: [], sessions: [] },
    settings: sanitize({ hudShowOnlyActive: true }),
  });
  const codex = resDefault.all.find((e) => e.id === "codex");
  const claude = resDefault.all.find((e) => e.id === "claude");
  assert.equal(codex?.status, "done", "1 minute ago stays done");
  assert.equal(claude?.status, "idle", "5 minutes ago drops to idle beyond 3m window");
  assert.ok(!resDefault.shown.some((e) => e.id === "obsidian"), "obsidian excluded when unpinned");
  assert.ok(!resDefault.shown.some((e) => e.id === "claude"), "stale 5m idle claude excluded from active HUD");

  const resPinned = resolveHudEngines({
    agents: baseAgents,
    state: baseState,
    channel: { asks: [], sessions: [] },
    settings: sanitize({ hudShowOnlyActive: true, hudPinnedAgents: ["obsidian"] }),
  });
  assert.ok(resPinned.shown.some((e) => e.id === "obsidian"), "obsidian included when explicitly pinned");

  const rustWinSrc = ["main.rs", "hud_window.rs", "pet_window.rs"]
    .map((f) => readFileSync(join(PLUGIN_ROOT, "desktop-rust", "src", f), "utf8"))
    .join("\n");
  const shadowCalls = rustWinSrc.match(/\.with_undecorated_shadow\(false\)/g) ?? [];
  assert.ok(shadowCalls.length >= 2, "HUD, Pet, and selftest builders must disable undecorated shadow");
  const noRedirCalls = rustWinSrc.match(/\.with_no_redirection_bitmap\(true\)/g) ?? [];
  assert.ok(noRedirCalls.length >= 3, "HUD, Pet, and selftest builders must enable WS_EX_NOREDIRECTIONBITMAP");

  const platformRs = readFileSync(join(PLUGIN_ROOT, "desktop-rust", "src", "platform.rs"), "utf8");
  assert.doesNotMatch(platformRs, /DWMNCRP_DISABLED/, "must not disable DWM NC rendering which triggers Win7 basic frame");
  assert.doesNotMatch(platformRs, /DwmEnableBlurBehindWindow/, "must not use legacy DwmEnableBlurBehindWindow with WS_EX_NOREDIRECTIONBITMAP");
  assert.match(platformRs, /WS_EX_NOREDIRECTIONBITMAP/);
  assert.match(platformRs, /WS_CAPTION/);
  assert.match(platformRs, /WS_POPUP/);
  assert.match(platformRs, /DWMWCP_DONOTROUND/);
  assert.match(platformRs, /DWMWA_COLOR_NONE/);
});

test("matchProcessName rejects unrelated web wrappers, launcher supports MSIX Codex, and resolveHudEngines orders recent activity first", () => {
  assert.equal(matchProcessName("Antigravity.exe"), "antigravity");
  assert.equal(matchProcessName("Codex.exe"), "codex");
  assert.equal(matchProcessName("claude.exe"), "claude");
  assert.equal(matchProcessName("gemini.exe"), "gemini");
  assert.equal(matchProcessName("claudeweb-win32-x64.exe"), null);
  assert.equal(matchProcessName("gemini-web2api-go.exe"), null);
  assert.equal(matchProcessName("obsidian-prism-watcher.exe"), null);

  assert.ok(LAUNCH_SPECS.codex.winAppId, "Codex launcher must include MSIX winAppId");
  assert.equal(LAUNCH_SPECS.codex.winAppxName, "OpenAI.Codex");

  const now = Date.now();
  const res = resolveHudEngines({
    agents: {
      agents: [
        { id: "codex", name: "Codex", installed: true, running: true, lastActiveMs: now },
        { id: "antigravity", name: "Antigravity", installed: true, running: true, lastActiveMs: now },
      ],
    },
    state: {
      sessions: [],
      byClient: {
        codex: { total: 69, running: 0, waiting: 0, latestMs: now - 3600_000 },
        antigravity: { total: 47, running: 0, waiting: 0, latestMs: now - 45_000 },
      },
    },
    channel: { asks: [], sessions: [] },
    settings: sanitize({ hudShowOnlyActive: true }),
  });
  const codex = res.all.find((e) => e.id === "codex");
  const agy = res.all.find((e) => e.id === "antigravity");
  assert.equal(codex?.status, "online", "running idle app without recent session write stays online, not blue done");
  assert.equal(agy?.status, "done", "real recent session write within 3m is marked done");

  const resOnlineSort = resolveHudEngines({
    agents: {
      agents: [
        { id: "codex", name: "Codex", installed: true, running: true },
        { id: "antigravity", name: "Antigravity", installed: true, running: true },
      ],
    },
    state: {
      sessions: [],
      byClient: {
        codex: { total: 69, running: 0, waiting: 0, latestMs: now - 7_200_000 },
        antigravity: { total: 47, running: 0, waiting: 0, latestMs: now - 300_000 },
      },
    },
    channel: { asks: [], sessions: [] },
    settings: sanitize({ hudShowOnlyActive: true }),
  });
  assert.equal(resOnlineSort.shown.length, 0, "idle background processes stay off HUD main bar by default");
  assert.equal(resOnlineSort.backgroundProcs[0]?.id, "antigravity", "more recently active online agent ranks ahead of stale background-resident app");

  const resOnlineShown = resolveHudEngines({
    agents: {
      agents: [
        { id: "codex", name: "Codex", installed: true, running: true },
        { id: "antigravity", name: "Antigravity", installed: true, running: true },
      ],
    },
    state: {
      sessions: [],
      byClient: {
        codex: { total: 69, running: 0, waiting: 0, latestMs: now - 7_200_000 },
        antigravity: { total: 47, running: 0, waiting: 0, latestMs: now - 300_000 },
      },
    },
    channel: { asks: [], sessions: [] },
    settings: sanitize({ hudShowOnlyActive: true, hudShowBackgroundProcs: true }),
  });
  assert.equal(resOnlineShown.shown[0]?.id, "antigravity", "when hudShowBackgroundProcs is enabled, recently active online agent ranks first");
});

test("shortUntil and upcomingResets format and sort reset forecasts accurately", () => {
  const now = Date.now();
  assert.equal(shortUntil(now - 1000), "即将重置");
  assert.equal(shortUntil(now + 25 * 60_000), "25m重置");
  assert.equal(shortUntil(now + 5 * 3600_000), "5.0h重置");
  assert.equal(shortUntil(now + 10 * 86_400_000), "10d重置");

  const list = upcomingResets({
    providers: [
      {
        provider: "codex",
        name: "Codex",
        windows: [{ name: "30 days", percent: 100, resetsAt: new Date(now + 20 * 86_400_000).toISOString() }],
      },
      {
        provider: "marvis",
        name: "Marvis",
        windows: [{ name: "令牌用量", percent: 0, resetsAt: new Date(now + 2 * 3600_000).toISOString() }],
      },
      {
        provider: "drift-ignored",
        drift: true,
        windows: [{ name: "bad", percent: 99, resetsAt: new Date(now + 60_000).toISOString() }],
      },
    ],
  }, 4);
  assert.equal(list.length, 2);
  assert.equal(list[0].provider, "marvis");
  assert.equal(list[1].provider, "codex");
});

test("computeAdaptiveBudget scales cleanly across compact, FHD, wide, and vertical screens", () => {
  const cases = [
    { w: 1280, h: 720, expectTier: "compact" },
    { w: 1440, h: 900, expectTier: "standard" },
    { w: 1920, h: 1080, expectTier: "standard" },
    { w: 2560, h: 1440, expectTier: "wide" },
    { w: 1080, h: 1920, expectTier: "compact" },
  ];
  for (const c of cases) {
    const b = computeAdaptiveBudget(c.w, c.h);
    assert.equal(b.tier, c.expectTier);
    assert.ok(b.barMaxW <= 740 && b.barMaxW >= 420 && b.barMaxW <= c.w, `${c.w}x${c.h} barMaxW=${b.barMaxW}`);
    assert.ok(b.dockMaxH <= 480 && b.dockMaxH >= 260, `${c.w}x${c.h} dockMaxH=${b.dockMaxH}`);
    assert.ok(b.drawerMaxH <= 440 && b.drawerMaxH >= 240, `${c.w}x${c.h} drawerMaxH=${b.drawerMaxH}`);
    assert.ok(b.notchMaxW <= 660 && b.notchMaxW >= 440, `${c.w}x${c.h} notchMaxW=${b.notchMaxW}`);
  }
});

test("buildResetCarouselItems merges providers + upcomingResets with critical/reset-soon priority and single-provider multi-window support", () => {
  const now = Date.now();
  const providers = [
    { provider: "codex", name: "Codex", window: "Monthly", usedPct: 100, resetsAt: new Date(now + 20 * 86_400_000).toISOString() },
    { provider: "kiro", name: "Kiro", window: "Credits", usedPct: 40, resetsAt: null },
    { provider: "claude", name: "Claude", window: "5h", usedPct: 60, resetsAt: new Date(now + 4 * 3600_000).toISOString() },
  ];
  const quotas = {
    providers: [
      { provider: "codex", name: "Codex", windows: [{ name: "Monthly", percent: 100, resetsAt: new Date(now + 20 * 86_400_000).toISOString() }] },
      { provider: "marvis", name: "Marvis", windows: [{ name: "Token", percent: 12, resetsAt: new Date(now + 3600_000).toISOString() }] },
      { provider: "claude", name: "Claude", windows: [{ name: "5h", percent: 60, resetsAt: new Date(now + 4 * 3600_000).toISOString() }] },
      { provider: "drift-x", drift: true, windows: [{ name: "Bad", percent: 99, resetsAt: new Date(now + 60_000).toISOString() }] },
    ],
  };

  const items = buildResetCarouselItems(providers, quotas, { limit: 10 });
  assert.deepEqual(
    items.map((x) => x.provider),
    ["codex", "marvis", "claude", "kiro"],
    "tier 0 (>=90%) first, then soonest reset (marvis 1h < claude 4h), then non-reset quota provider (kiro), ignoring drift",
  );
  assert.equal(buildResetCarouselItems(providers, quotas, { limit: 2 }).length, 2);

  const singleQuotas = {
    providers: [
      {
        provider: "claude",
        name: "Claude",
        windows: [
          { name: "5h", percent: 35, resetsAt: new Date(now + 2 * 3600_000).toISOString() },
          { name: "7d", percent: 50, resetsAt: new Date(now + 5 * 86_400_000).toISOString() },
        ],
      },
    ],
  };
  const singleProviders = [
    { provider: "claude", name: "Claude", window: "7d", usedPct: 50, resetsAt: new Date(now + 5 * 86_400_000).toISOString() },
  ];
  const multiWin = buildResetCarouselItems(singleProviders, singleQuotas, { limit: 10 });
  assert.equal(multiWin.length, 2);
  assert.deepEqual(multiWin.map((x) => x.window), ["5h", "7d"]);
});

test("measureBarNaturalWidth computes shrink-wrap width without ratcheting from stretched container and hud.css enforces fit-content + carousel styles", () => {
  const mkNode = (w, extra = {}) => ({
    offsetWidth: w,
    getBoundingClientRect: () => ({ width: w }),
    hidden: false,
    className: "",
    ...extra,
  });

  const makeMockHead = (chipWidths, stretchedWrapWidth = 420) => {
    const strip = mkNode(stretchedWrapWidth, {
      className: "eng-strip",
      children: chipWidths.map((w) => mkNode(w, { className: "eng-chip labeled" })),
    });
    const scrollWrap = mkNode(stretchedWrapWidth, {
      className: "eng-scroll-wrap",
      children: [
        mkNode(16, { className: "eng-scroll-btn prev", hidden: true }),
        strip,
        mkNode(16, { className: "eng-scroll-btn next", hidden: true }),
      ],
    });
    return mkNode(620, {
      className: "bar-head",
      children: [
        mkNode(24, { className: "bar-brand" }),
        scrollWrap,
        mkNode(1, { className: "bar-sep" }),
        mkNode(86, { className: "bar-tok" }),
        mkNode(134, { className: "bar-quotas" }),
        mkNode(26, { className: "bar-icon-btn" }),
        mkNode(26, { className: "bar-icon-btn" }),
      ],
    });
  };

  const w1 = measureBarNaturalWidth(makeMockHead([66], 420), { minW: 240, maxW: 640 });
  const w3 = measureBarNaturalWidth(makeMockHead([66, 74, 72], 420), { minW: 240, maxW: 640 });
  const wMany = measureBarNaturalWidth(makeMockHead([72, 72, 72, 72, 72, 72, 72, 72], 600), { minW: 240, maxW: 640 });

  assert.ok(w1 < w3, `1-chip width (${w1}) must shrink strictly below 3-chip width (${w3}) despite identical stretched wrap`);
  assert.ok(w1 < 480, `1-chip bar (${w1}) should not bloat near 600px`);
  assert.equal(wMany, 640, "overflowing chips clamp cleanly at maxW");

  const hudCss = readFileSync(join(PLUGIN_ROOT, "webapp", "hud.css"), "utf8");
  assert.match(hudCss, /\.bar-shell\.is-collapsed\s*\{[\s\S]*width:\s*fit-content/);
  assert.match(hudCss, /\.bq-pager\s*\{/);
  assert.match(hudCss, /@keyframes\s+bq-tick-in/);
  assert.match(hudCss, /\.bq-mid\s+\.mh-meter\s*\{[\s\S]*width:\s*52px/);
  assert.match(hudCss, /\.bar-shell\.dock-bottom\s+\.hud-drawer/);

  // 四边磁吸与底部停靠配置校验
  const edgeSan = sanitize({
    position: "bottom-center",
    edgeSnap: true,
    edgeSnapThreshold: 40,
    edgeAutoOrient: false,
    edgeSnapEdges: { left: false, bottom: true },
  });
  assert.equal(edgeSan.position, "bottom-center");
  assert.equal(edgeSan.edgeSnap, true);
  assert.equal(edgeSan.edgeSnapThreshold, 40);
  assert.equal(edgeSan.edgeAutoOrient, false);
  assert.equal(edgeSan.edgeSnapEdges.left, false);
  assert.equal(edgeSan.edgeSnapEdges.right, true);
  assert.equal(edgeSan.edgeSnapEdges.bottom, true);
});

function withDomShim(fn) {
  return async () => {
    const saved = {
      document: globalThis.document,
      window: globalThis.window,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      getComputedStyle: globalThis.getComputedStyle,
    };

    const matchesSelector = (node, sel) => {
      if (!node || !sel) return false;
      for (const rawPart of String(sel).split(",")) {
        const part = rawPart.trim();
        if (!part) continue;
        if (part.startsWith(".")) {
          const cls = part.slice(1);
          if (node.classList?.contains(cls)) return true;
        } else if (part.startsWith("[") && part.endsWith("]")) {
          const m = part.match(/^\[([^=\]]+)(?:=['"]?([^'"\]]+)['"]?)?\]$/);
          if (m) {
            const val = node.getAttribute?.(m[1]);
            if (m[2] != null ? val === m[2] : val != null) return true;
          }
        } else if (node.tagName === part.toLowerCase()) {
          return true;
        }
      }
      return false;
    };

    const makeNode = (tagName = "div") => {
      const attrs = new Map();
      const listeners = new Map();
      let clsStr = "";
      const node = {
        tagName: String(tagName).toLowerCase(),
        children: [],
        dataset: {},
        style: {
          setProperty(k, v) { this[k] = String(v); },
        },
        textContent: "",
        title: "",
        type: "",
        hidden: false,
        value: "",
        min: "",
        max: "",
        step: "",
        id: "",
        placeholder: "",
        disabled: false,
        offsetWidth: 72,
        offsetHeight: 28,
        clientWidth: 200,
        scrollWidth: 200,
        clientHeight: 160,
        scrollHeight: 160,
        scrollLeft: 0,
        scrollTop: 0,
        scrollBy() {},
        get className() { return clsStr; },
        set className(v) { clsStr = String(v ?? ""); },
        classList: {
          _tokens() { return clsStr.split(/\s+/).filter(Boolean); },
          contains(c) { return this._tokens().includes(c); },
          add(...cs) {
            const set = new Set(this._tokens());
            for (const c of cs) if (c) set.add(c);
            clsStr = [...set].join(" ");
          },
          remove(...cs) {
            const drop = new Set(cs);
            clsStr = this._tokens().filter((c) => !drop.has(c)).join(" ");
          },
          toggle(c, force) {
            const has = this.contains(c);
            const want = typeof force === "boolean" ? force : !has;
            if (want) this.add(c);
            else this.remove(c);
            return want;
          },
        },
        append(...items) {
          for (const it of items) {
            if (it == null) continue;
            node.children.push(typeof it === "string" ? makeText(it) : it);
          }
        },
        replaceChildren(...items) {
          node.children = [];
          node.append(...items);
        },
        setAttribute(k, v) { attrs.set(String(k), String(v)); },
        getAttribute(k) { return attrs.get(String(k)) ?? null; },
        addEventListener(evt, handler) {
          const list = listeners.get(evt) || [];
          list.push(handler);
          listeners.set(evt, list);
        },
        dispatchEvent(ev) {
          const type = typeof ev === "string" ? ev : ev?.type;
          const payload = typeof ev === "object" && ev ? ev : { type };
          if (!payload.target) payload.target = node;
          if (!payload.stopPropagation) payload.stopPropagation = () => {};
          if (!payload.preventDefault) payload.preventDefault = () => {};
          for (const fn of listeners.get(type) || []) fn(payload);
        },
        click() { node.dispatchEvent("click"); },
        closest(sel) { return matchesSelector(node, sel) ? node : null; },
        matches(sel) { return matchesSelector(node, sel); },
        querySelectorAll(sel) {
          const out = [];
          const visit = (n) => {
            for (const ch of n.children || []) {
              if (matchesSelector(ch, sel)) out.push(ch);
              visit(ch);
            }
          };
          visit(node);
          return out;
        },
        querySelector(sel) {
          return node.querySelectorAll(sel)[0] || null;
        },
        getBoundingClientRect() {
          return { left: 0, top: 0, right: 72, bottom: 28, width: 72, height: 28 };
        },
      };
      return node;
    };

    const makeText = (text) => ({ tagName: "#text", textContent: String(text ?? ""), children: [] });
    const body = makeNode("body");
    const docEl = makeNode("html");
    docEl.classList.add("static");

    globalThis.document = {
      documentElement: docEl,
      body,
      createElement: (tag) => makeNode(tag),
      createElementNS: (_ns, tag) => makeNode(tag),
      createTextNode: (txt) => makeText(txt),
      getElementById: () => makeNode("div"),
    };
    globalThis.window = {
      innerWidth: 1440,
      innerHeight: 900,
      screen: { availWidth: 1440, availHeight: 900 },
    };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.getComputedStyle = () => ({});

    try {
      await fn({ makeNode });
    } finally {
      const { stopCarousel } = await import("../webapp/hud/adaptive.mjs");
      for (const id of ["bar-quota", "notch-quota", "dock-quota"]) stopCarousel(id);
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    }
  };
}

test("HUD Bar/Notch/Dock/Orb expand drawer and agent chip click render cleanly with resets + official alerts", withDomShim(async ({ makeNode }) => {
  const { renderBarMode, buildDrawer } = await import("../webapp/hud/mode-bar.mjs");
  const { renderNotchMode } = await import("../webapp/hud/mode-notch.mjs");
  const { renderDockMode } = await import("../webapp/hud/mode-dock.mjs");
  const { renderOrbMode } = await import("../webapp/hud/mode-orb.mjs");

  const future1 = new Date(Date.now() + 2 * 3600_000).toISOString();
  const future2 = new Date(Date.now() + 26 * 3600_000).toISOString();
  let toggleCalls = 0;
  let selectCalls = [];

  const ctx = {
    mode: "bar",
    budget: computeAdaptiveBudget(1440, 900),
    settings: {
      quotaPolarity: "remaining",
      position: "top-center",
      opacity: 0.94,
      intel: { injectHudCarousel: true },
    },
    state: {
      total: 1,
      sessions: [
        { id: "antigravity:s1", client: "antigravity", title: "Fix HUD drawer", state: "running", mtimeMs: Date.now() },
      ],
    },
    tokens: {
      scope: "all",
      totals: { total: 8_400_000, in: 7_000_000, out: 1_400_000, cacheRead: 5_000_000, cacheHitRate: 0.72 },
      cost: { usd: 0.42 },
    },
    quotas: {
      providers: [
        {
          provider: "claude",
          name: "Claude",
          windows: [{ name: "5h", percent: 35, resetsAt: future1 }],
        },
        {
          provider: "codex",
          name: "Codex",
          windows: [{ name: "7d", percent: 80, resetsAt: future2 }],
        },
      ],
    },
    providers: [
      { provider: "claude", name: "Claude", window: "5h", usedPct: 35, resetsAt: future1 },
      { provider: "codex", name: "Codex", window: "7d", usedPct: 80, resetsAt: future2 },
    ],
    channel: { asks: [] },
    recommendations: { atRisk: [], rateLimited: [], alternatives: [] },
    agents: { agents: [] },
    engines: {
      all: [
        { id: "antigravity", name: "Antigravity", short: "AGY", color: "#818cf8", status: "working", runningSessions: 1, totalSessions: 5, waitingCount: 0, runningProc: true },
        { id: "codex", name: "Codex", short: "Codex", color: "#34d399", status: "idle", runningSessions: 0, totalSessions: 2, waitingCount: 0, runningProc: false },
      ],
      shown: [
        { id: "antigravity", name: "Antigravity", short: "AGY", color: "#818cf8", status: "working", runningSessions: 1, totalSessions: 5, waitingCount: 0, runningProc: true },
      ],
      inactiveInstalled: [
        { id: "codex", name: "Codex", short: "Codex", color: "#34d399", status: "idle", runningSessions: 0, totalSessions: 2, waitingCount: 0, runningProc: false },
      ],
    },
    intelResets: {
      pendingCount: 1,
      agreedCount: 1,
      providers: [
        {
          provider: "antigravity",
          short: "AGY",
          label: "Antigravity · Gemini",
          pending: [{ id: "agy-p1", windowText: "预计 2h 后重置", quote: "Resetting Gemini quotas soon" }],
          latest: { confirmTime: "12/01 14:19", quote: "Completed" },
          comparison: { consensus: "agreed", note: "AIHOT 与 Si Reset 一致" },
        },
      ],
    },
    sessions: [
      { id: "antigravity:s1", client: "antigravity", title: "Fix HUD drawer", state: "running", mtimeMs: Date.now() },
    ],
    expanded: false,
    selectedEngine: null,
    offline: false,
    onToggleExpand: () => { toggleCalls++; },
    onSelectEngine: (id) => { selectCalls.push(id); },
    onLaunchEngine: () => {},
    onLaunchSession: () => {},
    onDrag: () => {},
    onSwitchMode: () => {},
    onOpenPanel: () => {},
    onOpenIntel: () => {},
    onOpenSession: () => {},
    onAnswered: () => {},
    onRefresh: () => {},
  };

  const root = makeNode("div");

  // Collapsed bar renders and wires click handlers for Agent chip & dropdown button
  const collapsedHint = renderBarMode(root, { ...ctx, expanded: false, selectedEngine: null });
  assert.ok(collapsedHint.w > 0);
  const engChip = root.querySelector(".eng-chip");
  assert.ok(engChip, "collapsed bar renders Agent chip");
  engChip.click();
  assert.deepEqual(selectCalls, ["antigravity"]);

  const iconBtns = root.querySelectorAll(".bar-icon-btn");
  assert.ok(iconBtns.length >= 1, "v8 collapsed bar keeps single clean expand button");
  iconBtns[iconBtns.length - 1].click();
  assert.equal(toggleCalls, 1);

  // Expanded bar with upcomingResets & official alerts renders full drawer cleanly
  const expandedHint = renderBarMode(root, { ...ctx, expanded: true, selectedEngine: null });
  assert.ok(expandedHint.w >= 400);
  assert.ok(root.querySelector(".hud-drawer"), "expanded bar attaches .hud-drawer");
  assert.ok(root.querySelector(".hd-top-ctrl"), "drawer mounts top single-row quick control bar");
  assert.ok(root.querySelector(".hd-tabs"), "drawer mounts dual-tab navigation");
  assert.ok(root.querySelector(".hd-reset-list"), "drawer renders .hd-reset-list via upcomingResets");
  assert.ok(root.querySelector(".hd-intel-grid"), "drawer renders official reset comparison grid");

  // Expanded bar focused on a single Agent (chip click state) renders spotlight cleanly
  renderBarMode(root, { ...ctx, expanded: true, selectedEngine: "antigravity" });
  assert.ok(root.querySelector(".hd-spotlight"), "clicking Agent chip renders .hd-spotlight drawer");

  // Direct buildDrawer & Notch mode + legacy compat shims (orb/dock delegate cleanly to bar)
  const directDrawer = buildDrawer(ctx);
  assert.ok(directDrawer.querySelector(".hd-reset-list"));
  renderNotchMode(root, { ...ctx, mode: "notch", expanded: false });
  const notchTele = root.querySelector(".bar-mini-tele");
  assert.ok(notchTele, "notch renders compact micro-ring telemetry capsule");
  assert.ok(notchTele.querySelector("svg")?.getAttribute?.("class")?.includes("micro-ring"), "notch telemetry renders SVG micro progress ring");
  renderNotchMode(root, { ...ctx, mode: "notch", expanded: true, selectedEngine: "antigravity" });
  assert.ok(root.querySelector(".hud-drawer"), "notch expanded renders shared drawer");

  // Vertical rail (mode-dock) renders compact 62px vertical bar when docked left/right, and expands drawer cleanly
  const verticalDockHint = renderDockMode(root, { ...ctx, mode: "bar", settings: { ...ctx.settings, position: "left" }, expanded: false });
  assert.equal(verticalDockHint.vertical, true, "dock renders vertical rail");
  assert.ok(verticalDockHint.w >= 54 && verticalDockHint.w <= 68, `collapsed vertical rail width should be ~62px, got ${verticalDockHint.w}`);
  assert.ok(root.querySelector(".vbar-shell"), "vertical rail renders .vbar-shell");
  assert.ok(root.querySelector(".bar-mini-tele"), "vertical rail renders micro telemetry capsule");
  const verticalExpandedHint = renderDockMode(root, { ...ctx, mode: "bar", settings: { ...ctx.settings, position: "right" }, expanded: true });
  assert.ok(verticalExpandedHint.w >= 360, "expanded vertical rail opens side drawer");
  assert.ok(root.querySelector(".hud-drawer"), "expanded vertical rail attaches .hud-drawer");
  renderOrbMode(root, { ...ctx, mode: "orb", expanded: false });
  assert.ok(root.querySelector(".bar-shell"), "legacy orb shim delegates to bar mode");
}));

test("all webapp ES modules have valid named imports matching exports", () => {
  const webappRoot = join(PLUGIN_ROOT, "webapp");
  const files = [];
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (p.endsWith(".mjs")) files.push(p);
    }
  };
  walk(webappRoot);
  assert.ok(files.length >= 20);

  const exportsMap = new Map();
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const ex = new Set();
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
      ex.add(m[1]);
    }
    for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
      for (const part of m[1].split(",")) {
        const nm = part.trim().split(/\s+as\s+/).pop().trim();
        if (nm) ex.add(nm);
      }
    }
    exportsMap.set(f, ex);
  }

  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*["']([^"']+)["']/g)) {
      const target = join(dirname(f), m[2]);
      const ex = exportsMap.get(target);
      assert.ok(ex, `Import target ${m[2]} in ${f} must exist`);
      for (const part of m[1].split(",")) {
        const raw = part.trim();
        if (!raw) continue;
        const orig = raw.split(/\s+as\s+/)[0].trim();
        assert.ok(ex.has(orig), `${orig} imported by ${f} must be exported by ${target}`);
      }
    }
  }
});
