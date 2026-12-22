// 鹊楼 2.0 完整指挥台主控制器：
// 1. 左侧 6 视图导航（总览 / 会话 / 额度 / 用量与性能 / 消息协作 / 设置）；
// 2. 彻底修复 Magpie 三个嵌入式面板槽位（#focus=agents | usage | settings）；
// 3. 统一数据拉取与先写 store 再渲染（杜绝首屏卡片闪现消失竞态）。
import { bootReady } from "../boot.mjs";
import { api } from "../shared/api.mjs";
import { collabApi } from "./collab-api.mjs";
import { el } from "../shared/components.mjs";
import { effectiveTheme, summarizeProviders } from "../shared/format.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { pendingReplies, quotaAlerts, STATE_TEXT } from "../shared/notify.mjs";
import { renderOverview } from "./view-overview.mjs";
import { renderSessionsView } from "./view-sessions.mjs";
import { renderCollabView } from "./view-collab.mjs";
import { renderQuotasView } from "./view-quotas.mjs";
import { renderUsageView } from "./view-usage.mjs";
import { renderMessagesView } from "./view-messages.mjs";
import { renderSettingsView } from "./view-settings.mjs";
import { renderIntelView } from "./view-intel.mjs";

const params = new URLSearchParams(location.search);
if (params.get("anim") === "0") document.documentElement.classList.add("static");

const embedded = (() => {
  try { return window.parent !== window; } catch { return true; }
})();
if (embedded) document.documentElement.classList.add("embedded");

// 修复历史正则漏掉 settings 的 Bug：支持 agents | usage | settings
const focusSlot = (() => {
  const m = /focus=(agents|usage|settings)/.exec(location.hash || "");
  return m ? m[1] : null;
})();

const slotMode = Boolean((embedded && focusSlot) || focusSlot === "settings");
if (slotMode) document.body.classList.add("slot-mode");

// 面板嵌入高度自报（Magpie pluginpages.js PANEL_MAX = 2400）
function readFocusSlot() {
  const m = /focus=(agents|usage|settings)/.exec(location.hash || "");
  return m ? m[1] : null;
}

function viewForFocusSlot(slot) {
  if (slot === "settings") return "settings";
  if (slot === "agents") return "sessions";
  if (slot === "usage") return "quotas";
  return null;
}

window.addEventListener("hashchange", () => {
  const nextSlot = readFocusSlot();
  const nextView = viewForFocusSlot(nextSlot);
  if (nextSlot !== store.focusSlot) {
    store.focusSlot = nextSlot;
    store.slotMode = Boolean((embedded && nextSlot) || nextSlot === "settings");
    document.body.classList.toggle("slot-mode", store.slotMode);
  }
  if (nextView && nextView !== store.view) {
    store.view = nextView;
    renderSidebar();
    renderActiveView();
  }
});

function reportHeight() {
  if (!embedded) return;
  let lastH = -1;
  const send = () => {
    const h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h === lastH) return;
    lastH = h;
    try { window.parent.postMessage({ magpie: 1, method: "size", params: { height: h } }, "*"); } catch { /* ignore */ }
  };
  new ResizeObserver(send).observe(document.documentElement);
  send();
}

const NAV_ITEMS = [
  { id: "overview", label: "总览", sub: "实时工作台与待批优先", icon: "overview" },
  { id: "sessions", label: "会话", sub: "活跃会话检视与统一指令", icon: "sessions" },
  { id: "collab", label: "协作室", sub: "多 Bot 群聊、单聊与工作区", icon: "collab" },
  { id: "quotas", label: "额度", sub: "套餐窗口与备用切换", icon: "quotas" },
  { id: "usage", label: "用量", sub: "Token 账单与缓存节省", icon: "usage" },
  { id: "intel", label: "情报", sub: "8 家重置监控与免费算力", icon: "radar" },
  { id: "messages", label: "消息", sub: "Agent 间消息链路", icon: "messages" },
  { id: "settings", label: "设置", sub: "桌面 HUD、远控配对与偏好", icon: "settings" },
];

const initialView = (() => {
  if (focusSlot === "settings") return "settings";
  if (focusSlot === "agents") return "sessions";
  if (focusSlot === "usage") return "quotas";
  if (params.get("session")) return "sessions";
  const tab = params.get("tab");
  if (tab && NAV_ITEMS.some((n) => n.id === tab)) return tab;
  return "overview";
})();

const store = {
  view: initialView,
  slotMode,
  focusSlot,
  tokenPeriod: "24h",
  selectedSessionId: params.get("session") || null,
  state: null,
  quotas: null,
  history: null,
  quotaHistory: null,
  tokens: null,
  agents: null,
  channel: null,
  settings: null,
  displays: null,
  desktop: null,
  recommendations: null,
  intel: null,
  lifecycle: null,
  doctor: null,
  network: null,
  collab: null,
  loading: true,
  error: null,
};

// 提醒状态（纯函数判定）
let notifiedMsgs = new Set();
let msgBaseline = false;
let quotaPrev = {};
let quotaSeeded = false;

function showBanner(title, detail, opts = {}) {
  const b = document.getElementById("banner");
  const txt = el("div", "banner-text");
  txt.append(el("b", "", title), el("span", "", detail));
  const nodes = [txt];
  if (typeof opts.onRetry === "function") {
    const btn = el("button", "mh-btn xs banner-act", opts.retryLabel || "立即重试");
    btn.type = "button";
    btn.addEventListener("click", () => opts.onRetry());
    nodes.push(btn);
  }
  b.replaceChildren(...nodes);
  b.hidden = false;
}
function hideBanner() {
  document.getElementById("banner").hidden = true;
}

function showToast({ title, detail, kind = "msg" }) {
  const clsMap = {
    quota: " quota",
    ok: " ok",
    warn: " warn",
    bad: " bad",
    info: " info",
  };
  const card = el("div", "toast" + (clsMap[kind] || ""));
  card.append(el("b", "", title));
  if (detail) card.append(el("p", "", detail));
  const x = el("button", "", "×");
  x.type = "button";
  x.addEventListener("click", () => card.remove());
  card.append(x);
  document.getElementById("toasts").append(card);
  setTimeout(() => card.remove(), kind === "quota" ? 18_000 : kind === "bad" ? 12_000 : 7_000);
}

function checkNotifications() {
  const msgs = store.state?.messages ?? [];
  const next = pendingReplies(notifiedMsgs, msgs, msgBaseline);
  notifiedMsgs = next.seen;
  msgBaseline = next.baselineDone;
  for (const m of next.fresh) {
    const title = `${m.from?.title || m.from?.client || "?"} → ${m.to?.title || m.to?.client || "?"} · ${STATE_TEXT[m.state] || m.state}`;
    showToast({ title });
  }

  const wins = (store.quotas?.providers ?? []).flatMap((a) =>
    (a.windows ?? []).filter((w) => typeof w.percent === "number").map((w) => ({
      key: `${a.provider}|${a.user ?? ""}|${w.name}`,
      provider: a.name || a.provider,
      window: w.name,
      percent: w.percent,
    })),
  );
  const qa = quotaAlerts(quotaPrev, wins, 90, { seed: !quotaSeeded });
  quotaPrev = qa.prev;
  quotaSeeded = true;
  for (const w of qa.fresh) {
    showToast({
      kind: "quota",
      title: `${w.provider} · ${w.window} 仅剩 ${Math.max(0, Math.round(100 - w.percent))}%`,
      detail: "已达高危阈值，可在额度页查看空闲备用渠道。",
    });
  }
}

function applyThemeAndFlags() {
  const s = store.settings ?? {};
  document.documentElement.dataset.theme = effectiveTheme(s);
  document.documentElement.classList.toggle("privacy", !!s.privacyMode);

  const pBtn = document.getElementById("btn-privacy");
  pBtn.replaceChildren(uiIcon(s.privacyMode ? "eyeOff" : "eye", 14));
  pBtn.classList.toggle("on", !!s.privacyMode);

  const cBtn = document.getElementById("btn-currency");
  cBtn.textContent = s.currency === "CNY" ? "¥" : "$";
  cBtn.classList.toggle("on", s.currency === "CNY");

  const polBtn = document.getElementById("btn-polarity");
  polBtn.textContent = s.quotaPolarity === "used" ? "用%" : "剩%";
  polBtn.title = s.quotaPolarity === "used" ? "当前按已用比例显示（点击切回剩余比例）" : "当前按剩余比例显示（点击切换已用比例）";
  polBtn.classList.toggle("on", s.quotaPolarity === "used");
}

function getVisibleSessions() {
  let rows = Array.isArray(store.state?.sessions) ? store.state.sessions : [];
  const hidden = new Set(store.collab?.hiddenSessionIds ?? []);
  if (hidden.size) rows = rows.filter((r) => !hidden.has(r.id));
  const want = Array.isArray(store.settings?.agents) ? store.settings.agents : [];
  if (want.length) rows = rows.filter((r) => want.includes(r.client));
  if (store.settings?.onlyActive) {
    const cutoff = Date.now() - 2 * 3600_000;
    rows = rows.filter((r) => r.pending || r.state === "running" || (r.recent?.lastWriteMs ?? r.evidence?.mtimeMs ?? r.mtimeMs ?? 0) >= cutoff);
  }
  const rank = (s) => (s.pending ? 0 : s.state === "running" ? 1 : 2);
  return rows.slice().sort((a, b) => rank(a) - rank(b) || (b.mtimeMs || 0) - (a.mtimeMs || 0));
}

function getUsedProvidersSet() {
  return new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
}

function renderSidebar() {
  const nav = document.getElementById("sb-nav");
  if (!nav) return;
  const sessions = getVisibleSessions();
  const running = sessions.filter((s) => s.state === "running").length;
  const asksCount = (store.channel?.asks ?? []).filter((a) => !a.answered).length;
  const riskCount = (store.recommendations?.atRisk ?? []).length;
  const intelPending = store.intel?.resets?.pendingCount ?? 0;
  const upd = store.lifecycle?.update;
  const ignoredVer = store.settings?.updates?.ignoredVersion || "";
  const hasUpdate = Boolean(upd?.available && upd?.latestVersion && upd.latestVersion !== ignoredVer);

  const statusEl = document.getElementById("sb-status");
  if (statusEl) {
    statusEl.textContent = asksCount
      ? `${asksCount} 项待办`
      : running
        ? `${running} 个会话工作中`
        : `${store.state?.total ?? sessions.length} 个会话`;
    statusEl.className = "sb-sub" + (running > 0 ? " live" : "");
  }

  nav.replaceChildren();
  for (const item of NAV_ITEMS) {
    const btn = el("button", "nav-item" + (store.view === item.id ? " on" : ""));
    btn.type = "button";
    btn.append(uiIcon(item.icon, 15), el("span", "", item.label));
    if (item.id === "overview" && asksCount > 0) btn.append(el("span", "nav-badge warn", String(asksCount)));
    if (item.id === "sessions" && running > 0) btn.append(el("span", "nav-badge ok", String(running)));
    if (item.id === "quotas" && riskCount > 0) btn.append(el("span", "nav-badge bad", String(riskCount)));
    if (item.id === "intel" && intelPending > 0) btn.append(el("span", "nav-badge warn", String(intelPending)));
    if (item.id === "settings" && hasUpdate) btn.append(el("span", "nav-badge primary", "新"));
    btn.addEventListener("click", () => actions.navigate(item.id));
    nav.append(btn);
  }

  const sbFoot = document.querySelector(".sb-foot");
  if (sbFoot) {
    sbFoot.querySelector(".sb-update-pill")?.remove();
    if (hasUpdate) {
      const pill = el("button", "sb-update-pill");
      pill.type = "button";
      pill.append(uiIcon("download", 13), el("span", "", `发现新版 v${upd.latestVersion}`));
      pill.addEventListener("click", () => {
        actions.navigate("settings");
        setTimeout(() => document.getElementById("sec-lifecycle")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
      });
      sbFoot.prepend(pill);
    }
  }
}

let lastMountedView = null;

function renderActiveView() {
  const body = document.getElementById("view-body");
  const titleEl = document.getElementById("view-title");
  const subEl = document.getElementById("view-sub");
  const actEl = document.getElementById("view-actions");

  const meta = NAV_ITEMS.find((n) => n.id === store.view) ?? NAV_ITEMS[0];
  titleEl.textContent = meta.label;
  subEl.textContent = meta.sub;

  const viewChanged = lastMountedView !== store.view;
  lastMountedView = store.view;
  if (viewChanged) {
    body.replaceChildren();
    actEl.replaceChildren();
  }

  const ctx = {
    store,
    viewChanged,
    actions,
    sessions: getVisibleSessions(),
    usedProviders: getUsedProvidersSet(),
    summaryProviders: summarizeProviders(store.quotas, {
      usedProviders: getUsedProvidersSet(),
      showAll: !!store.settings?.showAllProviders,
    }),
  };

  const runners = {
    overview: renderOverview,
    sessions: renderSessionsView,
    collab: renderCollabView,
    quotas: renderQuotasView,
    usage: renderUsageView,
    intel: renderIntelView,
    messages: renderMessagesView,
    settings: renderSettingsView,
  };
  try {
    (runners[store.view] ?? renderOverview)(body, actEl, ctx);
  } catch (error) {
    console.error("[鹊楼] 视图渲染失败:", store.view, error);
    body.replaceChildren(el("div", "empty-box", "当前视图渲染异常：" + String(error?.message ?? error)));
  }
}

let saveTimer = null;
const actions = {
  navigate(viewId, opts = {}) {
    if (opts.sessionId) store.selectedSessionId = opts.sessionId;
    if (store.view !== viewId) {
      store.view = viewId;
      lastMountedView = null;
    }
    if (viewId === "intel" && !store.intel) {
      actions.refreshIntel(false);
    }
    if ((viewId === "collab" || viewId === "sessions") && !store.collab) {
      actions.refreshCollab();
    }
    if (viewId === "settings" && !store.lifecycle) {
      actions.refreshLifecycle(false);
    }
    if (viewId === "settings" && !store.doctor) {
      actions.refreshDoctor();
    }
    renderSidebar();
    renderActiveView();
  },
  openSession(id) {
    store.selectedSessionId = id;
    if (store.view !== "sessions") {
      store.view = "sessions";
      lastMountedView = null;
    }
    renderSidebar();
    renderActiveView();
  },
  async setPeriod(period) {
    store.tokenPeriod = period;
    const scope = store.settings?.usageScope || "all";
    store.tokens = await api.tokens(period, scope);
    renderActiveView();
  },
  async setUsageScope(scope) {
    const clean = scope === "gateway" ? "gateway" : "all";
    store.settings = { ...(store.settings ?? {}), usageScope: clean };
    store.tokens = await api.tokens(store.tokenPeriod, clean);
    renderActiveView();
    const saved = await api.saveSettings({ usageScope: clean });
    if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
  },
  updateSettings(patch, immediate = false) {
    const cur = store.settings ?? {};
    const merged = {
      ...cur,
      ...patch,
      sections: patch.sections ? { ...(cur.sections ?? {}), ...patch.sections } : cur.sections,
      notifications: patch.notifications ? { ...(cur.notifications ?? {}), ...patch.notifications } : cur.notifications,
      intel: patch.intel
        ? {
            ...(cur.intel ?? {}),
            ...patch.intel,
            providers: patch.intel.providers
              ? { ...(cur.intel?.providers ?? {}), ...patch.intel.providers }
              : cur.intel?.providers,
          }
        : cur.intel,
      sound: patch.sound ? { ...(cur.sound ?? {}), ...patch.sound } : cur.sound,
      pet: patch.pet ? { ...(cur.pet ?? {}), ...patch.pet } : cur.pet,
      network: patch.network ? { ...(cur.network ?? {}), ...patch.network } : cur.network,
      updates: patch.updates ? { ...(cur.updates ?? {}), ...patch.updates } : cur.updates,
    };
    store.settings = merged;
    applyThemeAndFlags();
    renderActiveView();
    clearTimeout(saveTimer);
    const run = async () => {
      const saved = await api.saveSettings(patch);
      if (saved && !saved.error) {
        store.settings = { ...store.settings, ...saved };
        applyThemeAndFlags();
        if (store.view === "settings") renderActiveView();
      }
    };
    if (immediate) run();
    else saveTimer = setTimeout(run, 220);
  },
  async refreshAgents(force = true) {
    const res = await api.agents(force);
    if (res) {
      store.agents = res;
      renderActiveView();
    }
    return res;
  },
  async controlDesktop(action) {
    const res = await api.controlDesktop(action);
    store.desktop = res?.status ?? (await api.desktop());
    renderActiveView();
    return res;
  },
  // 下载进度轮询专用：只读一次 /api/desktop，**不**触发整页重渲染
  // （重渲染会把正在轮询的那个按钮换掉，进度就断了）。
  async getDesktop() {
    const res = await api.desktop();
    if (res) store.desktop = res;
    return res;
  },
  async refreshChannel() {
    const ch = await api.channel();
    if (!ch) return;
    store.channel = ch;
    renderSidebar();
    if (store.view === "overview" || store.view === "settings") renderActiveView();
  },
  async refreshIntel(force = false) {
    const res = await api.intel("all", force);
    if (res) {
      store.intel = res;
      renderSidebar();
      if (store.view === "intel" || store.view === "overview") renderActiveView();
    }
    return res;
  },
  async refreshLifecycle(force = false) {
    const res = await api.lifecycle(force);
    if (res) {
      store.lifecycle = res;
      renderSidebar();
      if (store.view === "settings") renderActiveView();
    }
    return res;
  },
  async refreshDoctor() {
    const res = await api.doctor();
    if (res) {
      store.doctor = res;
      if (res.network) store.network = res.network;
      if (store.view === "settings") renderActiveView();
    }
    return res;
  },
  async refreshNetwork(probe = true, reset = false) {
    const res = await api.network(probe, reset);
    if (res) {
      store.network = res;
      if (store.view === "settings" || store.view === "overview") renderActiveView();
    }
    return res;
  },
  async forceRefreshQuotas() {
    const q = await api.quotas(true).catch(() => null);
    if (q) {
      store.quotas = q;
      renderActiveView();
    }
    return q;
  },
  async forceRefreshState() {
    const st = await api.state(true).catch(() => null);
    if (st) {
      store.state = st;
      renderSidebar();
      renderActiveView();
    }
    return st;
  },
  async refreshCollab() {
    const res = await collabApi.collabState();
    if (res) {
      store.collab = res;
      if (store.view === "collab" || store.view === "sessions") renderActiveView();
    }
    return res;
  },
  async runHeal() {
    const res = await api.heal();
    if (res?.after) store.doctor = res.after;
    await actions.refreshChannel();
    await actions.refreshLifecycle(false);
    await refreshAll();
    return res;
  },
  toast: showToast,
  refreshAll,
};

const RETRY_DELAYS = [2000, 3000, 5000, 8000];
let refreshInflight = null;
let retryTimer = null;
let retryCount = 0;
let wasDisconnected = false;

async function refreshAll() {
  if (refreshInflight) return refreshInflight;
  clearTimeout(retryTimer);
  retryTimer = null;

  refreshInflight = (async () => {
    try {
      const scope = store.settings?.usageScope || "all";
      const [state, quotas, history, quotaHistory, tokens, agents, channel, settings, displays, desktop, recommendations, network, collab] =
        await Promise.all([
          api.state(),
          api.quotas(),
          api.history(),
          api.quotaHistory(168),
          api.tokens(store.tokenPeriod, scope),
          api.agents(),
          api.channel(),
          api.settings(),
          api.display(),
          api.desktop(),
          api.recommendations(),
          api.network(false),
          collabApi.collabState(),
        ]);

      // 先全部写入 store 再统一渲染，彻底消除「首屏 15 张卡，30 秒后消失 13 张」的竞态
      store.state = state;
      store.quotas = quotas;
      store.history = history;
      store.quotaHistory = quotaHistory;
      store.tokens = tokens;
      store.agents = agents;
      store.channel = channel;
      store.settings = settings ?? store.settings;
      store.displays = displays;
      store.desktop = desktop;
      store.recommendations = recommendations;
      if (network) store.network = network;
      if (collab) store.collab = collab;
      store.loading = false;
      store.error = null;
      retryCount = 0;

      if (wasDisconnected) {
        wasDisconnected = false;
        showToast({ title: "服务已恢复连接", detail: "数据已自动刷新。" });
      }

      if (state?.requires || quotas?.requires) {
        showBanner("数据引擎未加载", "会话扫描或额度引擎不可用，请检查依赖或重装插件。");
      } else {
        hideBanner();
      }

      applyThemeAndFlags();
      checkNotifications();
      renderSidebar();
      renderActiveView();

      const upd = document.getElementById("sb-updated");
      if (upd) upd.textContent = "更新于 " + new Date().toLocaleTimeString();

      if (!store.intel && store.settings?.intel?.enabled !== false) {
        actions.refreshIntel(store.view === "intel").catch(() => {});
      }
      if (!store.lifecycle && store.settings?.updates?.autoCheck !== false) {
        actions.refreshLifecycle(false).catch(() => {});
      }

      if (tokens?.scanning) {
        setTimeout(async () => {
          store.tokens = await api.tokens(store.tokenPeriod);
          if (store.view === "usage" || store.view === "overview") renderActiveView();
        }, 2500);
      }
    } catch (error) {
      store.error = String(error?.message ?? error);
      store.loading = false;
      wasDisconnected = true;
      retryCount += 1;
      const delay = RETRY_DELAYS[Math.min(retryCount - 1, RETRY_DELAYS.length - 1)];
      showBanner(
        "读取服务失败",
        `${store.error} · 正在自动检测服务恢复（第 ${retryCount} 次，${Math.round(delay / 1000)} 秒后重试）`,
        { onRetry: () => refreshAll() },
      );
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        refreshAll();
      }, delay);
    } finally {
      // 首次数据回来（成功或失败都算）就通知开机动画：5 秒到点后可以安全退场，
      // 失败时由 banner 接管提示，不会把用户锁在加载层里。
      bootReady();
      refreshInflight = null;
    }
  })();

  return refreshInflight;
}

// 顶栏与侧栏快捷按钮接线
document.getElementById("sb-logo")?.append(uiIcon("magpie", 17));
document.getElementById("btn-refresh")?.append(uiIcon("refresh", 14));

function openCommandPalette() {
  const existing = document.getElementById("cmdk-backdrop");
  if (existing) {
    existing.remove();
    return;
  }
  const cmds = [
    ...NAV_ITEMS.map((item, idx) => ({
      id: `nav:${item.id}`,
      label: `前往 ${item.label}`,
      hint: `Alt+${idx + 1}`,
      icon: item.icon,
      run: () => actions.navigate(item.id),
    })),
    {
      id: "act:pair",
      label: "手机远控配对（生成二维码）",
      hint: "Settings",
      icon: "server",
      run: () => {
        actions.navigate("settings");
        setTimeout(() => document.getElementById("sec-remote")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      },
    },
    {
      id: "act:refresh",
      label: "立即刷新全部数据",
      hint: "Sync",
      icon: "refresh",
      run: () => refreshAll(),
    },
    {
      id: "act:privacy",
      label: store.settings?.privacyMode ? "关闭隐私脱敏" : "开启隐私脱敏",
      hint: "Privacy",
      icon: store.settings?.privacyMode ? "eye" : "eyeOff",
      run: () => actions.updateSettings({ privacyMode: !store.settings?.privacyMode }, true),
    },
    {
      id: "act:currency",
      label: store.settings?.currency === "CNY" ? "切换计价币种为 USD ($)" : "切换计价币种为 CNY (¥)",
      hint: "Currency",
      icon: "usage",
      run: () => actions.updateSettings({ currency: store.settings?.currency === "CNY" ? "USD" : "CNY" }, true),
    },
  ];

  const backdrop = el("div", "cmdk-backdrop");
  backdrop.id = "cmdk-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  const modal = el("div", "cmdk-modal");
  const head = el("div", "cmdk-head");
  const input = document.createElement("input");
  input.type = "text";
  input.className = "cmdk-input";
  input.placeholder = "搜索视图或快捷操作…";
  const escHint = el("span", "sb-cmdk-kbd", "Esc");
  head.append(uiIcon("search", 15), input, escHint);
  const list = el("div", "cmdk-list");

  let activeIdx = 0;
  let filtered = cmds.slice();

  const close = () => {
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
  };

  const renderList = () => {
    const q = input.value.trim().toLowerCase();
    filtered = q ? cmds.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(q)) : cmds.slice();
    if (activeIdx >= filtered.length) activeIdx = 0;
    if (!filtered.length) {
      list.replaceChildren(el("div", "cmdk-empty", "无匹配命令"));
      return;
    }
    const nodes = filtered.map((c, idx) => {
      const btn = el("button", `cmdk-item${idx === activeIdx ? " active" : ""}`);
      btn.type = "button";
      const left = el("span", "cmdk-item-left");
      left.append(uiIcon(c.icon, 15), el("span", "", c.label));
      btn.append(left, el("span", "cmdk-item-hint", c.hint));
      btn.addEventListener("mouseenter", () => {
        activeIdx = idx;
        renderList();
      });
      btn.addEventListener("click", () => {
        close();
        c.run();
      });
      return btn;
    });
    list.replaceChildren(...nodes);
  };

  const onKey = (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      close();
    } else if (ev.key === "ArrowDown" && filtered.length) {
      ev.preventDefault();
      activeIdx = (activeIdx + 1) % filtered.length;
      renderList();
    } else if (ev.key === "ArrowUp" && filtered.length) {
      ev.preventDefault();
      activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
      renderList();
    } else if (ev.key === "Enter" && filtered[activeIdx]) {
      ev.preventDefault();
      const target = filtered[activeIdx];
      close();
      target.run();
    }
  };

  input.addEventListener("input", () => {
    activeIdx = 0;
    renderList();
  });
  backdrop.addEventListener("click", (ev) => {
    if (ev.target === backdrop) close();
  });
  document.addEventListener("keydown", onKey);
  modal.append(head, list);
  backdrop.append(modal);
  document.body.append(backdrop);
  renderList();
  input.focus();
}

const sbNavParent = document.getElementById("sidebar");
const sbNavEl = document.getElementById("sb-nav");
if (sbNavParent && sbNavEl) {
  const cmdBtn = el("button", "sb-cmdk-btn");
  cmdBtn.id = "btn-cmdk";
  cmdBtn.type = "button";
  const left = el("span", "sb-cmdk-left");
  left.append(uiIcon("search", 13), el("span", "", "快捷跳转"));
  cmdBtn.append(left, el("span", "sb-cmdk-kbd", "Ctrl K"));
  cmdBtn.addEventListener("click", openCommandPalette);
  sbNavParent.insertBefore(cmdBtn, sbNavEl);
}

window.addEventListener("keydown", (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
    ev.preventDefault();
    openCommandPalette();
    return;
  }
  const tag = (ev.target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || ev.target?.isContentEditable) return;
  if (ev.altKey && /^[1-8]$/.test(ev.key)) {
    const idx = Number(ev.key) - 1;
    if (NAV_ITEMS[idx]) {
      ev.preventDefault();
      actions.navigate(NAV_ITEMS[idx].id);
    }
  }
});

document.getElementById("btn-privacy")?.addEventListener("click", () => {
  actions.updateSettings({ privacyMode: !store.settings?.privacyMode }, true);
});
document.getElementById("btn-currency")?.addEventListener("click", () => {
  actions.updateSettings({ currency: store.settings?.currency === "CNY" ? "USD" : "CNY" }, true);
});
document.getElementById("btn-polarity")?.addEventListener("click", () => {
  actions.updateSettings({ quotaPolarity: store.settings?.quotaPolarity === "used" ? "remaining" : "used" }, true);
});
document.getElementById("btn-refresh")?.addEventListener("click", () => refreshAll());

reportHeight();
renderSidebar();
refreshAll();
let panelSseConnected = false;
api.subscribeEvents((type) => {
  if (type === "hello") {
    panelSseConnected = true;
    if (store.error || wasDisconnected) refreshAll();
  } else if (type === "disconnect") {
    panelSseConnected = false;
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        refreshAll();
      }, 1500);
    }
  } else if (type === "channel") {
    panelSseConnected = true;
    actions.refreshChannel();
  } else if (type === "lifecycle") {
    panelSseConnected = true;
    actions.refreshLifecycle(false);
  } else if (type === "settings") {
    panelSseConnected = true;
    refreshAll();
  } else if (type === "desktop") {
    panelSseConnected = true;
    // 后台下载/拉起有了结果：拉一次真实状态并只刷新设置页（避免打断别处的输入）
    actions.getDesktop?.().then(() => {
      if (store.view === "settings") renderActiveView();
    });
  } else if (type === "collab") {
    panelSseConnected = true;
    actions.refreshCollab();
  }
});
setInterval(() => { if (!panelSseConnected && document.visibilityState === "visible") actions.refreshChannel(); }, 5000);
setInterval(() => { if (document.visibilityState === "visible") refreshAll(); }, 25000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && (store.error || wasDisconnected)) refreshAll();
});
window.addEventListener("focus", () => {
  if (store.error || wasDisconnected) refreshAll();
});
window.addEventListener("online", () => {
  if (store.error || wasDisconnected) refreshAll();
});
