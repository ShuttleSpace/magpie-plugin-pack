// 桌面 HUD 主控制器 v3.0：
//   - 统一消费 /api/settings、/api/channel、/api/state、/api/quotas、/api/tokens、/api/recommendations、/api/agents
//   - 支持四大形态：bar（标准屏灵动药丸）/ notch（刘海双翼融合）/ orb（圆形多 Engine 星环）/ dock（侧边竖条）
//   - 支持实时通知 + Web Audio 音效调度、单 Engine 筛选、以及一键打开/前置目标 Agent 应用
import { api, pageUrl } from "../shared/api.mjs";
import { effectiveTheme, summarizeProviders } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { dispatchAlert } from "../shared/notify-center.mjs";
import { computeAdaptiveBudget, measureBarNaturalWidth, stopCarousel } from "./adaptive.mjs";
import { resolveHudEngines } from "./engine-bar.mjs";
import { renderBarMode } from "./mode-bar.mjs";
import { renderNotchMode } from "./mode-notch.mjs";
import { renderOrbMode } from "./mode-orb.mjs";
import { renderDockMode } from "./mode-dock.mjs";

const root = document.getElementById("hud-root");
const params = new URLSearchParams(location.search);
if (params.get("anim") === "0") document.documentElement.classList.add("static");

const bridge = (() => {
  try {
    if (typeof window.ipc?.postMessage === "function") {
      return { ok: true, post: (msg) => window.ipc.postMessage(JSON.stringify(msg)) };
    }
  } catch { /* ignore */ }
  return { ok: false, post: () => {} };
})();

let expanded = params.get("expand") === "1";
let selectedEngine = null;
let modeOverride = params.get("mode");
let readySignaled = false;
let sseConnected = false;
let lastResize = null;
let lastRenderedMode = null;
let lastRenderSig = "";
let deferredRender = false;
let triggerMorph = false;
let store = {
  state: null,
  quotas: null,
  tokens: null,
  channel: null,
  settings: null,
  recommendations: null,
  agents: null,
  intelResets: null,
  offline: false,
};

// 提醒基线状态（防止首次启动轰炸历史事件）
let seenAskIds = new Set();
let askBaselineDone = false;
let prevRunningSessions = new Map(); // id -> { title, client, startedAt }
let runBaselineDone = false;
let seenForecastIds = new Set();
let forecastBaselineDone = false;

function resolveMode(settings) {
  if (modeOverride && ["bar", "notch", "orb", "dock"].includes(modeOverride)) return modeOverride;
  if (settings?.hudMode === "notch") return "notch";
  if (settings?.hudMode === "orb") return "orb";
  if (settings?.hudMode === "dock") return "dock";
  if (settings?.notch && settings?.hudMode === "bar") return "notch";
  if (
    settings?.autoShape !== false &&
    settings?.edgeAutoOrient !== false &&
    (settings?.position === "left" || settings?.position === "right")
  ) {
    return "dock";
  }
  return "bar";
}

function applyVisualSettings(settings, mode, budget) {
  const s = settings ?? {};
  const rootEl = document.documentElement;
  rootEl.dataset.theme = effectiveTheme(s);
  rootEl.style.setProperty("--hud-alpha", String(s.opacity ?? 0.94));
  if (budget) {
    rootEl.style.setProperty("--drawer-max-h", `${budget.drawerMaxH}px`);
    rootEl.style.setProperty("--dock-scroll-max", `${budget.dockScrollMaxH}px`);
    rootEl.style.setProperty("--dock-shell-w", `${Math.max(58, (budget.dockWidth || 84) - 12)}px`);
    rootEl.style.setProperty("--orb-disc-size", `${budget.orbDiscSize}px`);
  }
  rootEl.classList.toggle("notch", mode === "notch" || (!!s.notch && mode === "bar"));
  rootEl.classList.toggle("privacy", !!s.privacyMode);
  rootEl.classList.toggle("edge-autohide", !!s.edgeAutoHide && mode !== "notch" && !expanded);
}

function screenDims() {
  const sw = window.screen?.availWidth;
  const sh = window.screen?.availHeight;
  return {
    availW: Number.isFinite(sw) && sw >= 320 ? sw : (window.innerWidth >= 800 ? window.innerWidth : 1440),
    availH: Number.isFinite(sh) && sh >= 320 ? sh : (window.innerHeight >= 500 ? window.innerHeight : 900),
  };
}

function filterSessions(raw, settings) {
  let rows = Array.isArray(raw) ? raw : [];
  const want = Array.isArray(settings?.agents) ? settings.agents : [];
  if (want.length) rows = rows.filter((r) => want.includes(r.client));
  if (settings?.onlyActive) {
    const cutoff = Date.now() - 2 * 3600_000;
    rows = rows.filter((r) => r.pending || r.state === "running" || (r.recent?.lastWriteMs ?? r.evidence?.mtimeMs ?? r.mtimeMs ?? 0) >= cutoff);
  }
  const rank = (s) => (s.pending ? 0 : s.state === "running" ? 1 : 2);
  return rows.slice().sort((a, b) => rank(a) - rank(b) || (b.mtimeMs || 0) - (a.mtimeMs || 0));
}

let syncFollowupTimer = null;
function syncSize(wantW, budget, mode, isFollowup = false) {
  if (!isFollowup) {
    clearTimeout(syncFollowupTimer);
    syncFollowupTimer = null;
  }
  requestAnimationFrame(() => {
    // 测量真实内容元素（而非 html），绝不给 html 设固定 px 高度以免底部露出白块
    const target = root.firstElementChild || root;
    const rect = target.getBoundingClientRect();
    const isNotch = document.documentElement.classList.contains("notch");
    const pad = isNotch ? 8 : 12;
    const measuredH = Math.max(rect.height || 0, target.scrollHeight || 0);
    const rawH = Math.max(48, Math.ceil(measuredH + pad));
    const maxH = mode === "dock" && !expanded && budget ? budget.dockMaxH : (budget?.winMaxH ?? 860);
    const h = Math.min(maxH, rawH);

    let resolvedW = Number.isFinite(wantW) ? wantW : null;
    if (mode === "bar" && !expanded) {
      const head = target.querySelector(".bar-head");
      const maxBarW = Math.min(budget?.barMaxW ?? 640, 640);
      const measured = measureBarNaturalWidth(head, { rootPadX: 12, minW: 260, maxW: maxBarW });
      if (Number.isFinite(measured)) {
        resolvedW = measured;
      } else if (Number.isFinite(resolvedW)) {
        resolvedW = Math.min(maxBarW, resolvedW);
      }
    }
    if (Number.isFinite(resolvedW) && budget?.winMaxW) {
      resolvedW = Math.min(budget.winMaxW, resolvedW);
    }
    const finalW = Number.isFinite(resolvedW) ? Math.round(resolvedW) : null;
    const prevMode = lastResize?.mode ?? null;
    if (
      lastResize &&
      lastResize.mode === mode &&
      Math.abs((finalW ?? 0) - (lastResize.w ?? 0)) < 2 &&
      Math.abs(h - lastResize.h) < 2
    ) {
      return;
    }
    lastResize = { mode, w: finalW, h };
    const msg = {
      cmd: "resize",
      h,
      mode,
      position: store.settings?.position || "",
    };
    if (finalW != null) msg.w = finalW;
    bridge.post(msg);
    if (prevMode !== mode && !isFollowup) {
      clearTimeout(syncFollowupTimer);
      syncFollowupTimer = setTimeout(() => {
        syncFollowupTimer = null;
        syncSize(wantW, budget, mode, true);
      }, 90);
    }
  });
}

function processRealtimeAlerts(nextChannel, nextState, settings, nextIntelResets = null) {
  // 0. 多源官方重置预告通知（捕捉到新待生效预告时即时去重提醒）
  const activeForecasts = [];
  for (const p of nextIntelResets?.providers ?? []) {
    for (const f of p?.pending ?? []) {
      activeForecasts.push({
        id: `${p.provider}:${f.id || f.title}`,
        short: p.short || p.label || p.provider,
        windowText: f.windowText || f.title || "即将重置",
        quote: f.quote || "",
      });
    }
  }
  if (!forecastBaselineDone) {
    if (nextIntelResets?.providers?.length) {
      for (const f of activeForecasts) seenForecastIds.add(f.id);
      forecastBaselineDone = true;
    }
  } else {
    for (const f of activeForecasts) {
      if (seenForecastIds.has(f.id)) continue;
      seenForecastIds.add(f.id);
      dispatchAlert({
        event: "reset_forecast",
        title: `${f.short} 发布官方重置预告`,
        body: [f.windowText, f.quote].filter(Boolean).join(" · "),
        dedupId: `forecast:${f.id}`,
        dedupTtlMs: 6 * 3600_000,
        settings,
        bridge,
      });
    }
  }

  // 1. 新审批/提问卡片即时系统通知 + 声音提醒 + 自动展开（如开启）
  const activeAsks = (nextChannel?.asks ?? []).filter((a) => !a.answered);
  if (!askBaselineDone) {
    for (const a of activeAsks) seenAskIds.add(a.id);
    askBaselineDone = true;
  } else {
    for (const a of activeAsks) {
      if (seenAskIds.has(a.id)) continue;
      seenAskIds.add(a.id);
      const isQ = a.kind === "question";
      const title = isQ ? "Agent 正在等你回答" : `权限审批 · ${a.toolName || "工具调用"}`;
      const body = a.displayReason?.zh || a.reason || a.sessionId || "请在鹊楼 HUD 中处理";
      dispatchAlert({
        event: isQ ? "question" : "approval",
        title,
        body,
        dedupId: `ask:${a.id}`,
        settings,
        bridge,
      });
    }
  }

  // 2. 长任务完成检测（从 running -> idle 且持续 >15s）
  const curSessions = Array.isArray(nextState?.sessions) ? nextState.sessions : [];
  const curRunning = new Map();
  const now = Date.now();
  for (const s of curSessions) {
    if (s.state === "running") {
      const prev = prevRunningSessions.get(s.id);
      curRunning.set(s.id, {
        title: s.title || s.id,
        client: s.client,
        startedAt: prev?.startedAt ?? now,
      });
    }
  }
  if (!runBaselineDone) {
    prevRunningSessions = curRunning;
    runBaselineDone = true;
  } else {
    for (const [sid, info] of prevRunningSessions.entries()) {
      if (!curRunning.has(sid) && now - info.startedAt >= 15_000) {
        const meta = clientMeta(info.client);
        dispatchAlert({
          event: "complete",
          title: `${meta.name} 任务已完成`,
          body: info.title,
          dedupId: `done:${sid}:${Math.floor(now / 60_000)}`,
          settings,
          bridge,
        });
      }
    }
    prevRunningSessions = curRunning;
  }
}

function computeRenderSignature(mode, sessions, engines, providers) {
  const asks = (store.channel?.asks ?? []).filter((a) => !a.answered);
  const topQ = providers[0] ?? null;
  const s = store.settings ?? {};
  return JSON.stringify([
    mode,
    expanded,
    selectedEngine,
    store.offline,
    asks.map((a) => `${a.id}:${a.answered}`),
    sessions.slice(0, 8).map((x) => `${x.id}:${x.state}:${x.pending}:${x.title}`),
    engines.shown.map((e) => `${e.id}:${e.status}:${e.waitingCount}`),
    store.tokens?.totals?.total ?? 0,
    store.tokens?.cost?.usd ?? 0,
    topQ ? `${topQ.provider}:${topQ.usedPct}:${topQ.resetsAt}` : "",
    store.recommendations?.rateLimited?.length ?? 0,
    store.recommendations?.atRisk?.length ?? 0,
    store.intelResets?.pendingCount ?? 0,
    s.theme,
    s.opacity,
    s.quotaPolarity,
    s.currency,
    s.privacyMode,
    s.notchWidth,
  ]);
}

function isUserTypingInHud() {
  const active = document.activeElement;
  if (!active || !root.contains(active)) return false;
  return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable;
}

function render(forceDom = false) {
  if (!forceDom && isUserTypingInHud()) {
    deferredRender = true;
    return;
  }
  deferredRender = false;

  const mode = resolveMode(store.settings);
  const { availW, availH } = screenDims();
  const budget = computeAdaptiveBudget(availW, availH);
  root.dataset.mode = mode;
  root.dataset.state = store.offline && !store.state ? "offline" : "ready";
  applyVisualSettings(store.settings, mode, budget);

  const sessions = filterSessions(store.state?.sessions, store.settings);
  const engines = resolveHudEngines({
    agents: store.agents,
    state: store.state,
    channel: store.channel,
    settings: store.settings,
  });

  const usedProviders = new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
  const providers = summarizeProviders(store.quotas, {
    usedProviders,
    showAll: !!store.settings?.showAllProviders,
  });

  const asksCount = (store.channel?.asks ?? []).filter((a) => !a.answered).length;
  const hasAlert = (store.recommendations?.rateLimited?.length ?? 0) > 0 || (store.recommendations?.atRisk?.length ?? 0) > 0;
  const hasWorking = (engines?.all ?? []).some((e) => e.status === "working");
  root.dataset.aura = store.offline
    ? "offline"
    : asksCount > 0
      ? "waiting"
      : hasAlert
        ? "alert"
        : hasWorking
          ? "working"
          : "idle";

  const sig = computeRenderSignature(mode, sessions, engines, providers);
  if (!forceDom && !triggerMorph && sig === lastRenderSig) {
    return;
  }
  lastRenderSig = sig;

  // 保存抽屉滚动位置，杜绝定时刷新跳回顶部
  const prevScrollTop = root.querySelector(".hud-drawer")?.scrollTop ?? 0;

  const ctx = {
    ...store,
    mode,
    budget,
    sessions,
    engines,
    providers,
    expanded,
    selectedEngine,
    bridge,
    onRefresh: () => render(true),
    onForcePoll: () => pollAll(true),
    onForceRefreshQuotas: async () => {
      const q = await api.quotas(true).catch(() => null);
      if (q) store.quotas = q;
      await pollAll(true);
    },
    onForceRefreshState: async () => {
      const st = await api.state(true).catch(() => null);
      if (st) store.state = st;
      await pollAll(true);
    },
    onTogglePetFlight: async (next) => {
      const saved = await api.saveSettings({ pet: { freeFlight: Boolean(next) } });
      if (saved && !saved.error) {
        store.settings = { ...store.settings, ...saved };
        render(true);
      }
    },
    onToggleExpand: (force) => {
      expanded = typeof force === "boolean" ? force : !expanded;
      if (!expanded) selectedEngine = null;
      render(true);
    },
    onSelectEngine: (engId) => {
      if (engId === null) {
        selectedEngine = null;
        render(true);
        return;
      }
      if (selectedEngine === engId && expanded) {
        selectedEngine = null;
        expanded = false;
      } else {
        selectedEngine = engId;
        expanded = true;
      }
      render(true);
    },
    onLaunchEngine: async (eng) => {
      await api.launchAgent({
        client: eng.id,
        sessionId: eng.latestSession?.id || "",
        project: eng.latestSession?.project || "",
        mode: "focus",
      });
    },
    onLaunchSession: async (s) => {
      await api.launchAgent({
        client: s.client === "deepseek" ? "dsh" : s.client,
        sessionId: s.id,
        project: s.project || "",
        mode: "focus",
      });
    },
    onDrag: () => bridge.post({ cmd: "drag" }),
    onOpacityInput: (val) => {
      const v = Math.min(1, Math.max(0.25, Number(val) || 0.94));
      store.settings = { ...(store.settings ?? {}), opacity: v };
      document.documentElement.style.setProperty("--hud-alpha", String(v));
    },
    onOpacityCommit: async (val) => {
      const v = Math.min(1, Math.max(0.25, Math.round(Number(val) * 100) / 100));
      store.settings = { ...(store.settings ?? {}), opacity: v };
      document.documentElement.style.setProperty("--hud-alpha", String(v));
      const saved = await api.saveSettings({ opacity: v });
      if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
    },
    onSwitchMode: async (next) => {
      modeOverride = null;
      lastResize = null;
      const patch = next === "notch"
        ? { hudMode: "notch", notch: true, position: "top-center" }
        : { hudMode: next, ...(next === "bar" ? { notch: false } : {}) };
      store.settings = { ...(store.settings ?? {}), ...patch };
      expanded = false;
      selectedEngine = null;
      render();
      const saved = await api.saveSettings(patch);
      if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
      render();
    },
    onOpenPanel: () => {
      const url = pageUrl("");
      if (bridge.ok) bridge.post({ cmd: "open", url });
      else window.open(url, "_blank", "noopener");
    },
    onOpenIntel: () => {
      const url = pageUrl("?tab=intel");
      if (bridge.ok) bridge.post({ cmd: "open", url });
      else window.open(url, "_blank", "noopener");
    },
    onOpenSession: (id) => {
      if (bridge.ok) bridge.post({ cmd: "open", id });
      else window.open(pageUrl("?session=" + encodeURIComponent(id)), "_blank", "noopener");
    },
    onAnswered: () => {
      setTimeout(pollChannel, 450);
    },
  };

  let hint;
  if (mode !== "bar") stopCarousel("bar-quota");
  if (mode !== "notch") stopCarousel("notch-quota");
  if (mode !== "dock") stopCarousel("dock-quota");

  const draw = (targetMode, curCtx) => {
    if (targetMode === "notch") return renderNotchMode(root, curCtx);
    if (targetMode === "orb") return renderOrbMode(root, curCtx);
    if (targetMode === "dock") return renderDockMode(root, curCtx);
    return renderBarMode(root, curCtx);
  };

  const morphNow = (lastRenderedMode && lastRenderedMode !== mode) || triggerMorph;
  try {
    hint = draw(mode, ctx);
  } catch (err) {
    console.error("[magpie-hud] render failed:", err);
    bridge.post({ cmd: "log", text: "HUD 渲染异常：" + String(err?.stack || err?.message || err) });
    if (expanded) {
      expanded = false;
      selectedEngine = null;
      try {
        hint = draw(mode, { ...ctx, expanded: false, selectedEngine: null });
      } catch (fallbackErr) {
        console.error("[magpie-hud] fallback render failed:", fallbackErr);
      }
    }
  }
  if (morphNow) {
    root.firstElementChild?.classList?.add("is-morphing");
  }
  if (prevScrollTop > 0) {
    const nextDrawer = root.querySelector(".hud-drawer");
    if (nextDrawer) nextDrawer.scrollTop = prevScrollTop;
  }
  lastRenderedMode = mode;
  triggerMorph = false;

  syncSize(hint?.w, budget, mode);
  if (!readySignaled && (!store.offline || store.state || store.settings)) {
    readySignaled = true;
    requestAnimationFrame(() => requestAnimationFrame(() => bridge.post({ cmd: "ready" })));
  }
}

root.addEventListener("focusout", () => {
  if (!deferredRender) return;
  setTimeout(() => {
    if (deferredRender && !isUserTypingInHud()) render(true);
  }, 60);
});

async function pollChannel() {
  if (document.visibilityState === "hidden") return;
  const ch = await api.channel();
  if (!ch) return;
  const prevAsks = (store.channel?.asks ?? []).filter((a) => !a.answered).length;
  store.channel = ch;
  const nextAsks = (ch.asks ?? []).filter((a) => !a.answered).length;
  processRealtimeAlerts(ch, store.state, store.settings);
  if (nextAsks > prevAsks) expanded = true;
  if (nextAsks !== prevAsks || expanded) render();
}

let inflight = null;
let pendingForcePoll = false;
let offlineRetryTimer = null;
async function pollAll(force = false) {
  if (!force && document.visibilityState === "hidden") return;
  if (inflight) {
    if (force) pendingForcePoll = true;
    return inflight;
  }
  clearTimeout(offlineRetryTimer);
  offlineRetryTimer = null;
  inflight = (async () => {
    try {
      const snap = await api.hudSnapshot("24h", store.settings?.usageScope || "all", { force });
      if (snap?.notModified) {
        if (store.offline) {
          store.offline = false;
          render(true);
        }
        return;
      }
      store = {
        state: snap.state,
        quotas: snap.quotas,
        tokens: snap.tokens,
        channel: snap.channel,
        settings: snap.settings,
        recommendations: snap.recommendations,
        agents: snap.agents || store.agents,
        intelResets: snap.intelResets ?? store.intelResets,
        offline: false,
      };
      processRealtimeAlerts(snap.channel, snap.state, snap.settings, snap.intelResets);
      const asks = (snap.channel?.asks ?? []).filter((a) => !a.answered).length;
      if (asks > 0 && !askBaselineDone) expanded = true;
      render();
    } catch (error) {
      store.offline = true;
      bridge.post({ cmd: "log", text: "HUD 取数失败：" + String(error?.message ?? error) });
      render();
      clearTimeout(offlineRetryTimer);
      offlineRetryTimer = setTimeout(() => {
        offlineRetryTimer = null;
        pollAll(true);
      }, 2500);
    } finally {
      inflight = null;
      if (pendingForcePoll) {
        pendingForcePoll = false;
        queueMicrotask(() => pollAll(true));
      }
    }
  })();
  return inflight;
}

// 原生壳松手瞬间零延迟直推新形态，免去 SSE / 全量快照往返等待
window.__magpieApplySnap = (patch) => {
  if (!patch || typeof patch !== "object") return;
  const nextSettings = { ...(store.settings ?? {}), ...patch };
  const nextMode = resolveMode(nextSettings);
  if (lastRenderedMode && nextMode !== lastRenderedMode) {
    expanded = false;
    selectedEngine = null;
  }
  store.settings = nextSettings;
  lastResize = null;
  triggerMorph = true;
  render();
};

pollAll(true);
api.subscribeEvents((type, data) => {
  if (type === "hello") {
    sseConnected = true;
    if (store.offline) pollAll(true);
  } else if (type === "disconnect") {
    sseConnected = false;
  } else if (type === "channel") {
    sseConnected = true;
    pollChannel();
  } else if (type === "settings") {
    sseConnected = true;
    lastResize = null;
    const incoming = data?.settings;
    if (incoming && store.settings) {
      const prev = store.settings;
      const needRefetch =
        prev.usageScope !== incoming.usageScope ||
        prev.onlyActive !== incoming.onlyActive ||
        prev.showAllProviders !== incoming.showAllProviders ||
        JSON.stringify(prev.agents ?? []) !== JSON.stringify(incoming.agents ?? []) ||
        Boolean(prev.intel?.enabled) !== Boolean(incoming.intel?.enabled);
      store.settings = { ...prev, ...incoming };
      triggerMorph = true;
      render();
      if (needRefetch) pollAll(true);
    } else {
      pollAll(true);
    }
  }
});
setInterval(() => { if (!sseConnected) pollChannel(); }, 4000);
setInterval(() => pollAll(false), 8000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") pollAll(true);
});

let lastScreenKey = `${window.screen?.availWidth || 0}x${window.screen?.availHeight || 0}`;
let resizeDebounce = null;
window.addEventListener("resize", () => {
  const key = `${window.screen?.availWidth || 0}x${window.screen?.availHeight || 0}`;
  if (key === lastScreenKey) return;
  lastScreenKey = key;
  lastResize = null;
  clearTimeout(resizeDebounce);
  resizeDebounce = setTimeout(() => render(), 80);
});
