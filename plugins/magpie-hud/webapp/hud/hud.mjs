// 桌面 HUD 主控制器 v8.0：
//   - 严格双形态收敛：bar（常规屏悬浮药丸）/ notch（刘海屏双翼融合）
//   - 彻底去 Logo + 右侧极简微环遥测胶囊 + 六维手势（单击/双击/长按/右键/滚轮/快捷键）
//   - 实时通知、单 Engine 聚焦快捷指令、临时长按隐私脱敏与无闪烁 ETag 同步
import { api, pageUrl } from "../shared/api.mjs";
import { effectiveTheme, summarizeProviders } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { dispatchAlert } from "../shared/notify-center.mjs";
import {
  computeAdaptiveBudget,
  measureBarNaturalWidth,
  measureNotchNaturalWidth,
  measureVerticalBarNaturalHeight,
  stopCarousel,
} from "./adaptive.mjs";
import { resolveHudEngines } from "./engine-bar.mjs";
import { getDrawerTab, renderBarMode, setDrawerTab } from "./mode-bar.mjs";
import { isVerticalBar, renderVerticalBar } from "./mode-dock.mjs";
import { isNotchFloating, renderNotchMode } from "./mode-notch.mjs";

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
let focusQuickPrompt = false;
let contextMenu = null; // { kind: "surface"|"agent"|"telemetry", target? }
let tempPrivacy = false;
let modeOverride = params.get("mode");
let readySignaled = false;
let sseConnected = false;
let lastResize = null;
let lastRenderedMode = null;
let lastRenderSig = "";
let deferredRender = false;
let triggerMorph = false;
let hudNotice = null;
let hudNoticeTimer = null;
let opacitySaveTimer = null;
let settingsDraft = null;
let settingsDraftTimer = null;

function setSettingsDraftState(draft) {
  clearTimeout(settingsDraftTimer);
  settingsDraftTimer = null;
  if (!draft || typeof draft !== "object" || (draft.expiresAt && Date.now() >= draft.expiresAt)) {
    settingsDraft = null;
    return;
  }
  settingsDraft = draft;
  const remain = Math.max(200, (draft.expiresAt ?? Date.now() + 60_000) - Date.now());
  settingsDraftTimer = setTimeout(() => {
    settingsDraft = null;
    settingsDraftTimer = null;
    lastResize = null;
    render(true);
  }, remain);
}

function effectiveSettings() {
  if (settingsDraft?.preview) {
    return { ...(store.settings ?? {}), ...settingsDraft.preview };
  }
  return store.settings;
}

function showHudNotice(text, kind = "ok", ms = 2400) {
  hudNotice = { text, kind };
  clearTimeout(hudNoticeTimer);
  hudNoticeTimer = setTimeout(() => {
    hudNotice = null;
    render(true);
  }, ms);
  render(true);
}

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
let prevRunningSessions = new Map();
let runBaselineDone = false;
let seenForecastIds = new Set();
let forecastBaselineDone = false;

/**
 * 严格双形态解析：仅返回 "bar"（常规屏）或 "notch"（刘海屏）。
 */
function resolveMode(settings) {
  if (modeOverride === "notch") return "notch";
  if (modeOverride === "bar" || modeOverride === "standard") return "bar";
  if (settings?.hudMode === "notch" || settings?.notch === true) return "notch";
  return "bar";
}

function applyVisualSettings(settings, mode, budget, vertical = false) {
  const s = settings ?? {};
  const rootEl = document.documentElement;
  rootEl.dataset.theme = effectiveTheme(s);
  rootEl.style.setProperty("--hud-alpha", String(s.opacity ?? 0.94));
  if (budget) {
    rootEl.style.setProperty("--drawer-max-h", `${budget.drawerMaxH}px`);
  }
  const floatingNotch = mode === "notch" && isNotchFloating(s);
  rootEl.classList.toggle("notch", mode === "notch");
  rootEl.classList.toggle("notch-floating", floatingNotch);
  rootEl.classList.toggle("vertical", vertical);
  rootEl.classList.toggle("privacy", Boolean(s.privacyMode) || tempPrivacy);
  rootEl.classList.toggle("edge-autohide", !!s.edgeAutoHide && mode !== "notch" && !expanded && !contextMenu);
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
let syncRafId = 0;
function syncSize(wantW, budget, mode, vertical = false, isFollowup = false) {
  if (!isFollowup) {
    clearTimeout(syncFollowupTimer);
    syncFollowupTimer = null;
  }
  if (syncRafId && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(syncRafId);
    syncRafId = 0;
  }
  syncRafId = requestAnimationFrame(() => {
    syncRafId = 0;
    const target = root.firstElementChild || root;
    const rect = target.getBoundingClientRect();
    const isNotch = mode === "notch";
    const pad = isNotch ? 6 : 6;
    const measuredH = Math.max(rect.height || 0, target.scrollHeight || 0);
    let rawH = Math.max(36, Math.ceil(measuredH + pad));

    let resolvedW = Number.isFinite(wantW) ? wantW : null;
    if (vertical && !expanded && !contextMenu && !settingsDraft) {
      const rail = target.querySelector(".vbar-rail");
      resolvedW = budget?.dockWidth ?? 62;
      const measuredVH = measureVerticalBarNaturalHeight(rail, {
        rootPadY: 8,
        minH: 116,
        maxH: budget?.dockMaxH ?? 480,
      });
      if (Number.isFinite(measuredVH)) rawH = measuredVH;
    } else if (mode === "bar" && !vertical && !expanded && !contextMenu && !settingsDraft) {
      const head = target.querySelector(".bar-head");
      const maxBarW = Math.min(budget?.barMaxW ?? 640, 640);
      const measured = measureBarNaturalWidth(head, { rootPadX: 10, minW: 168, maxW: maxBarW });
      if (Number.isFinite(measured)) {
        resolvedW = measured;
      } else if (Number.isFinite(resolvedW)) {
        resolvedW = Math.min(maxBarW, resolvedW);
      }
    } else if (isNotch && !expanded && !contextMenu && !settingsDraft) {
      const wingBar = target.querySelector(".notch-bar");
      const maxNotchW = Math.min(budget?.notchMaxW ?? 660, 660);
      const measured = measureNotchNaturalWidth(wingBar, { rootPadX: 12, minW: 168, maxW: maxNotchW });
      if (Number.isFinite(measured)) {
        resolvedW = measured;
      } else if (Number.isFinite(resolvedW)) {
        resolvedW = Math.min(maxNotchW, resolvedW);
      }
    }

    const maxH = budget?.winMaxH ?? 860;
    const h = Math.min(maxH, rawH);
    if (Number.isFinite(resolvedW) && budget?.winMaxW) {
      resolvedW = Math.min(budget.winMaxW, resolvedW);
    }
    const finalW = Number.isFinite(resolvedW) ? Math.round(resolvedW) : null;
    const ipcMode = vertical ? "bar-vertical" : mode;
    const prevMode = lastResize?.mode ?? null;
    if (
      lastResize &&
      lastResize.mode === ipcMode &&
      Math.abs((finalW ?? 0) - (lastResize.w ?? 0)) < 2 &&
      Math.abs(h - lastResize.h) < 2
    ) {
      return;
    }
    lastResize = { mode: ipcMode, w: finalW, h };
    const msg = {
      cmd: "resize",
      h,
      mode: ipcMode,
      position: store.settings?.position || "",
    };
    if (finalW != null) msg.w = finalW;
    bridge.post(msg);
    if (prevMode !== ipcMode && !isFollowup) {
      clearTimeout(syncFollowupTimer);
      syncFollowupTimer = setTimeout(() => {
        syncFollowupTimer = null;
        syncSize(wantW, budget, mode, vertical, true);
      }, 90);
    }
  });
}

function processRealtimeAlerts(nextChannel, nextState, settings, nextIntelResets = null) {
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
        agentId: a.client || a.agent || "",
        dedupId: `ask:${a.id}`,
        settings,
        bridge,
      });
    }
  }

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
          agentId: info.client || "",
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
  const s = effectiveSettings() ?? {};
  return JSON.stringify([
    mode,
    expanded,
    selectedEngine,
    contextMenu ? `${contextMenu.kind}:${contextMenu.target?.id || ""}` : "",
    tempPrivacy,
    store.offline,
    asks.map((a) => `${a.id}:${a.answered}`),
    sessions.slice(0, 8).map((x) => `${x.id}:${x.state}:${x.pending}:${x.title}`),
    engines.shown.map((e) => `${e.id}:${e.status}:${e.runningSessions}:${e.waitingCount}:${e.pinned}:${e.proof?.stage || ""}`),
    store.tokens?.totals?.total ?? 0,
    store.tokens?.cost?.usd ?? 0,
    topQ ? `${topQ.provider}:${topQ.usedPct}:${topQ.resetsAt}` : "",
    store.recommendations?.rateLimited?.length ?? 0,
    store.recommendations?.atRisk?.length ?? 0,
    store.intelResets?.pendingCount ?? 0,
    s.position,
    s.edgeAutoOrient,
    s.y,
    s.theme,
    s.opacity,
    s.quotaPolarity,
    s.currency,
    s.privacyMode,
    s.hudTelemetryStyle,
    s.notchWidth,
    settingsDraft?.id ?? "",
    hudNotice?.text ?? "",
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

  const activeSettings = effectiveSettings();
  const mode = resolveMode(activeSettings);
  const vertical = isVerticalBar(activeSettings, mode);
  const { availW, availH } = screenDims();
  const budget = computeAdaptiveBudget(availW, availH);
  root.dataset.mode = mode;
  root.dataset.orient = vertical ? "vertical" : "horizontal";
  root.dataset.state = store.offline && !store.state ? "offline" : "ready";
  applyVisualSettings(activeSettings, mode, budget, vertical);

  const sessions = filterSessions(store.state?.sessions, activeSettings);
  const engines = resolveHudEngines({
    agents: store.agents,
    state: store.state,
    channel: store.channel,
    settings: activeSettings,
  });

  const usedProviders = new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
  const providers = summarizeProviders(store.quotas, {
    usedProviders,
    showAll: !!activeSettings?.showAllProviders,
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

  const prevScrollTop = root.querySelector(".hud-drawer")?.scrollTop ?? 0;

  const ctx = {
    ...store,
    settings: activeSettings,
    settingsDraft,
    mode,
    budget,
    sessions,
    engines,
    providers,
    expanded,
    selectedEngine,
    focusQuickPrompt,
    contextMenu,
    hudNotice,
    bridge,
    onRefresh: () => render(true),
    onForcePoll: () => pollAll(true),
    onApplySettingsDraft: async () => {
      const res = await api.applySettingsDraft();
      setSettingsDraftState(null);
      if (res?.applied && res.settings) {
        store.settings = { ...(store.settings ?? {}), ...res.settings };
        lastResize = null;
        showHudNotice("✓ 已采纳建议配置", "ok");
      } else {
        render(true);
      }
    },
    onDiscardSettingsDraft: async () => {
      await api.discardSettingsDraft();
      setSettingsDraftState(null);
      lastResize = null;
      showHudNotice("已还原原配置", "ok");
    },
    onPatchSettings: async (patch) => {
      store.settings = { ...(store.settings ?? {}), ...patch };
      lastResize = null;
      render(true);
      const saved = await api.saveSettings(patch);
      if (saved && !saved.error) {
        store.settings = { ...store.settings, ...saved };
        render(true);
      }
    },
    onForceRefreshQuotas: async () => {
      const q = await api.quotas(true).catch(() => null);
      if (q) store.quotas = q;
      await pollAll(true);
      showHudNotice("✓ 额度快照已强制刷新", "ok");
    },
    onForceRefreshState: async () => {
      const st = await api.state(true).catch(() => null);
      if (st) store.state = st;
      await pollAll(true);
      showHudNotice("✓ 会话列表已重新扫描", "ok");
    },
    onTogglePetFlight: async (next) => {
      const saved = await api.saveSettings({ pet: { freeFlight: Boolean(next) } });
      if (saved && !saved.error) {
        store.settings = { ...store.settings, ...saved };
        showHudNotice(next ? "✓ 小鹊自由飞翔已开启" : "✓ 小鹊已切换安静停栖", "ok");
      }
    },
    onTogglePinEngine: async (engId) => {
      const cur = Array.isArray(store.settings?.hudPinnedAgents) ? store.settings.hudPinnedAgents : [];
      const exists = cur.includes(engId);
      const next = exists ? cur.filter((id) => id !== engId) : [...cur, engId];
      store.settings = { ...(store.settings ?? {}), hudPinnedAgents: next };
      render(true);
      const saved = await api.saveSettings({ hudPinnedAgents: next });
      if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
      showHudNotice(exists ? `已取消钉选 ${clientMeta(engId).short}` : `✓ 已钉选 ${clientMeta(engId).short} 常驻 HUD`, "ok");
    },
    onToggleMuteAgentComplete: async (engId) => {
      const key = String(engId || "").toLowerCase();
      if (!key) return;
      const curBy = store.settings?.notifications?.byAgent ?? {};
      const wasMuted = curBy[key]?.taskComplete === false;
      const nextTaskComplete = wasMuted ? true : false;
      const patch = { notifications: { byAgent: { [key]: { taskComplete: nextTaskComplete } } } };
      store.settings = {
        ...(store.settings ?? {}),
        notifications: {
          ...(store.settings?.notifications ?? {}),
          byAgent: {
            ...curBy,
            [key]: { ...(curBy[key] ?? {}), taskComplete: nextTaskComplete },
          },
        },
      };
      render(true);
      const saved = await api.saveSettings(patch);
      if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
      showHudNotice(
        wasMuted
          ? `✓ 已恢复 ${clientMeta(engId).short} 完成提示`
          : `🔇 已静音 ${clientMeta(engId).short} 完成提示（保留审批/失败）`,
        "ok",
      );
    },
    onTempPrivacy: (on) => {
      tempPrivacy = Boolean(on);
      document.documentElement.classList.toggle("privacy", Boolean(store.settings?.privacyMode) || tempPrivacy);
    },
    onOpenContextMenu: (spec) => {
      if (contextMenu && contextMenu.kind === spec?.kind && contextMenu.target?.id === spec?.target?.id) {
        contextMenu = null;
      } else {
        contextMenu = spec;
      }
      lastResize = null;
      render(true);
    },
    onCloseContextMenu: () => {
      if (!contextMenu) return;
      contextMenu = null;
      lastResize = null;
      render(true);
    },
    onToggleExpand: (force) => {
      contextMenu = null;
      expanded = typeof force === "boolean" ? force : !expanded;
      if (!expanded) {
        selectedEngine = null;
        focusQuickPrompt = false;
      }
      render(true);
    },
    onSelectEngine: (engId, { focusInput = false } = {}) => {
      contextMenu = null;
      if (engId === null) {
        selectedEngine = null;
        focusQuickPrompt = false;
        render(true);
        return;
      }
      if (selectedEngine === engId && expanded && !focusInput) {
        selectedEngine = null;
        expanded = false;
        focusQuickPrompt = false;
      } else {
        selectedEngine = engId;
        expanded = true;
        focusQuickPrompt = Boolean(focusInput);
      }
      render(true);
    },
    onHoldEngine: (eng) => {
      contextMenu = null;
      selectedEngine = eng.id;
      expanded = true;
      focusQuickPrompt = true;
      render(true);
      showHudNotice(`⚡ 已就绪：直接向 ${eng.short} 输入或语音下发指令`, "ok", 2200);
    },
    onLaunchEngine: async (eng) => {
      const res = await api.launchAgent({
        client: eng.id,
        sessionId: eng.latestSession?.id || "",
        project: eng.latestSession?.project || "",
        mode: "focus",
      });
      if (res?.ok) showHudNotice(`✓ ${res.message || `已切到 ${eng.name}`}`, "ok");
      else showHudNotice(`⚠ ${res?.error || `未能打开 ${eng.name}`}`, "warn");
    },
    onLaunchSession: async (s) => {
      const res = await api.launchAgent({
        client: s.client === "deepseek" ? "dsh" : s.client,
        sessionId: s.id,
        project: s.project || "",
        mode: "focus",
      });
      if (res?.ok) showHudNotice(`✓ ${res.message || "已跳转到目标会话"}`, "ok");
      else showHudNotice(`⚠ ${res?.error || "未能跳转到该会话"}`, "warn");
    },
    onDrag: () => {
      contextMenu = null;
      bridge.post({ cmd: "drag" });
    },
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
    onOpacityStep: (delta) => {
      const cur = Number(store.settings?.opacity ?? 0.94);
      const next = Math.min(1, Math.max(0.25, Math.round((cur + delta) * 100) / 100));
      store.settings = { ...(store.settings ?? {}), opacity: next };
      document.documentElement.style.setProperty("--hud-alpha", String(next));
      clearTimeout(opacitySaveTimer);
      opacitySaveTimer = setTimeout(() => {
        api.saveSettings({ opacity: next }).catch(() => {});
      }, 280);
    },
    onSwitchMode: async (nextRaw) => {
      const next = nextRaw === "notch" ? "notch" : "bar";
      modeOverride = null;
      lastResize = null;
      contextMenu = null;
      const patch = next === "notch"
        ? { hudMode: "notch", notch: true, position: "top-center" }
        : { hudMode: "bar", notch: false };
      store.settings = { ...(store.settings ?? {}), ...patch };
      expanded = false;
      selectedEngine = null;
      focusQuickPrompt = false;
      triggerMorph = true;
      render(true);
      const saved = await api.saveSettings(patch);
      if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
      render();
    },
    onHideWindow: () => {
      contextMenu = null;
      expanded = false;
      bridge.post({ cmd: "hide" });
    },
    onOpenPanel: () => {
      const url = pageUrl("");
      if (bridge.ok) bridge.post({ cmd: "open", url });
      else window.open(url, "_blank", "noopener");
    },
    onOpenSettings: () => {
      const url = pageUrl("?tab=settings");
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

  stopCarousel("bar-quota");
  stopCarousel("notch-quota");
  stopCarousel("dock-quota");

  const draw = (targetMode, curCtx) => (
    targetMode === "notch"
      ? renderNotchMode(root, curCtx)
      : vertical
        ? renderVerticalBar(root, curCtx)
        : renderBarMode(root, curCtx)
  );

  const renderKey = vertical ? "bar-vertical" : mode;
  const morphNow = (lastRenderedMode && lastRenderedMode !== renderKey) || triggerMorph;
  let hint;
  try {
    hint = draw(mode, ctx);
  } catch (err) {
    console.error("[magpie-hud] render failed:", err);
    bridge.post({ cmd: "log", text: "HUD 渲染异常：" + String(err?.stack || err?.message || err) });
    if (expanded || contextMenu) {
      expanded = false;
      contextMenu = null;
      selectedEngine = null;
      try {
        hint = draw(mode, { ...ctx, expanded: false, contextMenu: null, selectedEngine: null });
      } catch (fallbackErr) {
        console.error("[magpie-hud] fallback render failed:", fallbackErr);
      }
    }
  }
  focusQuickPrompt = false;
  if (morphNow) {
    root.firstElementChild?.classList?.add("is-morphing");
  }
  if (prevScrollTop > 0) {
    const nextDrawer = root.querySelector(".hud-drawer");
    if (nextDrawer) nextDrawer.scrollTop = prevScrollTop;
  }
  lastRenderedMode = renderKey;
  triggerMorph = false;

  syncSize(hint?.w, budget, mode, vertical);
  if (!readySignaled && (!store.offline || store.state || store.settings)) {
    readySignaled = true;
    requestAnimationFrame(() => requestAnimationFrame(() => bridge.post({ cmd: "ready" })));
  }
}

// ── 键盘快捷键（分级 Escape + 数字 1-6 聚焦 + Tab 切页 + R 强刷 + M 切双形态 + P 隐私） ──
window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    ev.preventDefault();
    if (contextMenu) {
      contextMenu = null;
      lastResize = null;
      render(true);
      return;
    }
    if (isUserTypingInHud()) {
      document.activeElement?.blur?.();
      return;
    }
    if (expanded) {
      expanded = false;
      selectedEngine = null;
      render(true);
      return;
    }
    bridge.post({ cmd: "hide" });
    return;
  }

  if (isUserTypingInHud() || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const k = ev.key.toLowerCase();

  if (k === "m") {
    ev.preventDefault();
    const curMode = resolveMode(store.settings);
    const next = curMode === "notch" ? "bar" : "notch";
    const patch = next === "notch"
      ? { hudMode: "notch", notch: true, position: "top-center" }
      : { hudMode: "bar", notch: false };
    store.settings = { ...(store.settings ?? {}), ...patch };
    expanded = false;
    contextMenu = null;
    triggerMorph = true;
    render(true);
    api.saveSettings(patch).catch(() => {});
  } else if (k === "p") {
    ev.preventDefault();
    const next = !store.settings?.privacyMode;
    store.settings = { ...(store.settings ?? {}), privacyMode: next };
    render(true);
    api.saveSettings({ privacyMode: next }).catch(() => {});
  } else if (k === "r") {
    ev.preventDefault();
    pollAll(true);
    showHudNotice("✓ 已刷新会话与额度", "ok");
  } else if (ev.key === "Tab" && expanded) {
    ev.preventDefault();
    setDrawerTab(getDrawerTab() === "work" ? "quota" : "work");
    render(true);
  } else if (/^[1-6]$/.test(k)) {
    const engines = resolveHudEngines({
      agents: store.agents,
      state: store.state,
      channel: store.channel,
      settings: store.settings,
    });
    const picked = engines.shown[Number(k) - 1];
    if (picked) {
      ev.preventDefault();
      selectedEngine = picked.id;
      expanded = true;
      contextMenu = null;
      render(true);
    }
  }
});

// 窗口失焦时收起右键菜单
window.addEventListener("blur", () => {
  if (contextMenu) {
    contextMenu = null;
    lastResize = null;
    render(true);
  }
});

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
      setSettingsDraftState(snap.settingsDraft ?? null);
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

// 原生壳松手瞬间零延迟直推新形态
window.__magpieApplySnap = (patch) => {
  if (!patch || typeof patch !== "object") return;
  const nextSettings = { ...(store.settings ?? {}), ...patch };
  const nextMode = resolveMode(nextSettings);
  const nextKey = isVerticalBar(nextSettings, nextMode) ? "bar-vertical" : nextMode;
  if (lastRenderedMode && nextKey !== lastRenderedMode) {
    expanded = false;
    selectedEngine = null;
    contextMenu = null;
  }
  store.settings = nextSettings;
  lastResize = null;
  triggerMorph = true;
  render(true);
};

// 原生壳全局快捷键直推（任意前台应用按下 Alt+Space / Esc×2 急停即时生效）
window.__magpieHotkey = (ev) => {
  if (!ev || typeof ev !== "object") return;
  if (ev.action === "toggle_hud") {
    contextMenu = null;
    expanded = !expanded;
    if (!expanded) {
      selectedEngine = null;
      focusQuickPrompt = false;
    }
    render(true);
  } else if (ev.action === "emergency_stop") {
    contextMenu = null;
    expanded = false;
    selectedEngine = null;
    focusQuickPrompt = false;
    document.activeElement?.blur?.();
    render(true);
  }
};

// 系统休眠恢复看门狗广播：刷新快照，避免休眠后误报陈旧或卡顿
window.__magpieSystemResume = () => {
  lastResize = null;
  pollAll(true);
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
  } else if (type === "settings-draft") {
    sseConnected = true;
    setSettingsDraftState(data?.draft ?? null);
    lastResize = null;
    triggerMorph = true;
    render(true);
  } else if (type === "settings") {
    sseConnected = true;
    setSettingsDraftState(null);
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
