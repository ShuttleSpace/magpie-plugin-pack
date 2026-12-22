import { createNestBridge } from "./lib/ui/nest-bridge.js";
import { createPageTransport } from "./lib/ui/transport-adapter.js";
import { applyChatStreamEvent, createChatStreamState } from "./lib/magpie/chat-contract.js";
import {
  buildHistoryMessages,
  finishReasonLabel,
  formatUsage,
  parseInline,
  parseMarkdown,
  sessionTitle,
} from "./lib/ui/chat-view-model.js";
import {
  buildOverview,
  buildProvidersView,
  describeBrowserRuntime,
  describeEnabled,
  describeExecutionPath,
  describeFallbackStatus,
  describeModels,
  describeQuotaRow,
  describeResult,
  formatTimestamp,
  loadPreferences,
  parseBootContext,
  REFRESH_CHOICES,
  savePreferences,
} from "./lib/ui/view-model.js";

const VIEWS = Object.freeze({
  overview: "总览",
  providers: "Providers",
  chat: "Chat",
  browser: "Browser Runtime",
  activity: "活动记录",
  settings: "设置",
});

const REFRESH_LABELS = Object.freeze({
  15_000: "15 秒",
  30_000: "30 秒",
  60_000: "60 秒",
  300_000: "5 分钟",
});

const ICONS = Object.freeze({
  provider: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.2 3.8 5 3.8 8s-1.3 5.8-3.8 8c-2.5-2.2-3.8-5-3.8-8S9.5 6.2 12 4Z"/></svg>',
  accounts: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 19c.7-3.2 3.4-5 7-5s6.3 1.8 7 5"/></svg>',
  models: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>',
  auth: '<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7A2.5 2.5 0 0 1 17.5 15H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 12.5v-7Z"/></svg>',
  browser: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/></svg>',
  activity: '<svg viewBox="0 0 24 24"><path d="M3 12h4l2.2-6 4.2 12 2.2-6H21"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.4 2.9 8.1 7 9.5 4.1-1.4 7-5.1 7-9.5V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
});

const bootContext = parseBootContext(window.location.hash);

const LANGUAGE_NAMES = Object.freeze({
  zh: "简体中文",
  "zh-tw": "繁體中文",
  en: "English",
  ja: "日本語",
  de: "Deutsch",
  ko: "한국어",
});

function normalizeLang(raw) {
  const value = String(raw || "").toLowerCase().replace(/_/g, "-");
  if (value === "zh-tw" || value === "zh-hk" || value.startsWith("zh-hant")) return "zh-tw";
  if (value.startsWith("zh")) return "zh";
  if (value.startsWith("ja")) return "ja";
  if (value.startsWith("de")) return "de";
  if (value.startsWith("ko")) return "ko";
  return "en";
}

function hostLang() {
  return normalizeLang(document.documentElement?.lang || globalThis.navigator?.language);
}

function brandName() {
  switch (hostLang()) {
    case "zh": return "鹊巢";
    case "zh-tw": return "鵲巢";
    case "ja": return "ネスト";
    case "ko": return "둥지";
    default: return "Nest";
  }
}
const state = {
  view: "overview",
  status: "idle",
  snapshot: null,
  error: null,
  lastSuccessAt: null,
  prefs: loadPreferences(getStorage()),
  providersSearch: "",
  providersFilter: "all",
  providersSort: "name",
  activityFilter: "all",
  chatMode: "auto",
  chatPath: "auto",
  chatProvider: "",
  chatModel: "",
  chatAccountRef: "",
  chat: {
    sessions: [],
    sessionsLoaded: false,
    sessionsState: "unknown",
    sessionsError: null,
    activeId: null,
    activeSession: null,
    loadingSession: false,
    search: "",
    streams: new Map(),
    overlays: new Map(),
    retries: new Map(),
    configs: new Map(),
    drafts: new Map(),
    autoScroll: true,
    scrollTop: 0,
    reasoningOpen: new Set(),
    renameId: null,
    renameValue: "",
    renameSubmittedFor: null,
    deleteConfirmId: null,
  },
  focusId: null,
};

let bridge = null;
let transportError = null;
let refreshTimer = null;
let refreshInFlight = false;
let toastTimer = null;
let disposed = false;

const main = document.getElementById("main");
const brandNameNode = document.getElementById("brand-name");
const crumbBrand = document.getElementById("crumb-brand");
const crumbCurrent = document.getElementById("crumb-current");
const refreshButton = document.getElementById("refresh-button");
const hostDot = document.getElementById("host-dot");
const hostPill = document.getElementById("host-pill");
const hostCardText = document.getElementById("host-card-text");
const bridgePill = document.getElementById("bridge-pill");
const navProviderCount = document.getElementById("nav-provider-count");
const providerModal = document.getElementById("provider-modal");
const modalTitle = document.getElementById("modal-title");
const modalDescription = document.getElementById("modal-description");
const modalBody = document.getElementById("modal-body");
const modalClose = document.getElementById("modal-close");
const toast = document.getElementById("toast");

function getStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "value") node.value = String(value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  appendChildren(node, children);
  return node;
}

function appendChildren(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function svgIcon(name) {
  const template = document.createElement("template");
  template.innerHTML = ICONS[name] ?? "";
  return template.content.firstChild ?? document.createTextNode("");
}

function selectEl(id, value, options, onChange, disabled = false, label = null) {
  const node = h("select", {
    id,
    class: "filter-select",
    disabled,
    "aria-label": label ?? id,
    onchange: (event) => onChange?.(event.target.value),
  });
  for (const option of options) {
    const item = h("option", { value: option.value, disabled: option.disabled === true }, option.label);
    if (String(option.value) === String(value)) item.selected = true;
    node.append(item);
  }
  return node;
}

function toneClass(tone) {
  switch (tone) {
    case "fresh":
    case "enabled":
    case "good":
      return "good";
    case "stale":
    case "snapshot":
    case "warn":
      return "warn";
    case "info":
      return "info";
    case "error":
    case "bad":
      return "bad";
    default:
      return "neutral";
  }
}

function badge(text, tone = "neutral", title = text) {
  return h("span", { class: `status ${toneClass(tone)}`, title }, text);
}

function resultLabel(view) {
  switch (view?.status) {
    case "fresh":
      return "最新";
    case "stale":
      return "已过期";
    case "unavailable":
      return "不可用";
    default:
      return "未知";
  }
}

function resultDetail(view) {
  switch (view?.status) {
    case "fresh":
      return "本次刷新从 Magpie Gateway 读取。";
    case "stale":
      return "最近一次刷新失败，正在显示上次成功快照。";
    case "unavailable":
      return view.error ? `无法读取：${view.error}` : "无法从 Magpie Gateway 读取数据。";
    default:
      return view?.error ? `状态未知：${view.error}` : "没有经过验证的数据状态。";
  }
}

function resultBadge(result, nowMs = Date.now()) {
  const view = describeResult(result, nowMs);
  return badge(resultLabel(view), view.tone, resultDetail(view));
}

function enabledLabel(enabled) {
  if (enabled.state === "enabled") return "已启用";
  if (enabled.state === "disabled") return "已禁用";
  return "状态未知";
}

function enabledBadge(account) {
  const enabled = account?.enabled ?? describeEnabled(account);
  return badge(enabledLabel(enabled), enabled.tone, enabled.detail);
}

function modelsLabel(models) {
  if (models.state === "listed") return models.count > 0 ? `${models.count} 个模型` : "暂无可见模型";
  if (models.state === "none") return "暂无可见模型";
  return "模型未知";
}

function modelsBadge(modelsInfo) {
  const models = modelsInfo?.state ? modelsInfo : describeModels(modelsInfo);
  return badge(modelsLabel(models), models.tone, models.detail ?? modelsLabel(models));
}

function quotaLabel(row) {
  switch (row?.status) {
    case "cached-snapshot":
      return "缓存快照";
    case "error":
      return "快照错误";
    case "invalid-read-at":
      return "时间戳无效";
    default:
      return "未知";
  }
}

function quotaBadge(row) {
  return badge(quotaLabel(row), row?.tone ?? "unknown", row?.detail ?? quotaLabel(row));
}

function quotaValue(row) {
  if (Array.isArray(row?.windows) && row.windows.length > 0) {
    return row.windows.map((window) => `${window.name}：${window.display}`).join(" · ");
  }
  return quotaLabel(row);
}

function aggregateGroup(group) {
  if (group.accounts.length === 0) {
    return { text: "未登录", tone: "unknown", detail: "该 Nest 渠道尚未在 Magpie 中登录或启用。" };
  }
  const states = group.accounts.map((account) => account.enabled?.state);
  if (states.includes("enabled")) {
    return { text: "已启用", tone: "enabled", detail: "至少一个账号 on=true；不代表厂商认证。" };
  }
  if (states.length > 0 && states.every((value) => value === "disabled")) {
    return { text: "已禁用", tone: "disabled", detail: "该 Provider 的所有账号 on=false。" };
  }
  return { text: "状态未知", tone: "unknown", detail: "缺少可判定的 on 状态。" };
}

function groupModelsLabel(group) {
  const listed = group.accounts.filter((account) => account.models?.state === "listed");
  if (listed.length > 0) {
    const ids = new Set(listed.flatMap((account) => account.models.ids ?? []));
    return ids.size > 0 ? `${ids.size} 个模型` : "暂无可见模型";
  }
  if (group.accounts.length > 0 && group.accounts.every((account) => account.models?.state === "none")) {
    return "暂无可见模型";
  }
  return "模型未知";
}

function initialOf(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  return (trimmed ? trimmed.slice(0, 1) : "?").toUpperCase();
}

function currentProviderView(options = {}) {
  const snapshot = state.snapshot;
  return buildProvidersView({
    accountsResult: snapshot?.sources?.accounts,
    modelsResult: snapshot?.sources?.models,
    quotasResult: snapshot?.sources?.quotas,
    providerCatalogue: snapshot?.nestProviders ?? bootContext.providers,
    nowMs: Date.now(),
    ...options,
  });
}

function notify(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function applyDisplayPreferences() {
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
  const theme = state.prefs.theme === "system" ? bootContext.theme ?? (systemDark ? "dark" : "light") : state.prefs.theme;
  document.documentElement.dataset.theme = theme;
  document.body.classList.toggle("compact", state.prefs.compact === true);
}

function scheduleRefresh(failed = false) {
  clearTimeout(refreshTimer);
  if (!bridge || disposed || document.hidden) return;
  const base = Number(state.prefs.refreshMs) || 60_000;
  refreshTimer = setTimeout(() => requestRefresh(false), failed ? Math.min(300_000, base * 2) : base);
}

function render() {
  if (!main) return;
  const active = document.activeElement;
  const focus = active && active.id
    ? { id: active.id, start: active.selectionStart, end: active.selectionEnd }
    : null;
  const focusId = focus?.id ?? null;

  if (state.view === "chat") {
    const oldMessages = document.getElementById("chat-messages");
    if (oldMessages) state.chat.scrollTop = oldMessages.scrollTop;
  }

  updateChrome();
  main.replaceChildren();
  const section = h("section", { class: "view active" });
  appendChildren(section, renderView());
  main.append(section);

  if (state.view === "chat") {
    const box = document.getElementById("chat-messages");
    if (box) box.scrollTop = state.chat.autoScroll ? box.scrollHeight : state.chat.scrollTop;
  }

  state.focusId = null;
  if (focusId) {
    const target = document.getElementById(focusId);
    if (target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
      if (focus && typeof target.setSelectionRange === "function" && target.tagName !== "SELECT") {
        const start = typeof focus.start === "number" ? focus.start : null;
        const end = typeof focus.end === "number" ? focus.end : null;
        if (start !== null && end !== null) {
          try {
            target.setSelectionRange(start, end);
          } catch {
            // Input type does not support selection ranges.
          }
        }
      }
    }
  }
}

function connectionSummary() {
  switch (state.status) {
    case "ready":
      return { state: "ready", text: "已连接 · 只读快照", pill: "已连接", tone: "good" };
    case "refreshing":
      return { state: "refreshing", text: "刷新中…", pill: "连接中", tone: "warn" };
    case "stale":
      return { state: "stale", text: "数据已过期 · 显示上次快照", pill: "快照已过期", tone: "warn" };
    case "unavailable":
      return { state: "unavailable", text: "服务不可用", pill: "不可用", tone: "bad" };
    case "loading":
      return { state: "loading", text: "正在连接 Host Bridge…", pill: "连接中", tone: "warn" };
    default:
      return bridge
        ? { state: "idle", text: "正在连接 Host Bridge…", pill: "连接中", tone: "warn" }
        : { state: "unavailable", text: "Host Bridge 不可用", pill: "不可用", tone: "bad" };
  }
}

function applyBrand() {
  const brand = brandName();
  document.title = brand;
  if (brandNameNode) brandNameNode.textContent = brand;
  if (crumbBrand) crumbBrand.textContent = brand;
}

function updateChrome() {
  applyBrand();
  document.querySelectorAll(".nav-item[data-view]").forEach((node) => {
    const active = node.dataset.view === state.view;
    node.classList.toggle("active", active);
    node.setAttribute("aria-current", active ? "page" : "false");
  });
  if (crumbCurrent) crumbCurrent.textContent = VIEWS[state.view] ?? "总览";

  const summary = connectionSummary();
  const connected = state.status === "ready" || state.status === "refreshing" || state.status === "stale";
  if (hostDot) hostDot.className = `host-dot ${connected ? (state.status === "stale" ? "warn" : "good") : "bad"}`;
  if (hostPill) {
    hostPill.textContent = summary.state === "unavailable" || (!bridge && state.status === "idle") ? "OFFLINE" : "HOST BRIDGE";
    hostPill.className = `host-pill${connected ? " host-pill-ready" : summary.tone === "bad" ? " host-pill-offline" : ""}`;
  }
  if (hostCardText) {
    hostCardText.textContent = transportError
      ? `Host Bridge 不可用：${transportError}`
      : summary.text;
  }
  if (bridgePill) {
    bridgePill.textContent = `MAGPIE BRIDGE · ${summary.pill}`;
    bridgePill.className = `preview-pill${connected ? " host-pill-ready" : summary.tone === "bad" ? " host-pill-offline" : ""}`;
  }
  if (refreshButton) {
    refreshButton.disabled = !bridge || refreshInFlight || state.status === "loading";
    refreshButton.setAttribute("aria-busy", refreshInFlight ? "true" : "false");
  }
  if (navProviderCount) {
    const overview = state.snapshot ? buildOverview(state.snapshot, Date.now()) : null;
    const accounts = overview?.sources?.accounts;
    const usable = accounts && (accounts.status === "fresh" || accounts.status === "stale");
    navProviderCount.textContent = usable ? String(overview.sources.providerCount) : "—";
  }
}

function renderView() {
  switch (state.view) {
    case "providers":
      return renderProviders();
    case "chat":
      return renderChat();
    case "browser":
      return renderBrowser();
    case "activity":
      return renderActivity();
    case "settings":
      return renderSettings();
    default:
      return renderOverview();
  }
}

function banner(text, type = "info") {
  return h("div", { class: `banner banner-${type}`, role: type === "error" ? "alert" : "status" }, text);
}

function connectionBanners() {
  const nodes = [];
  if (transportError) nodes.push(banner(`Host Bridge 不可用：${transportError}`, "error"));
  if (state.error) nodes.push(banner(`刷新失败：${state.error}`, "error"));
  else if (state.status === "stale") nodes.push(banner("最近一次刷新失败，当前显示上次成功读取的只读快照。", "warn"));
  return nodes;
}

function pageHead(eyebrow, title, subtitle, right = null) {
  return h(
    "div",
    { class: "page-head" },
    h("div", {}, h("div", { class: "eyebrow" }, eyebrow), h("h1", {}, title), h("p", { class: "subtitle" }, subtitle)),
    right,
  );
}

function statCard(iconName, tone, value, label, note) {
  return h(
    "div",
    { class: "stat-card" },
    h("div", { class: `stat-icon ${tone}` }, svgIcon(iconName)),
    h("div", {}, h("div", { class: "stat-value" }, value), h("div", { class: "stat-label" }, label)),
    h("span", { class: "stat-note" }, note),
  );
}

function renderQuotaItem(row) {
  return h(
    "div",
    { class: "quota-item" },
    h("div", { class: "quota-top" }, h("span", { class: "quota-name" }, row.name), h("span", { class: "quota-value", title: quotaValue(row) }, quotaValue(row))),
    h("div", { class: "quota-bar", "aria-hidden": "true" }),
    h("div", { class: "quota-foot" }, h("span", {}, `读取于 ${row.readAtText}`), h("span", {}, quotaLabel(row))),
  );
}

function renderOverview() {
  const snapshot = state.snapshot ?? { generatedAt: null, sources: {} };
  const nowMs = Date.now();
  const overview = buildOverview(snapshot, nowMs);
  const built = currentProviderView();
  const accountsStatus = overview.sources.accounts;
  const modelsStatus = overview.sources.models;
  const quotasStatus = overview.sources.quotas;
  const accountsUsable = accountsStatus.status === "fresh" || accountsStatus.status === "stale";
  const modelsUsable = modelsStatus.status === "fresh" || modelsStatus.status === "stale";
  const quotasUsable = quotasStatus.status === "fresh" || quotasStatus.status === "stale";
  const quotaRows = quotasUsable
    ? (snapshot.sources?.quotas?.data?.quotas ?? []).map((row) => describeQuotaRow(row, nowMs))
    : [];

  const hero = h(
    "section",
    { class: "hero" },
    h(
      "div",
      { class: "hero-copy" },
      h("div", { class: "eyebrow" }, h("span", { class: "eyebrow-dot" }), "NEST CONTROL CENTER"),
      h("h2", {}, "把 Provider、配额与运行时放在一个清晰视图里"),
      h("p", {}, `${brandName()} 通过本地 Magpie Bridge 读取只读数据；缺失字段保持 Unknown，账号复用是基线原则。`),
      h(
        "div",
        { class: "hero-cta" },
        h("button", { class: "button primary", type: "button", "data-go": "chat" }, "开始对话"),
        h("button", { class: "button secondary", type: "button", "data-go": "providers" }, "管理 Providers"),
      ),
    ),
    h(
      "div",
      { class: "hero-art", "aria-hidden": "true" },
      h("div", { class: "orbit one" }),
      h("div", { class: "orbit two" }),
      h("div", { class: "orbit three" }),
      h("div", { class: "orb-core" }, h("img", { src: "./icon.svg", alt: "" })),
      h("div", { class: "orb-node n1" }),
      h("div", { class: "orb-node n2" }),
      h("div", { class: "orb-node n3" }),
    ),
  );

  const stats = h(
    "div",
    { class: "stats" },
    statCard("provider", "purple", accountsUsable ? overview.sources.providerCount : "—", "Provider 渠道", "只读"),
    statCard("accounts", "green", accountsUsable ? overview.sources.accountsCount : "—", "账号条目", "含禁用与未知"),
    statCard("models", "blue", modelsUsable ? overview.sources.modelsCount : "—", "模型目录", "可见模型"),
    statCard("auth", "amber", "—", "认证有效性", "无证据"),
  );

  const providerRows = built.providers.slice(0, 4);
  const providerPanel = h(
    "section",
    { class: "panel" },
    h(
      "div",
      { class: "panel-head" },
      h("div", {}, h("h2", { class: "panel-title" }, "Provider 概览"), h("div", { class: "panel-sub" }, `账号快照 · ${overview.generatedAtText}`)),
      h("button", { class: "text-link", type: "button", "data-go": "providers" }, "查看全部 →"),
    ),
    !accountsUsable
      ? h("div", { class: "notice" }, svgIcon("shield"), h("div", {}, "账号快照不可用：", resultBadge(snapshot.sources?.accounts, nowMs)))
      : providerRows.length === 0
        ? h("div", { class: "empty-copy" }, "没有可展示的账号快照。")
        : h(
            "div",
            { class: "provider-mini-list" },
            providerRows.map((group) => {
              const aggregate = aggregateGroup(group);
              return h(
                "button",
                {
                  class: "provider-mini",
                  type: "button",
                  onclick: () => openProviderModal(group.id),
                },
                h(
                  "div",
                  { class: "provider-ident" },
                  h("div", { class: "provider-logo" }, initialOf(group.name)),
                  h("div", {}, h("div", { class: "provider-name" }, group.name), h("div", { class: "provider-meta" }, `${group.id} · ${group.accounts.length} 个账号`)),
                ),
                h("span", { class: "tiny-metric" }, groupModelsLabel(group)),
                badge(aggregate.text, aggregate.tone, aggregate.detail),
              );
            }),
          ),
  );

  const quotaPanel = h(
    "section",
    { class: "panel" },
    h("div", { class: "panel-head" }, h("div", {}, h("h2", { class: "panel-title" }, "配额快照"), h("div", { class: "panel-sub" }, "缓存快照，按窗口独立展示"))),
    quotaRows.length === 0
      ? h("div", { class: "empty-copy" }, "未取得有效的配额快照。")
      : h("div", { class: "quota-stack" }, quotaRows.slice(0, 3).map((row) => renderQuotaItem(row))),
  );

  const quickActions = h(
    "div",
    { class: "panel" },
    h("div", { class: "panel-head" }, h("h2", { class: "panel-title" }, "快捷操作")),
    h(
      "div",
      { class: "quick-actions" },
      quickCard("chat", "purple", "开始对话", "选择 Provider 与模型（只读）", "chat"),
      quickCard("browser", "green", "Browser Runtime", "查看引擎与安全约束", "browser"),
      quickCard("provider", "blue", "Providers", "搜索、筛选与查看详情", "providers"),
      quickCard("activity", "amber", "活动记录", "本地脱敏事件", "activity"),
    ),
  );

  const notice = h(
    "section",
    { class: "panel" },
    h("div", { class: "notice" }, svgIcon("shield"), h("div", {}, "账号复用原则：页面只调用 Magpie Host Bridge 的只读接口，不直接访问 Provider，也不重复创建账号或凭据。")),
  );

  return [
    hero,
    ...connectionBanners(),
    stats,
    h("div", { class: "grid-main" }, providerPanel, quotaPanel),
    h("div", { class: "bottom-grid" }, quickActions, notice),
  ];
}

function quickCard(iconName, tone, title, description, view) {
  return h(
    "button",
    { class: "quick-card", type: "button", "data-go": view },
    h("div", { class: `stat-icon ${tone}` }, svgIcon(iconName)),
    h("div", {}, h("div", { class: "quick-title" }, title), h("div", { class: "quick-desc" }, description)),
  );
}

function renderProviders() {
  const nowMs = Date.now();
  const built = currentProviderView({ search: state.providersSearch, filter: state.providersFilter });
  let groups = [...built.providers];
  if (state.providersSort === "models") {
    groups.sort((a, b) => {
      const count = (group) => new Set(group.accounts.flatMap((account) => account.models?.ids ?? [])).size;
      return count(b) - count(a) || a.name.localeCompare(b.name);
    });
  }

  const controls = h(
    "div",
    { class: "filters" },
    h(
      "div",
      { class: "searchbox" },
      svgIcon("search"),
      h("input", {
        id: "provider-search",
        type: "search",
        value: state.providersSearch,
        placeholder: "搜索 Provider、账号或模型",
        "aria-label": "搜索 Provider、账号或模型",
        oninput: (event) => {
          state.providersSearch = event.target.value;
          state.focusId = "provider-search";
          render();
        },
      }),
    ),
    selectEl(
      "provider-filter",
      state.providersFilter,
      [
        { value: "all", label: "全部状态" },
        { value: "enabled", label: "已启用" },
        { value: "disabled", label: "已禁用" },
        { value: "unknown", label: "状态未知" },
      ],
      (value) => {
        state.providersFilter = value;
        render();
      },
      false,
      "按启用状态筛选",
    ),
    selectEl(
      "provider-sort",
      state.providersSort,
      [
        { value: "name", label: "按名称排序" },
        { value: "models", label: "按模型数量排序" },
      ],
      (value) => {
        state.providersSort = value;
        render();
      },
      false,
      "排序方式",
    ),
  );

  const cards = groups.map((group) => {
    const aggregate = aggregateGroup(group);
    return h(
      "article",
      {
        class: "provider-card",
        tabindex: "0",
        role: "button",
        "aria-label": `${group.name} 详情`,
        onclick: () => openProviderModal(group.id),
        onkeydown: (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openProviderModal(group.id);
          }
        },
      },
      h(
        "div",
        { class: "provider-card-top" },
        h("div", { class: "provider-logo" }, initialOf(group.name)),
        badge(aggregate.text, aggregate.tone, aggregate.detail),
      ),
      h("h3", {}, group.name),
      h("p", {}, `${group.id} · ${group.accounts.length} 个账号`),
      h(
        "div",
        { class: "provider-card-foot" },
        h("span", {}, `认证：未知 · ${groupModelsLabel(group)}`),
        h("span", {}, "查看 →"),
      ),
    );
  });

  const nodes = [
    pageHead("NEST PROVIDERS", "Providers", "Nest 支持的全部网页版 AI 渠道（27 个）；账号与模型状态来自 Magpie，认证状态始终未知。", controls),
    ...connectionBanners(),
  ];
  if (built.errors.length > 0) nodes.push(banner(`部分数据源未通过校验：${built.errors.join("；")}`, "warn"));
  if (!(built.accountsStatus.status === "fresh" || built.accountsStatus.status === "stale")) {
    nodes.push(banner("账号快照不可用；以下仅展示 Nest 渠道目录，账号状态未知。", "error"));
  }
  if (cards.length === 0) {
    nodes.push(h("div", { class: "empty-copy" }, "没有匹配当前搜索与筛选的 Provider。"));
  } else {
    nodes.push(h("div", { class: "provider-grid" }, cards));
  }
  nodes.push(h("p", { class: "subtitle" }, "缺失字段保持 Unknown；点击 Provider 卡片查看账号、模型与配额快照。"));
  return nodes;
}

const PUBLIC_CHAT_ERROR_CODES = new Set([
  "INVALID_REQUEST", "AUTHORIZATION_FAILED", "ACCOUNT_UNAVAILABLE", "MODEL_UNAVAILABLE",
  "PROVIDER_ERROR", "CHAT_STREAM_INTERRUPTED", "CHAT_PROVIDER_SWITCH", "REQUEST_CANCELLED",
  "STREAM_BACKPRESSURE", "INTERNAL_ERROR", "SSE_PROTOCOL_ERROR",
]);

function publicChatErrorCode(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  return PUBLIC_CHAT_ERROR_CODES.has(code) ? code : "CHAT_STREAM_INTERRUPTED";
}

let chatSessionsLoading = false;
let chatRenderFrame = null;

function scheduleChatRender() {
  if (chatRenderFrame !== null) return;
  if (typeof window.requestAnimationFrame !== "function") {
    if (state.view === "chat") render();
    return;
  }
  chatRenderFrame = window.requestAnimationFrame(() => {
    chatRenderFrame = null;
    if (state.view === "chat" && !disposed) render();
  });
}

function cancelChatRender() {
  if (chatRenderFrame !== null && typeof window.cancelAnimationFrame === "function") {
    window.cancelAnimationFrame(chatRenderFrame);
  }
  chatRenderFrame = null;
}

function toSessionSummary(session) {
  return {
    conversationId: session.conversationId,
    title: session.title ?? null,
    mode: session.mode ?? "auto",
    accountRef: session.accountRef ?? null,
    messageCount: Array.isArray(session.messages) ? session.messages.length : session.messageCount ?? 0,
    createdAt: session.createdAt ?? null,
    updatedAt: session.updatedAt ?? null,
  };
}

function saveChatConfig() {
  const id = state.chat.activeId;
  if (!id) return;
  state.chat.configs.set(id, { provider: state.chatProvider, model: state.chatModel, path: state.chatPath });
}

function applyChatConfig(session) {
  const config = state.chat.configs.get(session.conversationId) ?? {};
  state.chatProvider = config.provider ?? "";
  state.chatModel = config.model ?? "";
  state.chatPath = ["auto", "primary", "fallback"].includes(config.path) ? config.path : "auto";
  state.chatMode = session.mode === "pinned" ? "pinned" : "auto";
  state.chatAccountRef = session.accountRef ?? "";
}

async function ensureChatSessions(force = false) {
  if (!bridge || chatSessionsLoading) return;
  if (state.chat.sessionsLoaded && !force) return;
  chatSessionsLoading = true;
  state.chat.sessionsLoaded = true;
  try {
    const result = await bridge.chat.listSessions();
    state.chat.sessions = Array.isArray(result.data) ? result.data : [];
    state.chat.sessionsState = result.freshness?.state ?? "unavailable";
    state.chat.sessionsError = result.freshness?.reason ?? null;
    if (state.chat.activeId && !state.chat.sessions.some((session) => session.conversationId === state.chat.activeId)) {
      const stillStreaming = state.chat.streams.has(state.chat.activeId);
      if (!stillStreaming) {
        state.chat.activeId = null;
        state.chat.activeSession = null;
      }
    }
  } catch (error) {
    state.chat.sessionsState = "unavailable";
    state.chat.sessionsError = error?.safeMessage ?? error?.message ?? "Chat 会话不可用。";
  } finally {
    chatSessionsLoading = false;
  }
  if (state.view === "chat") scheduleChatRender();
}

async function createChatSession() {
  if (!bridge) return null;
  const mode = state.chatMode === "pinned" ? "pinned" : "auto";
  if (mode === "pinned" && !state.chatAccountRef) {
    notify("请选择置顶账号，或切换到自动路由。");
    return null;
  }
  saveChatConfig();
  try {
    const created = await bridge.chat.createSession({
      mode,
      accountRef: mode === "pinned" ? state.chatAccountRef : null,
    });
    const session = created.data;
    state.chat.sessions = [toSessionSummary(session), ...state.chat.sessions.filter((entry) => entry.conversationId !== session.conversationId)];
    state.chat.configs.set(session.conversationId, { provider: state.chatProvider, model: state.chatModel, path: state.chatPath });
    const draft = state.chat.drafts.get(state.chat.activeId ?? "") ?? "";
    if (draft) state.chat.drafts.set(session.conversationId, draft);
    state.chat.activeId = session.conversationId;
    state.chat.activeSession = session;
    state.chat.loadingSession = false;
    state.chat.renameId = null;
    state.chat.deleteConfirmId = null;
    render();
    document.getElementById("chat-input")?.focus();
    return session;
  } catch (error) {
    notify(error?.safeMessage ?? "创建会话失败。");
    return null;
  }
}

async function selectChatSession(conversationId) {
  if (!bridge || !conversationId) return;
  if (state.chat.activeId === conversationId && state.chat.activeSession) return;
  saveChatConfig();
  state.chat.activeId = conversationId;
  state.chat.activeSession = null;
  state.chat.loadingSession = true;
  state.chat.renameId = null;
  state.chat.deleteConfirmId = null;
  state.chat.autoScroll = true;
  render();
  try {
    const loaded = await bridge.chat.getSession(conversationId);
    if (state.chat.activeId !== conversationId) return;
    state.chat.activeSession = loaded.data;
    applyChatConfig(loaded.data);
  } catch (error) {
    if (state.chat.activeId === conversationId) {
      notify(error?.safeMessage ?? "加载会话失败。");
      state.chat.activeId = null;
      state.chat.activeSession = null;
    }
  } finally {
    state.chat.loadingSession = false;
  }
  if (state.view === "chat") render();
}

async function patchActiveSession(patch) {
  const conversationId = state.chat.activeId;
  if (!conversationId || !bridge) return;
  try {
    const updated = await bridge.chat.updateSession(conversationId, patch);
    const session = updated.data;
    state.chat.sessions = state.chat.sessions.map((entry) => (
      entry.conversationId === conversationId ? toSessionSummary({ ...entry, ...session, messages: session.messages ?? state.chat.activeSession?.messages }) : entry
    ));
    if (state.chat.activeId === conversationId) {
      state.chat.activeSession = {
        ...session,
        messages: state.chat.activeSession?.conversationId === conversationId ? state.chat.activeSession.messages : session.messages,
      };
    }
  } catch (error) {
    notify(error?.safeMessage ?? "会话更新失败。");
  }
}

async function deleteChatSessionById(conversationId) {
  if (!bridge) return;
  try {
    await bridge.chat.deleteSession(conversationId);
    state.chat.sessions = state.chat.sessions.filter((entry) => entry.conversationId !== conversationId);
    state.chat.streams.delete(conversationId);
    state.chat.overlays.delete(conversationId);
    state.chat.retries.delete(conversationId);
    state.chat.configs.delete(conversationId);
    state.chat.drafts.delete(conversationId);
    if (state.chat.activeId === conversationId) {
      state.chat.activeId = null;
      state.chat.activeSession = null;
      state.chat.loadingSession = false;
    }
    state.chat.deleteConfirmId = null;
    state.chat.renameId = null;
    render();
  } catch (error) {
    notify(error?.safeMessage ?? "删除会话失败。");
  }
}

async function submitChatRename(conversationId, value) {
  const title = String(value ?? "").trim().slice(0, 200);
  if (!bridge || !conversationId) return;
  if (state.chat.renameSubmittedFor === conversationId) return;
  state.chat.renameSubmittedFor = conversationId;
  try {
    const updated = await bridge.chat.updateSession(conversationId, { title: title || null });
    const session = updated.data;
    state.chat.sessions = state.chat.sessions.map((entry) => (
      entry.conversationId === conversationId ? toSessionSummary({ ...entry, ...session, messages: session.messages ?? state.chat.activeSession?.messages }) : entry
    ));
    if (state.chat.activeId === conversationId && state.chat.activeSession) {
      state.chat.activeSession = { ...state.chat.activeSession, title: session.title };
    }
  } catch (error) {
    notify(error?.safeMessage ?? "重命名失败。");
  } finally {
    state.chat.renameSubmittedFor = null;
    state.chat.renameId = null;
    if (state.view === "chat") render();
  }
}

function finalizedAssistantFromState(turnState) {
  const message = { role: "assistant", content: turnState.text };
  if (turnState.reasoning) message.reasoning = turnState.reasoning;
  if (turnState.toolCalls?.length) message.toolCalls = turnState.toolCalls.map((call) => ({ ...call }));
  if (turnState.usage) message.usage = turnState.usage;
  if (turnState.provider) message.provider = turnState.provider;
  return message;
}

function finalizeChatTurn(conversationId, session, entry) {
  const chat = state.chat;
  const overlay = chat.overlays.get(conversationId) ?? [];
  const pendingUser = overlay.find((message) => message.role === "user" && message.pending);
  if (entry.state.status === "done") {
    if (chat.activeId === conversationId && chat.activeSession?.conversationId === conversationId) {
      const messages = [...(chat.activeSession.messages ?? [])];
      if (pendingUser) messages.push({ role: "user", content: pendingUser.content });
      messages.push(finalizedAssistantFromState(entry.state));
      const autoTitle = pendingUser ? pendingUser.content.replace(/\s+/g, " ").trim().slice(0, 60) : null;
      chat.activeSession = {
        ...chat.activeSession,
        messages,
        title: chat.activeSession.title ?? autoTitle,
      };
    }
    chat.overlays.delete(conversationId);
    chat.retries.delete(conversationId);
    ensureChatSessions(true);
    return;
  }
  if (entry.state.status === "error" || entry.state.status === "cancelled") {
    if (entry.yielded) {
      overlay.push({
        ...finalizedAssistantFromState(entry.state),
        usageUnavailable: entry.state.usageUnavailable === true,
        finishReason: entry.state.finishReason ?? null,
        status: entry.state.status,
        error: entry.state.error ?? null,
      });
      chat.overlays.set(conversationId, overlay.map((message) => ({ ...message, pending: false, failed: false })));
      // The server logged the user message on the first accepted event; keep the local log in step.
      if (chat.activeId === conversationId && chat.activeSession?.conversationId === conversationId && pendingUser) {
        chat.activeSession = {
          ...chat.activeSession,
          messages: [...(chat.activeSession.messages ?? []), { role: "user", content: pendingUser.content }],
        };
      }
      ensureChatSessions(true);
      return;
    }
    chat.overlays.set(conversationId, overlay.map((message) => ({ ...message, pending: false, failed: true })));
  }
}

async function sendChatMessage({ retry = false } = {}) {
  if (!bridge || disposed) return;
  const chat = state.chat;
  let session = chat.activeSession && chat.activeSession.conversationId === chat.activeId ? chat.activeSession : null;
  if (!session) {
    if (retry) return;
    session = await createChatSession();
    if (!session) return;
  }
  const conversationId = session.conversationId;
  if (chat.streams.has(conversationId)) return;

  let request;
  let userText;
  if (retry) {
    const candidate = chat.retries.get(conversationId);
    if (!candidate) return;
    request = candidate.request;
    userText = candidate.userText;
    chat.retries.delete(conversationId);
    chat.overlays.set(conversationId, (chat.overlays.get(conversationId) ?? []).map((message) => (
      message.role === "user" ? { ...message, pending: true, failed: false } : message
    )));
  } else {
    const text = (chat.drafts.get(conversationId) ?? chat.drafts.get("") ?? "").trim();
    if (!text) return;
    if (!state.chatModel) {
      notify("请先选择模型。");
      return;
    }
    if (state.chatPath === "fallback" && session.mode === "pinned") {
      notify("置顶账号会话不能使用备用引擎。");
      return;
    }
    if (state.chatMode === "pinned") {
      if (!state.chatAccountRef) {
        notify("请选择置顶账号，或切换到自动路由。");
        return;
      }
      if (session.mode !== "pinned" || session.accountRef !== state.chatAccountRef) {
        try {
          const updated = await bridge.chat.updateSession(conversationId, { mode: "pinned", accountRef: state.chatAccountRef });
          session = updated.data;
          if (chat.activeId === conversationId) {
            chat.activeSession = { ...(chat.activeSession ?? session), mode: session.mode, accountRef: session.accountRef };
          }
        } catch (error) {
          notify(error?.safeMessage ?? "置顶账号不可用。");
          return;
        }
      }
    } else if (session.mode !== "auto") {
      try {
        const updated = await bridge.chat.updateSession(conversationId, { mode: "auto", accountRef: null });
        session = updated.data;
        if (chat.activeId === conversationId) {
          chat.activeSession = { ...(chat.activeSession ?? session), mode: "auto", accountRef: null };
        }
      } catch (error) {
        notify(error?.safeMessage ?? "路由模式更新失败。");
        return;
      }
    }
    const baseMessages = chat.activeSession?.conversationId === conversationId ? chat.activeSession.messages ?? [] : session.messages ?? [];
    const messages = buildHistoryMessages(baseMessages, text);
    if (messages.length === 0) return;
    if (messages.length > 200) {
      notify("会话消息过多，请新建会话。");
      return;
    }
    chat.overlays.delete(conversationId);
    chat.retries.delete(conversationId);
    chat.overlays.set(conversationId, [{ role: "user", content: text, pending: true }]);
    request = { conversationId, model: state.chatModel, messages, executionPath: state.chatPath };
    userText = text;
  }

  chat.drafts.delete(conversationId);
  chat.drafts.delete("");
  let turnState;
  try {
    turnState = createChatStreamState({ mode: session.mode === "pinned" ? "pinned" : "auto", accountRef: session.accountRef ?? null });
  } catch {
    turnState = createChatStreamState({});
  }
  const controller = new AbortController();
  const entry = { controller, state: turnState, yielded: false, request, userText };
  chat.streams.set(conversationId, entry);
  chat.autoScroll = true;
  scheduleChatRender();

  try {
    for await (const event of bridge.chat.sendMessage(request, { signal: controller.signal })) {
      entry.yielded = true;
      entry.state = applyChatStreamEvent(entry.state, event);
      scheduleChatRender();
    }
    if (entry.state.status === "idle" || entry.state.status === "streaming") {
      entry.state = applyChatStreamEvent(entry.state, {
        type: "error",
        code: "CHAT_STREAM_INTERRUPTED",
        message: "chat stream ended without a completion frame",
      });
    }
  } catch (error) {
    if (error?.code === "REQUEST_CANCELLED" || controller.signal.aborted) {
      if (entry.state.status === "streaming" || entry.state.status === "idle") {
        try {
          entry.state = applyChatStreamEvent(entry.state, { type: "cancelled", reason: "cancelled by user" });
        } catch { /* keep prior state */ }
      }
    } else if (entry.state.status === "error" || entry.state.status === "done" || entry.state.status === "cancelled") {
      // Already terminal through a typed event.
    } else if (entry.yielded) {
      try {
        entry.state = applyChatStreamEvent(entry.state, {
          type: "error",
          code: publicChatErrorCode(error),
          message: error?.safeMessage ?? error?.message ?? "chat stream was interrupted",
        });
      } catch { /* keep prior partial output */ }
    } else {
      chat.retries.set(conversationId, {
        request,
        userText,
        error: {
          code: publicChatErrorCode(error),
          message: error?.safeMessage ?? error?.message ?? "chat request failed",
        },
      });
    }
  } finally {
    if (chat.streams.get(conversationId) === entry) chat.streams.delete(conversationId);
    finalizeChatTurn(conversationId, session, entry);
    scheduleChatRender();
  }
}

async function copyChatText(text) {
  try {
    await navigator.clipboard.writeText(String(text ?? ""));
    notify("已复制消息。");
  } catch {
    notify("复制失败：当前环境不允许访问剪贴板。");
  }
}

function renderInlineInto(parent, text) {
  for (const token of parseInline(text)) {
    if (token.type === "code") parent.append(h("code", { class: "chat-inline-code" }, token.text));
    else if (token.type === "strong") parent.append(h("strong", {}, token.text));
    else if (token.type === "em") parent.append(h("em", {}, token.text));
    else parent.append(document.createTextNode(token.text));
  }
}

function renderMarkdownInto(container, text) {
  const blocks = parseMarkdown(text);
  for (const block of blocks) {
    if (block.type === "code") {
      container.append(h("pre", { class: "chat-code", "data-lang": block.lang || null }, h("code", {}, block.text)));
    } else if (block.type === "heading") {
      const node = h(`h${Math.min(4, block.level + 2)}`, { class: "chat-md-heading" });
      renderInlineInto(node, block.text);
      container.append(node);
    } else if (block.type === "list") {
      const listNode = h(block.ordered ? "ol" : "ul", { class: "chat-md-list" });
      for (const item of block.items) {
        const li = h("li", {});
        renderInlineInto(li, item);
        listNode.append(li);
      }
      container.append(listNode);
    } else if (block.type === "quote") {
      const node = h("blockquote", { class: "chat-md-quote" });
      renderInlineInto(node, block.text);
      container.append(node);
    } else {
      const node = h("p", { class: "chat-md-paragraph" });
      renderInlineInto(node, block.text);
      container.append(node);
    }
  }
}

function renderChatMessage(message, { key, streaming = false } = {}) {
  const role = message.role === "user" ? "user" : "assistant";
  const article = h("article", { class: `chat-message ${role}${message.status ? ` status-${message.status}` : ""}${streaming ? " streaming" : ""}`, "data-message-key": key });
  const head = h("div", { class: "chat-message-head" },
    h("span", { class: "chat-message-role" }, role === "user" ? "你" : "助手"),
    message.provider ? (() => {
      const path = describeExecutionPath(message.provider);
      const label = path.id === "fallback" ? `${path.label} · ${path.detail ?? ""}`.trim() : String(message.provider);
      return badge(label, path.id === "fallback" ? "warn" : "info", `执行路径：${path.label}${path.detail ? ` · ${path.detail}` : ""}`);
    })() : null,
    streaming ? badge("生成中…", "warn", "正在接收流式响应") : null,
    message.status === "error" ? badge("中断", "bad", "响应在完成前中断；不会自动重试") : null,
    message.status === "cancelled" ? badge("已停止", "warn", "用户停止了生成") : null,
    message.pending ? badge("发送中", "info", "等待服务端接受") : null,
    message.failed ? badge("未接受", "bad", "请求未被服务端接受") : null,
    message.finishReason ? badge(finishReasonLabel(message.finishReason), "good", `finish_reason=${message.finishReason}`) : null,
  );
  article.append(head);

  const body = h("div", { class: "chat-message-body" });
  if (role === "user") {
    body.append(h("div", { class: "chat-user-text" }, message.content ?? ""));
  } else {
    if (message.reasoning) {
      const details = h("details", {
        class: "chat-reasoning",
        open: state.chat.reasoningOpen.has(key),
        ontoggle: (event) => {
          if (event.currentTarget.open) state.chat.reasoningOpen.add(key);
          else state.chat.reasoningOpen.delete(key);
        },
      }, h("summary", {}, "推理过程（Reasoning）"), h("pre", { class: "chat-reasoning-text" }, message.reasoning));
      body.append(details);
    }
    const content = typeof message.content === "string" ? message.content : "";
    if (content) {
      const contentBox = h("div", { class: "chat-markdown" });
      renderMarkdownInto(contentBox, content);
      body.append(contentBox);
    } else if (streaming) {
      body.append(h("div", { class: "chat-typing" }, "等待响应…"));
    } else if (message.toolCalls?.length) {
      body.append(h("div", { class: "chat-typing" }, "无文本内容"));
    }
    if (Array.isArray(message.toolCalls) && message.toolCalls.length > 0) {
      const toolBox = h("div", { class: "chat-tools" }, h("div", { class: "chat-tools-label" }, "工具调用预览 · 仅展示，不执行"));
      for (const call of message.toolCalls) {
        toolBox.append(h("div", { class: "chat-tool-call" },
          h("div", { class: "chat-tool-head" }, h("strong", {}, call.name || "未命名工具"), call.id ? h("code", { class: "chat-inline-code" }, call.id) : null),
          h("pre", { class: "chat-tool-args" }, typeof call.arguments === "string" && call.arguments ? call.arguments : "（尚无参数）"),
        ));
      }
      body.append(toolBox);
    }
    if (message.status === "error") {
      const code = message.error?.code ? ` · ${message.error.code}` : "";
      body.append(h("div", { class: "chat-message-error", role: "alert" }, `已中断${code}：${message.error?.message ?? "响应失败"}`));
    } else if (message.status === "cancelled") {
      body.append(h("div", { class: "chat-message-note" }, "已停止生成，保留已收到的内容。"));
    }
    const usageText = formatUsage(message.usage, message.usageUnavailable === true);
    if (usageText || message.status === "done" || message.finishReason) {
      const foot = h("div", { class: "chat-message-foot" });
      if (usageText) foot.append(h("span", {}, `用量：${usageText}`));
      if (message.usageUnavailable) foot.append(badge("用量不可用", "neutral", "完成帧已到但用量结尾帧缺失"));
      if (foot.childNodes.length || content) {
        foot.append(h("button", {
          class: "chat-copy",
          type: "button",
          onclick: () => copyChatText(content),
        }, "复制"));
      }
      if (foot.childNodes.length) body.append(foot);
    }
  }
  article.append(body);
  if (role === "user" && message.content) {
    article.append(h("div", { class: "chat-message-foot" },
      h("button", { class: "chat-copy", type: "button", onclick: () => copyChatText(message.content) }, "复制"),
    ));
  }
  return article;
}

function renderChat() {
  const built = currentProviderView();
  const chat = state.chat;
  if (bridge && !chat.sessionsLoaded) ensureChatSessions();
  const nestCatalog = Array.isArray(state.snapshot?.nestProviders) && state.snapshot.nestProviders.length > 0
    ? state.snapshot.nestProviders
    : built.providers.map((provider) => ({ id: provider.id, name: provider.name }));
  const nestIds = new Set(nestCatalog.map((provider) => provider.id));
  const providers = nestCatalog.map((provider) => provider.id);
  if (state.chatProvider && !providers.includes(state.chatProvider)) state.chatProvider = "";

  const modelMap = new Map();
  const qualifiedNest = (provider, rawId) => {
    if (!nestIds.has(provider) || typeof rawId !== "string" || !rawId) return null;
    return rawId.startsWith(`${provider}/`) ? rawId : `${provider}/${rawId}`;
  };
  for (const model of built.availableModels) {
    if (typeof model.id !== "string") continue;
    const sep = model.id.indexOf("/");
    if (sep > 0 && nestIds.has(model.id.slice(0, sep))) modelMap.set(model.id, model.displayName ?? null);
  }
  for (const account of built.accounts) {
    if (account.models?.state === "listed") {
      for (const rawId of account.models.ids ?? []) {
        const id = qualifiedNest(account.provider, rawId);
        if (id && !modelMap.has(id)) modelMap.set(id, null);
      }
    }
  }
  let modelIds = [...modelMap.keys()].sort((a, b) => a.localeCompare(b));
  if (state.chatProvider) modelIds = modelIds.filter((id) => id.startsWith(`${state.chatProvider}/`));
  if (state.chatModel && !modelIds.includes(state.chatModel)) state.chatModel = "";

  const eligibleAccounts = built.accounts.filter((account) => account.enabled?.state === "enabled"
    && (!state.chatProvider || account.provider === state.chatProvider));
  if (state.chatAccountRef && !eligibleAccounts.some((account) => account.accountRef === state.chatAccountRef)) {
    state.chatAccountRef = "";
  }

  const providerOptions = [
    { value: "", label: "全部 Nest 渠道" },
    ...nestCatalog.map((provider) => ({ value: provider.id, label: provider.name })),
  ];
  const modelOptions = [{ value: "", label: modelIds.length ? "选择模型…" : "暂无可用模型" }, ...modelIds.map((id) => ({ value: id, label: id }))];
  const accountOptions = [
    { value: "", label: eligibleAccounts.length ? "选择已启用账号…" : "暂无已启用账号" },
    ...eligibleAccounts.map((account) => ({
      value: account.accountRef,
      label: `${account.title}${account.providerName ? ` · ${account.providerName}` : ""}`,
    })),
  ];

  const activeId = chat.activeId;
  const activeSession = activeId && chat.activeSession?.conversationId === activeId ? chat.activeSession : null;
  const activeStream = activeId ? chat.streams.get(activeId) : null;
  const busy = Boolean(activeStream);
  const fallbackView = describeFallbackStatus(state.snapshot?.fallback ?? null);
  const activePath = activeStream?.state?.provider ? describeExecutionPath(activeStream.state.provider) : null;
  const selectedPathLabel = { auto: "自动（主通道优先）", primary: "仅主通道", fallback: "仅备用引擎" }[state.chatPath] ?? "自动（主通道优先）";
  const currentPathText = activePath
    ? `${activePath.label}${activePath.detail ? ` · ${activePath.detail}` : ""}`
    : selectedPathLabel;
  const activeOverlay = activeId ? chat.overlays.get(activeId) ?? [] : [];
  const retryCandidate = activeId ? chat.retries.get(activeId) : null;

  const syncSelection = (patch) => {
    if (!activeId) return;
    patchActiveSession(patch).then(() => { if (state.view === "chat") render(); });
  };

  const toolbar = h(
    "div",
    { class: "chat-toolbar" },
    h(
      "div",
      { class: "chat-selects" },
      selectEl(
        "chat-mode",
        state.chatMode,
        [
          { value: "auto", label: "自动路由" },
          { value: "pinned", label: "置顶账号" },
        ],
        (value) => {
          state.chatMode = value;
          if (value === "auto") {
            state.chatAccountRef = "";
            syncSelection({ mode: "auto", accountRef: null });
          }
          render();
        },
        false,
        "路由模式",
      ),
      selectEl(
        "chat-path",
        state.chatPath,
        [
          { value: "auto", label: "自动（主通道失败后降级）" },
          { value: "primary", label: "仅主通道" },
          { value: "fallback", label: "仅备用引擎" },
        ],
        (value) => {
          state.chatPath = value;
          saveChatConfig();
          render();
        },
        false,
        "执行路径",
      ),
      selectEl(
        "chat-provider",
        state.chatProvider,
        providerOptions,
        (value) => {
          state.chatProvider = value;
          if (state.chatModel && value && !state.chatModel.startsWith(`${value}/`)) state.chatModel = "";
          saveChatConfig();
          render();
        },
        false,
        "Chat Provider",
      ),
      selectEl(
        "chat-model",
        state.chatModel,
        modelOptions,
        (value) => {
          state.chatModel = value;
          saveChatConfig();
          render();
        },
        modelIds.length === 0,
        "Chat 模型",
      ),
      selectEl(
        "chat-account",
        state.chatAccountRef,
        accountOptions,
        (value) => {
          state.chatAccountRef = value;
          if (state.chatMode === "pinned") syncSelection({ mode: "pinned", accountRef: value });
          render();
        },
        state.chatMode !== "pinned" || eligibleAccounts.length === 0,
        "置顶账号",
      ),
    ),
    h("div", { class: "chat-toolbar-actions" },
      h("button", {
        id: "chat-autoscroll",
        class: "button secondary",
        type: "button",
        title: "新消息到达时自动滚动到末尾",
        onclick: () => {
          chat.autoScroll = !chat.autoScroll;
          state.chat.scrollTop = Number.POSITIVE_INFINITY;
          render();
        },
      }, `自动滚动：${chat.autoScroll ? "开" : "关"}`),
      !chat.autoScroll ? h("button", {
        class: "button secondary",
        type: "button",
        onclick: () => { chat.autoScroll = true; render(); },
      }, "跳到最新") : null,
    ),
  );

  const searchValue = chat.search ?? "";
  const filteredSessions = chat.sessions.filter((session) => {
    if (!searchValue.trim()) return true;
    const needle = searchValue.trim().toLowerCase();
    return sessionTitle(session, "新对话").toLowerCase().includes(needle);
  });

  const history = h(
    "aside",
    { class: "chat-history" },
    h("div", { class: "eyebrow" }, "会话"),
    h("button", { class: "button secondary", type: "button", disabled: !bridge, onclick: () => { createChatSession(); } }, "＋ 新建会话"),
    h("input", {
      id: "chat-search",
      class: "chat-search",
      type: "search",
      placeholder: "搜索会话标题…",
      "aria-label": "搜索会话",
      value: searchValue,
      oninput: (event) => { chat.search = event.target.value; render(); },
    }),
    h("div", { class: "history-label" }, "本地会话"),
    ...(chat.sessionsState === "unavailable" && chat.sessionsError ? [h("div", { class: "chat-history-note" }, `会话列表不可用：${chat.sessionsError}`)] : []),
    ...(filteredSessions.length === 0
      ? [h("div", { class: "history-empty" }, chat.sessions.length === 0 ? "暂无本地会话" : "没有匹配的会话")]
      : filteredSessions.map((session) => {
        const selected = session.conversationId === activeId;
        const renaming = chat.renameId === session.conversationId;
        const confirming = chat.deleteConfirmId === session.conversationId;
        const title = sessionTitle(session, "新对话");
        if (renaming) {
          return h("div", { class: "history-item selected renaming", key: session.conversationId },
            h("input", {
              id: "chat-rename-input",
              class: "chat-rename-input",
              type: "text",
              value: chat.renameValue ?? title,
              "aria-label": "会话标题",
              oninput: (event) => { chat.renameValue = event.target.value; },
              onkeydown: (event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitChatRename(session.conversationId, chat.renameValue ?? title);
                } else if (event.key === "Escape") {
                  chat.renameId = null;
                  render();
                }
              },
            }),
            h("div", { class: "history-item-actions" },
              h("button", { class: "history-action", type: "button", onclick: () => submitChatRename(session.conversationId, chat.renameValue ?? title) }, "保存"),
              h("button", { class: "history-action", type: "button", onclick: () => { chat.renameId = null; render(); } }, "取消"),
            ),
          );
        }
        return h("div", {
          class: `history-item${selected ? " selected" : ""}`,
          key: session.conversationId,
          role: "button",
          tabindex: "0",
          "aria-current": selected ? "true" : null,
          onclick: () => { selectChatSession(session.conversationId); },
          onkeydown: (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              selectChatSession(session.conversationId);
            }
          },
        },
          h("div", { class: "history-item-title" }, title),
          h("div", { class: "history-item-meta" }, `${session.messageCount ?? 0} 条消息${session.mode === "pinned" ? " · 置顶" : " · 自动"}`),
          h("div", { class: "history-item-actions" },
            h("button", {
              class: "history-action",
              type: "button",
              title: "重命名会话",
              onclick: (event) => {
                event.stopPropagation();
                chat.renameId = session.conversationId;
                chat.renameValue = session.title ?? "";
                render();
                document.getElementById("chat-rename-input")?.focus();
              },
            }, "重命名"),
            h("button", {
              class: `history-action${confirming ? " danger" : ""}`,
              type: "button",
              title: confirming ? "再次点击确认删除" : "删除会话",
              onclick: (event) => {
                event.stopPropagation();
                if (confirming) deleteChatSessionById(session.conversationId);
                else { chat.deleteConfirmId = session.conversationId; render(); }
              },
            }, confirming ? "确认删除" : "删除"),
          ),
        );
      })),
    h("div", { class: "chat-history-note" }, "会话保存在当前 Magpie 进程内存中，重启后清空。聊天内容不会写入浏览器存储。"),
  );

  const messageNodes = [];
  if (activeSession?.conversationId === activeId) {
    (activeSession.messages ?? []).forEach((message, index) => {
      messageNodes.push(renderChatMessage(message, { key: `${activeId}:m:${index}` }));
    });
  }
  activeOverlay.forEach((message, index) => {
    messageNodes.push(renderChatMessage(message, { key: `${activeId}:o:${index}` }));
  });
  if (activeStream) {
    const turnState = activeStream.state;
    const streaming = turnState.status === "idle" || turnState.status === "streaming";
    messageNodes.push(renderChatMessage({
      role: "assistant",
      content: turnState.text,
      reasoning: turnState.reasoning,
      toolCalls: turnState.toolCalls,
      usage: turnState.usage,
      usageUnavailable: turnState.usageUnavailable,
      finishReason: turnState.finishReason,
      provider: turnState.provider,
      status: turnState.status === "idle" ? null : turnState.status,
      error: turnState.error,
    }, { key: `${activeId}:s`, streaming }));
  }

  let body;
  if (chat.loadingSession && !activeSession) {
    body = h("div", { class: "chat-body" }, h("div", { class: "chat-empty" }, h("p", {}, "正在加载会话…")));
  } else if (messageNodes.length === 0) {
    body = h("div", { class: "chat-body" },
      h("div", { class: "chat-empty" },
        h("div", { class: "chat-emblem" }, h("img", { src: "./icon.svg", alt: "" })),
        h("h2", {}, activeSession ? "开始这段对话" : "开始新的对话"),
        h("p", {}, activeSession
          ? "输入消息并选择模型；账号路由由会话自身的自动/置顶配置决定。"
          : "选择 Provider、模型与账号路由，发送第一条消息时会自动创建会话。"),
        h("div", { class: "chat-reuse" }, "ACCOUNT REUSE · 不制造冗余请求"),
      ));
  } else {
    body = h("div", { class: "chat-messages", id: "chat-messages", role: "log", "aria-live": "polite", onscroll: (event) => {
      const el = event.currentTarget;
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
      if (atBottom !== chat.autoScroll) {
        chat.autoScroll = atBottom;
        const toggle = document.getElementById("chat-autoscroll");
        if (toggle) toggle.textContent = `自动滚动：${atBottom ? "开" : "关"}`;
      }
      chat.scrollTop = el.scrollTop;
    } }, ...messageNodes);
  }

  const draftKey = activeId ?? "";
  const draft = chat.drafts.get(draftKey) ?? "";
  const streamingNow = busy && activeStream && (activeStream.state.status === "idle" || activeStream.state.status === "streaming");
  const canSend = Boolean(bridge) && !busy && Boolean(draft.trim()) && Boolean(state.chatModel);

  const retryBanner = retryCandidate ? h("div", { class: "chat-retry", role: "alert" },
    h("div", { class: "chat-retry-text" }, `发送失败：${retryCandidate.error?.message ?? "请求未被接受"}（请求未被接受，可安全重试）`),
    h("button", { class: "button secondary", type: "button", onclick: () => sendChatMessage({ retry: true }) }, "重新发送"),
  ) : null;

  const composer = h(
    "div",
    { class: "chat-composer" },
    retryBanner,
    h(
      "div",
      { class: "composer-box" },
      h("textarea", {
        id: "chat-input",
        rows: "3",
        disabled: !bridge,
        value: draft,
        placeholder: busy ? "正在生成回复…可先输入下一条消息" : "输入消息…（Enter 发送 · Shift+Enter 换行）",
        "aria-label": "消息输入",
        oninput: (event) => { chat.drafts.set(draftKey, event.target.value); },
        onkeydown: (event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            if (canSend) sendChatMessage();
          }
        },
      }),
      h(
        "div",
        { class: "composer-foot" },
        h("span", { class: "composer-hint" }, busy
          ? "正在接收流式响应…"
          : "Enter 发送 · Shift+Enter 换行 · 账号选择由会话持有"),
        h("div", { class: "composer-actions" },
          streamingNow ? h("button", { class: "button secondary", type: "button", onclick: () => { bridge?.chat.cancel(activeId); notify("正在停止生成…"); } }, "停止生成") : null,
          h("button", { class: "button primary", type: "button", disabled: !canSend, onclick: () => sendChatMessage() }, "发送"),
        ),
      ),
    ),
  );

  return [
    pageHead("CHAT", "Chat", "复用 Magpie 账号与模型目录；Desktop 与 Web 共用同一 Chat Pipeline。", badge("Chat", "info", "会话保存在当前进程内存中，重启后清空")),
    ...connectionBanners(),
    banner("真实 Host / Provider 端到端尚未验证（Stage 3.4.5）；页面不会展示未经确认的认证或计费状态。", "info"),
    h("div", { class: "chat-shell" }, history, h("div", { class: "chat-main" },
      h("div", { class: "chat-runtime-strip", id: "chat-runtime-strip" },
        badge(`当前执行路径：${currentPathText}`, activePath?.id === "fallback" ? "warn" : "info", "发送前为已选执行路径，收到首个事件后以实际响应为准"),
        badge(fallbackView.label, fallbackView.tone, "备用引擎来自本地只读快照，不代表已验证真实浏览器引擎"),
        h("span", { class: "chat-runtime-detail" }, fallbackView.detail),
      ),
      toolbar, body, composer)),
  ];
}

function renderBrowser() {
  const snapshot = bridge ? bridge.getSnapshot() : null;
  const runtime = describeBrowserRuntime(snapshot?.browser ?? null);
  const badges = {
    "playwright-chromium": "Pw",
    "chrome-for-testing": "Ch",
    "system-chrome": "Cr",
    lightpanda: "Lp",
    obscura: "Ob",
  };

  const preferred = runtime.preferredEngine;
  const preferredSourceLabels = {
    system: "系统引擎（优先使用，不下载）",
    installed: "已安装引擎",
    "download-required": "需要下载（仅此引擎会下载到共享缓存目录）",
  };
  const preferredName = preferred
    ? (runtime.engines.find((engine) => engine.id === preferred.id)?.name ?? preferred.id)
    : "无可用引擎";
  const preferredText = preferred
    ? `${preferredName} · ${preferredSourceLabels[preferred.source] ?? preferred.source}`
    : (runtime.available ? "无可用引擎" : "运行时未接入");

  const cards = runtime.engines.map((engine) => {
    const configured = engine.configured.includes("Enabled");
    const isPreferred = preferred?.id === engine.id;
    return h(
      "article",
      { class: "engine-card" },
      h("div", { class: "engine-icon" }, badges[engine.id] ?? initialOf(engine.name)),
      h("h3", {}, engine.name),
      h("p", {}, engine.detail),
      h(
        "div",
        { class: "account-meta" },
        badge(configured ? "配置已启用" : "配置未启用", configured ? "enabled" : "disabled", engine.configured),
        isPreferred ? badge("首选引擎", "enabled", preferredText) : null,
        badge(runtime.available ? `安装状态：${engine.installation}` : "安装状态未知", "neutral", engine.installation),
        badge(runtime.available ? engine.verification : "未验证", "neutral", engine.verification),
      ),
      h("button", { class: "button secondary", type: "button", disabled: true }, "操作尚未开放"),
    );
  });

  const strategy = h(
    "section",
    { class: "panel" },
    h("div", { class: "panel-head" }, h("div", {}, h("h2", { class: "panel-title" }, "策略与约束"), h("div", { class: "panel-sub" }, "只读检查；不给运行时状态背书"))),
    h(
      "div",
      { class: "detail-list" },
      detailRow("当前首选引擎", preferredText),
      detailRow("选择顺序", "系统 Chrome/Chromium 优先 → 已安装引擎 → 仅按需下载一个默认引擎"),
      detailRow("下载目录", "共享用户目录：Linux ~/.local/share · macOS Application Support · Windows LOCALAPPDATA"),
      detailRow("安全校验", "版本锁定 · SHA-256 · 原子安装（设计与测试目标）"),
    ),
  );

  const healthPanel = runtime.available
    ? h(
      "section",
      { class: "panel" },
      h("div", { class: "panel-head" }, h("div", {}, h("h2", { class: "panel-title" }, "运行时健康"), h("div", { class: "panel-sub" }, "来自本地只读状态快照"))),
      h(
        "div",
        { class: "detail-list" },
        detailRow("健康状态", runtime.healthStatus),
        detailRow("进程 / CDP 连接 / 会话", `${runtime.processCount} / ${runtime.connectionCount} / ${runtime.sessionCount}`),
        detailRow("健康计数", runtime.counts ? `健康 ${runtime.counts.healthy} · 降级 ${runtime.counts.degraded} · 异常 ${runtime.counts.unhealthy} · 未知 ${runtime.counts.unknown}` : "暂无"),
        detailRow("快照时间", runtime.at ? formatTimestamp(runtime.at) : "未知"),
      ),
    )
    : h(
      "section",
      { class: "panel" },
      h("div", { class: "panel-head" }, h("div", {}, h("h2", { class: "panel-title" }, "运行时健康"), h("div", { class: "panel-sub" }, runtime.reason))),
    );

  return [
    pageHead(
      "BROWSER RUNTIME",
      "Browser Runtime",
      "浏览器引擎目录与运行时状态；页面不探测、下载、安装或启动任何引擎。",
      badge(runtime.runtimeConfigured ? "配置已启用" : "配置未启用", runtime.runtimeConfigured ? "enabled" : "disabled", runtime.note),
    ),
    ...connectionBanners(),
    banner(runtime.note, "info"),
    h("div", { class: "engine-grid" }, cards),
    healthPanel,
    strategy,
  ];
}

function detailRow(label, value) {
  return h("div", { class: "detail-row" }, h("span", {}, label), h("strong", {}, value));
}

function renderActivity() {
  const all = bridge ? bridge.getActivity() : [];
  const category = (entry) => {
    if (entry.kind === "connection" || entry.kind === "stream") return "connection";
    if (entry.kind === "refresh" || entry.kind === "operation") return "refresh";
    if (entry.kind === "security") return "security";
    if (entry.kind === "settings") return "settings";
    return "other";
  };
  const items = all
    .filter((entry) => state.activityFilter === "all" || category(entry) === state.activityFilter)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const controls = h(
    "div",
    { class: "filters" },
    selectEl(
      "activity-filter",
      state.activityFilter,
      [
        { value: "all", label: "全部事件" },
        { value: "connection", label: "连接与事件流" },
        { value: "refresh", label: "刷新与操作" },
        { value: "security", label: "安全" },
        { value: "settings", label: "设置" },
        { value: "other", label: "其他" },
      ],
      (value) => {
        state.activityFilter = value;
        render();
      },
      false,
      "筛选活动记录",
    ),
    h(
      "button",
      {
        class: "activity-clear",
        type: "button",
        disabled: all.length === 0,
        onclick: () => {
          bridge?.clearActivity();
          render();
        },
      },
      "清空",
    ),
  );

  const symbols = { connection: "⇄", stream: "≋", refresh: "↻", operation: "＋", security: "!", settings: "⚙", other: "·" };
  const titles = {
    connection: "连接",
    stream: "事件流",
    refresh: "刷新",
    operation: "操作",
    security: "安全",
    settings: "设置",
    other: "事件",
  };

  return [
    pageHead("LOCAL AUDIT TRAIL", "活动记录", "仅保留页面内脱敏事件；不包含提示词内容、Token、PIN 或 Cookie。", controls),
    ...connectionBanners(),
    items.length === 0
      ? h("div", { class: "activity-empty" }, all.length === 0 ? "暂无活动记录。刷新或切换视图后会记录页面事件。" : "没有匹配当前筛选的活动记录。")
      : h(
          "div",
          { class: "activity-list" },
          items.map((entry) =>
            h(
              "div",
              { class: "activity-row" },
              h("div", { class: "activity-symbol", "aria-hidden": "true" }, symbols[entry.kind] ?? "·"),
              h(
                "div",
                {},
                h("div", { class: "activity-title" }, titles[entry.kind] ?? entry.kind),
                h("div", { class: "activity-desc" }, entry.message),
              ),
              h("div", { class: "activity-time" }, formatTimestamp(entry.at)),
            ),
          ),
        ),
  ];
}

function settingRow(name, description, control) {
  return h(
    "div",
    { class: "setting-row" },
    h("div", {}, h("div", { class: "setting-name" }, name), h("div", { class: "setting-desc" }, description)),
    control,
  );
}

function renderSettings() {
  const prefs = state.prefs;
  const themeSelect = selectEl(
    "setting-theme",
    prefs.theme,
    [
      { value: "system", label: "跟随系统" },
      { value: "light", label: "浅色" },
      { value: "dark", label: "深色" },
    ],
    (value) => updatePreferences({ theme: value }),
    false,
    "主题",
  );
  const lang = hostLang();
  const languageSelect = selectEl("setting-language", lang, [{ value: lang, label: LANGUAGE_NAMES[lang] ?? "Nest" }], () => {}, true, "页面语言");
  const refreshSelect = selectEl(
    "setting-refresh",
    prefs.refreshMs,
    REFRESH_CHOICES.map((value) => ({ value, label: REFRESH_LABELS[value] ?? `${Math.round(value / 1000)} 秒` })),
    (value) => updatePreferences({ refreshMs: Number(value) }),
    false,
    "自动刷新间隔",
  );
  const compactSwitch = h("button", {
    class: `switch${prefs.compact ? " on" : ""}`,
    type: "button",
    "aria-label": "紧凑布局",
    "aria-pressed": prefs.compact ? "true" : "false",
    onclick: () => updatePreferences({ compact: !prefs.compact }),
  });

  const displayPanel = h(
    "section",
    { class: "panel" },
    h("div", { class: "panel-head" }, h("h2", { class: "panel-title" }, "界面与显示")),
    settingRow("语言", "界面语言跟随 Magpie Host 设置；页面名称按 Host 语言显示。", languageSelect),
    settingRow("主题", "跟随系统，或固定浅色 / 深色。", themeSelect),
    settingRow("紧凑布局", "减少卡片与内容区间距，适合小屏幕。", compactSwitch),
    settingRow("诊断详情", "活动记录仅显示经过脱敏的页面事件。", badge("已脱敏", "good", "不显示凭据或提示词内容")),
  );

  const dataPanel = h(
    "section",
    { class: "panel" },
    h("div", { class: "panel-head" }, h("h2", { class: "panel-title" }, "数据与隐私")),
    settingRow("自动刷新", "按间隔请求 Host Bridge 只读快照；离开页面时暂停。", refreshSelect),
    settingRow("记录提示词内容", "不记录、不展示提示词。", badge("关闭", "good", "始终关闭")),
    settingRow("凭据存储", "页面不保存 API Key、Token、PIN 或 Cookie。", badge("Host 管理", "good", "凭据由 Magpie Host 管理")),
    settingRow(
      "恢复默认",
      "重置主题、刷新间隔与紧凑布局。",
      h(
        "button",
        {
          class: "button secondary",
          type: "button",
          onclick: () => updatePreferences({ theme: "system", refreshMs: 60_000, compact: false }),
        },
        "恢复默认",
      ),
    ),
  );

  const notice = h(
    "section",
    { class: "panel" },
    h("div", { class: "notice" }, svgIcon("shield"), h("div", {}, "这些设置只保存在当前页面的非敏感本地存储中；不包含账号、Token、PIN、Cookie 或提示词内容。页面不会直接访问外部网络。")),
  );

  return [
    pageHead("PREFERENCES", "设置", "仅保存非敏感页面偏好；实际账号与凭据始终由 Magpie Host 管理。"),
    ...connectionBanners(),
    h("div", { class: "settings-grid" }, displayPanel, dataPanel),
    notice,
  ];
}

function openProviderModal(providerId) {
  const built = currentProviderView();
  const group = built.providers.find((entry) => entry.id === providerId);
  if (!group) return;
  const aggregate = aggregateGroup(group);
  modalTitle.textContent = group.name;
  modalDescription.textContent = `${group.id} · ${group.accounts.length} 个账号 · 只读数据`;
  const quotaRows = [];
  const seenQuota = new Set();
  for (const account of group.accounts) {
    for (const row of account.quotaRows ?? []) {
      const key = `${row.name}|${row.status}|${row.readAtText}|${row.error ?? ""}`;
      if (seenQuota.has(key)) continue;
      seenQuota.add(key);
      quotaRows.push(row);
    }
  }

  const bodyChildren = [
    h(
      "div",
      { class: "detail-list" },
      detailRow("Provider ID", group.id),
      detailRow("账号条目", String(group.accounts.length)),
      detailRow("启用状态", aggregate.text),
      detailRow("认证状态", "未知"),
      detailRow("模型可见性", groupModelsLabel(group)),
    ),
    h("div", { class: "panel-sub" }, "账号条目（认证状态未知）"),
    ...(group.accounts.length === 0 ? [h("div", { class: "panel-sub" }, "尚未在 Magpie 中登录或启用该渠道。")] : []),
    h(
      "div",
      { class: "account-list" },
      group.accounts.map((account) => {
        const meta = [account.provider, account.plan, account.user].filter(Boolean).join(" · ");
        return h(
          "div",
          { class: "account-card" },
          h(
            "div",
            { class: "account-top" },
            h("div", { class: "account-avatar" }, initialOf(account.title || account.providerName)),
            h("div", { class: "account-info" }, h("div", { class: "account-name" }, account.title), h("div", { class: "account-id" }, meta || account.accountRef || "accountRef 未提供")),
          ),
          h("div", { class: "account-meta" }, enabledBadge(account), badge("认证未知", "unknown", account.authentication?.detail ?? "没有认证证据"), modelsBadge(account.models)),
          account.models?.ids?.length ? h("div", { class: "model-id" }, account.models.ids.join(" · ")) : null,
        );
      }),
    ),
  ];

  if (quotaRows.length > 0) {
    bodyChildren.push(h("div", { class: "panel-sub" }, "配额快照（按 Provider 关联，只读缓存）"));
    bodyChildren.push(h("div", { class: "quota-stack" }, quotaRows.map((row) => renderQuotaItem(row))));
  }
  if (built.errors.length > 0) {
    bodyChildren.push(banner(`部分数据源不可用：${built.errors.join("；")}`, "warn"));
  }

  modalBody.replaceChildren(...bodyChildren.filter(Boolean));
  providerModal.classList.add("open");
  modalClose.focus();
}

function closeModal() {
  providerModal.classList.remove("open");
}

async function updatePreferences(patch) {
  if (!bridge) {
    state.prefs = savePreferences(getStorage(), { ...state.prefs, ...patch });
    applyDisplayPreferences();
    scheduleRefresh();
    render();
    return;
  }
  try {
    const updated = await bridge.settings.update(patch);
    state.prefs = updated.data;
    applyDisplayPreferences();
    bridge.logActivity("info", "settings", "页面偏好设置已更新。");
    scheduleRefresh();
    render();
  } catch (error) {
    notify(error?.safeMessage ?? "设置保存失败。");
  }
}

function requestRefresh(manual = false) {
  if (!bridge || refreshInFlight || disposed) return;
  refreshInFlight = true;
  clearTimeout(refreshTimer);
  if (manual) {
    bridge.logActivity("info", "operation", "手动刷新只读快照。");
    notify("正在刷新 Magpie 只读快照…");
  }
  Promise.resolve(bridge.refresh())
    .catch((error) => {
      state.error = error?.safeMessage ?? error?.message ?? "刷新失败。";
    })
    .finally(() => {
      refreshInFlight = false;
      if (state.status === "ready") scheduleRefresh();
      else if (state.status === "stale" || state.status === "unavailable") scheduleRefresh(true);
      render();
    });
}

function handleControllerState(next) {
  state.status = next.status;
  state.snapshot = next.snapshot ?? state.snapshot;
  state.error = next.error ?? null;
  state.lastSuccessAt = next.lastSuccessAt ?? null;
  if (next.status === "ready" || next.status === "stale" || next.status === "unavailable") {
    refreshInFlight = false;
    scheduleRefresh(next.status !== "ready");
  }
  render();
}

function setView(view) {
  if (!VIEWS[view]) return;
  if (state.view === "chat" && view !== "chat") cancelChatRender();
  state.view = view;
  state.focusId = null;
  closeModal();
  render();
  window.scrollTo(0, 0);
}

function bindEvents() {
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const viewTarget = target.closest("[data-view]");
    if (viewTarget && VIEWS[viewTarget.dataset.view]) {
      setView(viewTarget.dataset.view);
      return;
    }
    const goTarget = target.closest("[data-go]");
    if (goTarget && VIEWS[goTarget.dataset.go]) setView(goTarget.dataset.go);
  });
  refreshButton.addEventListener("click", () => requestRefresh(true));
  modalClose.addEventListener("click", closeModal);
  providerModal.addEventListener("click", (event) => {
    if (event.target === providerModal) closeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeModal();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(refreshTimer);
    else if (bridge) scheduleRefresh();
  });
  window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
    if (state.prefs.theme === "system") applyDisplayPreferences();
  });
  window.addEventListener("pagehide", () => {
    disposed = true;
    cancelChatRender();
    clearTimeout(refreshTimer);
    clearTimeout(toastTimer);
    bridge?.dispose();
  });
}

function init() {
  applyDisplayPreferences();
  bindEvents();
  try {
    bridge = createNestBridge({ transport: createPageTransport(), storage: getStorage() });
  } catch (error) {
    transportError = error?.safeMessage ?? error?.message ?? "页面传输不可用。";
  }
  if (bridge) {
    state.prefs = bridge.getPreferences();
    applyDisplayPreferences();
    bridge.subscribe(handleControllerState);
    bridge.on("diagnostic", () => render());
    bridge.initialize().catch((error) => {
      state.error = error?.safeMessage ?? error?.message ?? "初始化失败。";
      render();
    });
    bridge.startEvents();
  }
  render();
}

init();
