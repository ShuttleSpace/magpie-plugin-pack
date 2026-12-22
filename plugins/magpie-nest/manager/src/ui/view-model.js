import { DEFAULT_CONFIG } from "../config/defaults.js";
import { ENGINE_IDS } from "../browser-runtime/contracts/engine-artifact.js";

export const AUTH_UNKNOWN = Object.freeze({
  status: "unknown",
  label: "Unknown",
  tone: "unknown",
  detail: "Magpie's account API exposes no vendor authentication evidence. Unknown is not authenticated and not Ready.",
});

export const ENGINE_NAMES = Object.freeze({
  "playwright-chromium": "Playwright Chromium",
  "chrome-for-testing": "Chrome for Testing",
  "system-chrome": "System Chrome",
  lightpanda: "Lightpanda",
  obscura: "Obscura",
});

export const REFRESH_CHOICES = Object.freeze([15_000, 30_000, 60_000, 300_000]);
export const PREF_STORAGE_KEY = "magpie.controlCenter.preferences.v1";
const DEFAULT_PREFERENCES = Object.freeze({ theme: "system", refreshMs: 60_000, compact: false });
const KNOWN_STATUSES = new Set(["fresh", "stale", "unknown", "unavailable"]);

export function isValidTimestamp(value) {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

/** Deterministic UTC display; invalid or missing timestamps stay Unknown. */
export function formatTimestamp(value) {
  if (!isValidTimestamp(value)) return "Unknown time";
  return `${new Date(Date.parse(value)).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

export function ageText(value, nowMs = Date.now()) {
  if (!isValidTimestamp(value)) return "Unknown freshness";
  const ageMs = Math.max(0, nowMs - Date.parse(value));
  const seconds = Math.floor(ageMs / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function safeText(value, fallback = "Unknown error", max = 240) {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const clean = value.replace(/[\u0000-\u001f]+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export function describeResult(result, nowMs = Date.now()) {
  if (!result || typeof result !== "object" || !KNOWN_STATUSES.has(result.status)) {
    return Object.freeze({
      status: "unknown", label: "Unknown", tone: "unknown",
      detail: "No validated data status is available.", observedAtText: "Unknown time",
      ageText: "Unknown freshness", error: null,
    });
  }
  const base = {
    status: result.status,
    observedAtText: formatTimestamp(result.observedAt),
    ageText: ageText(result.observedAt, nowMs),
    error: result.error ? safeText(result.error) : null,
  };
  switch (result.status) {
    case "fresh":
      return Object.freeze({ ...base, label: "Fresh", tone: "fresh", detail: "Read from Magpie Gateway during this refresh." });
    case "stale":
      return Object.freeze({ ...base, label: "Stale", tone: "stale", detail: "Showing the last successful read because the latest refresh failed." });
    case "unavailable":
      return Object.freeze({ ...base, label: "Unavailable", tone: "unavailable", detail: "No data could be read from Magpie Gateway." });
    default:
      return Object.freeze({ ...base, label: "Unknown", tone: "unknown", detail: "No validated data status is available." });
  }
}

export function describeEnabled(account) {
  const on = account?.on;
  if (on === true) {
    return Object.freeze({
      state: "enabled", label: "Enabled", tone: "enabled",
      detail: "Magpie account `on` is true. Enabled for routing is not vendor-authenticated.",
    });
  }
  if (on === false) {
    return Object.freeze({ state: "disabled", label: "Disabled", tone: "disabled", detail: "Magpie account `on` is false." });
  }
  return Object.freeze({
    state: "unknown", label: "Unknown", tone: "unknown",
    detail: "Magpie account `on` is missing or not boolean; enabled state is unknown.",
  });
}

/** Authentication evidence is absent from the live Magpie account API. */
export function describeAuthentication() {
  return AUTH_UNKNOWN;
}

export function describeModels(modelsInfo) {
  if (!modelsInfo || modelsInfo.models === null || modelsInfo.models === undefined || !Array.isArray(modelsInfo.models)) {
    return Object.freeze({
      state: "unknown", label: "Unknown", tone: "unknown", count: null, ids: Object.freeze([]),
      detail: "Model availability is unknown because the account lists no model field.",
    });
  }
  const ids = [];
  for (const entry of modelsInfo.models) {
    if (entry && typeof entry === "object" && typeof entry.id === "string" && entry.id) ids.push(entry.id);
  }
  if (ids.length === 0) {
    return Object.freeze({
      state: "none", label: "None listed", tone: "muted", count: 0, ids: Object.freeze([]),
      detail: "The account lists no visible models. This does not prove calls would fail or succeed.",
    });
  }
  return Object.freeze({
    state: "listed", label: `${ids.length} listed`, tone: "info", count: ids.length, ids: Object.freeze(ids),
    detail: "Visible models do not prove a successful model call.",
  });
}

function describeQuotaWindow(window) {
  const w = window && typeof window === "object" ? window : {};
  const parts = [];
  if (typeof w.limit === "number" || typeof w.used === "number" || typeof w.remaining === "number") {
    parts.push(`limit ${typeof w.limit === "number" ? w.limit : "Unknown"}`);
    parts.push(`used ${typeof w.used === "number" ? w.used : "Unknown"}`);
    parts.push(`remaining ${typeof w.remaining === "number" ? w.remaining : "Unknown"}`);
  }
  if (isValidTimestamp(w.resetsAt)) parts.push(`resets ${formatTimestamp(w.resetsAt)}`);
  if (w.runsOut === true) parts.push("runs out before reset");
  if (w.runsOut === false) parts.push("does not run out before reset");
  if (w.free === true) parts.push("free window");
  return Object.freeze({
    name: safeText(w.name, "Window", 60),
    unit: typeof w.unit === "string" ? w.unit : null,
    display: typeof w.display === "string" && w.display.trim() ? safeText(w.display, "Unknown", 120) : parts.join(" · ") || "Unknown",
    resetsAtText: isValidTimestamp(w.resetsAt) ? formatTimestamp(w.resetsAt) : null,
  });
}

/**
 * Quota rows are cached snapshots. Every window stays independent and no
 * total across windows is fabricated; lastServedAt never substitutes for readAt.
 */
export function describeQuotaRow(row, nowMs = Date.now()) {
  const raw = row && typeof row === "object" ? row : {};
  const validReadAt = isValidTimestamp(raw.readAt);
  const hasRawReadAt = raw.readAt !== undefined && raw.readAt !== null && raw.readAt !== "";
  const windows = Array.isArray(raw.windows) ? raw.windows.map(describeQuotaWindow) : Object.freeze([]);
  const base = {
    provider: typeof raw.provider === "string" ? raw.provider : null,
    name: safeText(raw.name ?? raw.alias, "Quota record", 100),
    readAtText: validReadAt ? formatTimestamp(raw.readAt) : "Unknown time",
    readAtAge: validReadAt ? ageText(raw.readAt, nowMs) : "Unknown freshness",
    lastServedText: isValidTimestamp(raw.lastServedAt) ? formatTimestamp(raw.lastServedAt) : "Unknown time",
    windows: Object.freeze(windows),
  };
  if (typeof raw.error === "string" && raw.error.trim()) {
    return Object.freeze({
      ...base, status: "error", label: "Snapshot error", tone: "error",
      error: safeText(raw.error), detail: "This quota snapshot reported an error. Any listed windows remain separate values.",
    });
  }
  if (raw.status === "invalid-read-at" || (hasRawReadAt && !validReadAt)) {
    return Object.freeze({
      ...base, status: "invalid-read-at", label: "Invalid read timestamp", tone: "error",
      error: "readAt is not a valid timestamp", detail: "The cached quota timestamp failed validation and is not shown as fresh.",
    });
  }
  if (validReadAt) {
    return Object.freeze({
      ...base, status: "cached-snapshot", label: "Cached snapshot", tone: "snapshot",
      error: null, detail: "Non-real-time cached quota snapshot; readAt is shown as reported by Magpie.",
    });
  }
  return Object.freeze({
    ...base, status: "unknown", label: "Unknown", tone: "unknown",
    error: null, detail: "The quota snapshot has no valid readAt timestamp.",
  });
}

function quotaRowsForProvider(quotasResult, provider, nowMs) {
  const rows = quotasResult?.data?.quotas;
  if (!Array.isArray(rows) || !provider) return Object.freeze([]);
  return Object.freeze(rows.filter((row) => row && row.provider === provider).map((row) => describeQuotaRow(row, nowMs)));
}

/**
 * Build the Providers/Provider Detail view model from Stage 1 DataResults.
 * Quota records are joined by provider only; they are not claimed to be exact
 * per-account matches.
 */
export function buildProvidersView({
  accountsResult,
  modelsResult = null,
  quotasResult = null,
  providerCatalogue = [],
  search = "",
  filter = "all",
  nowMs = Date.now(),
} = {}) {
  const accountsStatus = describeResult(accountsResult, nowMs);
  const quotaStatus = describeResult(quotasResult, nowMs);
  const modelStatus = describeResult(modelsResult, nowMs);
  const data = accountsResult?.data;
  const rawAccounts = accountsStatus.status === "fresh" || accountsStatus.status === "stale"
    ? (Array.isArray(data) ? data : Array.isArray(data?.accounts) ? data.accounts : [])
    : [];
  const needle = typeof search === "string" ? search.trim().toLowerCase() : "";
  const allowedFilter = ["all", "enabled", "disabled", "unknown"].includes(filter) ? filter : "all";
  const groups = new Map();
  const flat = [];
  const catalogueNames = new Map();
  if (Array.isArray(providerCatalogue)) {
    for (const entry of providerCatalogue) {
      if (entry && typeof entry.id === "string" && entry.id && typeof entry.name === "string" && entry.name) {
        catalogueNames.set(entry.id, entry.name);
        groups.set(entry.id, { id: entry.id, name: entry.name, accounts: [] });
      }
    }
  }
  const catalogueOnly = catalogueNames.size > 0;

  for (const account of rawAccounts) {
    if (!account || typeof account !== "object") continue;
    const enabled = describeEnabled(account);
    if (allowedFilter !== "all" && enabled.state !== allowedFilter) continue;
    const models = describeModels(account.models);
    const providerId = typeof account.provider === "string" && account.provider ? account.provider : "unknown-provider";
    if (catalogueOnly && !catalogueNames.has(providerId)) continue;
    const providerName = catalogueNames.get(providerId) ?? (typeof account.providerName === "string" && account.providerName
      ? account.providerName
      : providerId);
    const item = Object.freeze({
      accountRef: typeof account.accountRef === "string" ? account.accountRef : "",
      title: safeText(account.label ?? account.providerName ?? providerId, "Account", 120),
      provider: providerId,
      providerName,
      plan: typeof account.plan === "string" ? account.plan : null,
      user: typeof account.user === "string" ? account.user : null,
      enabled,
      authentication: describeAuthentication(account),
      models,
      quotaRows: quotaRowsForProvider(quotasResult, providerId, nowMs),
      source: accountsStatus,
    });
    const haystack = [item.title, providerId, providerName, item.plan, item.user, ...models.ids].filter(Boolean).join(" ").toLowerCase();
    if (needle && !haystack.includes(needle)) continue;
    flat.push(item);
    if (!groups.has(providerId)) groups.set(providerId, { id: providerId, name: providerName, accounts: [] });
    groups.get(providerId).accounts.push(item);
  }

  const providers = [...groups.values()]
    .filter((group) => {
      if (!catalogueOnly) return true;
      if (group.accounts.length > 0) return true;
      if (allowedFilter !== "all") return false;
      if (!needle) return true;
      return `${group.id} ${group.name}`.toLowerCase().includes(needle);
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((group) => Object.freeze({ ...group, accounts: Object.freeze(group.accounts) }));
  const availableModels = modelStatus.status === "fresh" || modelStatus.status === "stale"
    ? (modelsResult?.data?.models ?? []).map((model) => ({ id: model.id, displayName: model.displayName ?? null }))
    : [];
  const errors = [accountsStatus, quotaStatus, modelStatus]
    .filter((entry) => entry.error)
    .map((entry) => entry.error);

  return Object.freeze({
    accountsStatus,
    quotaStatus,
    modelStatus,
    filter: allowedFilter,
    search: typeof search === "string" ? search : "",
    providers: Object.freeze(providers),
    accounts: Object.freeze(flat),
    totalAccounts: rawAccounts.length,
    shownAccounts: flat.length,
    availableModels: Object.freeze(availableModels),
    errors: Object.freeze(errors),
  });
}

export function buildOverview(snapshot, nowMs = Date.now()) {
  const sources = snapshot?.sources ?? {};
  const hello = describeResult(sources.hello, nowMs);
  const models = describeResult(sources.models, nowMs);
  const accounts = describeResult(sources.accounts, nowMs);
  const quotas = describeResult(sources.quotas, nowMs);
  const nestCatalog = Array.isArray(snapshot?.nestProviders) && snapshot.nestProviders.length > 0
    ? snapshot.nestProviders : null;
  const nestIds = nestCatalog ? new Set(nestCatalog.map((entry) => entry.id)) : null;
  const accountRows = (accounts.status === "fresh" || accounts.status === "stale") && Array.isArray(sources.accounts?.data?.accounts)
    ? sources.accounts.data.accounts.filter((account) => !nestIds || nestIds.has(account.provider)) : [];
  const modelRows = (models.status === "fresh" || models.status === "stale") && Array.isArray(sources.models?.data?.models)
    ? sources.models.data.models : [];
  const quotaRows = (quotas.status === "fresh" || quotas.status === "stale") && Array.isArray(sources.quotas?.data?.quotas)
    ? sources.quotas.data.quotas : [];
  const providerIds = new Set(accountRows.map((a) => a.provider).filter((p) => typeof p === "string" && p));
  let enabledCount = 0;
  let disabledCount = 0;
  let unknownCount = 0;
  for (const account of accountRows) {
    const state = describeEnabled(account).state;
    if (state === "enabled") enabledCount += 1;
    else if (state === "disabled") disabledCount += 1;
    else unknownCount += 1;
  }
  const reachability = hello.status === "fresh"
    ? { label: "Reachable", tone: "info", detail: "Magpie /api/hello succeeded. API reachability does not mean vendor accounts are authenticated." }
    : hello.status === "stale"
      ? { label: "Stale — last known reachable", tone: "stale", detail: "The latest Magpie API read failed; showing the previous public data." }
      : { label: "Unavailable", tone: "unavailable", detail: "Magpie /api/hello could not be read." };
  const errors = [];
  for (const [name, status] of [["hello", hello], ["models", models], ["accounts", accounts], ["quotas", quotas]]) {
    if (status.error) errors.push(`${name}: ${status.error}`);
  }
  for (const row of quotaRows) {
    if (typeof row?.error === "string" && row.error.trim()) {
      errors.push(`quota ${safeText(row.name ?? row.alias ?? "record", "record", 60)}: ${safeText(row.error)}`);
    }
  }
  const generatedAt = isValidTimestamp(snapshot?.generatedAt) ? snapshot.generatedAt : null;
  return Object.freeze({
    generatedAtText: formatTimestamp(generatedAt),
    reachability: Object.freeze(reachability),
    sources: Object.freeze({
      hello, models, accounts, quotas,
      providerCount: nestCatalog ? nestCatalog.length : providerIds.size,
      accountsCount: accountRows.length,
      enabledCount,
      disabledCount,
      unknownCount,
      modelsCount: modelRows.length,
      quotaRowsCount: quotaRows.length,
    }),
    errors: Object.freeze(errors),
  });
}

/** Read-only Browser Runtime page: Stage 2 never probes, downloads or launches. */
export function buildRuntimeView(config = DEFAULT_CONFIG) {
  const runtime = config?.browserRuntime ?? DEFAULT_CONFIG.browserRuntime;
  const engines = ENGINE_IDS.map((id) => Object.freeze({
    id,
    name: ENGINE_NAMES[id] ?? id,
    configured: runtime.engines?.[id]?.enabled === true ? "Enabled in configuration" : "Disabled in configuration",
    installation: "Unknown",
    verification: "Unverified",
    detail: "Stage 2 is read-only: installation state was not probed and no engine action is available.",
  }));
  return Object.freeze({
    engines: Object.freeze(engines),
    runtimeConfigured: runtime.enabled === true,
    note: "Download, install, launch and removal are not available in Stage 2.",
  });
}

/**
 * Stage 5.6 — Browser Runtime page view model built from the live status DTO.
 * `buildRuntimeView` stays the frozen Stage 2 baseline; this adds honest live
 * engine/health information when the runtime status is available.
 */
export function describeBrowserRuntime(browserStatus = null, config = DEFAULT_CONFIG) {
  const runtime = buildRuntimeView(config);
  const available = browserStatus?.available === true;
  const liveEngines = new Map(
    (available && Array.isArray(browserStatus.engines) ? browserStatus.engines : []).map((engine) => [engine.id, engine]),
  );
  const engines = runtime.engines.map((engine) => {
    const live = liveEngines.get(engine.id);
    if (!available || !live) return engine;
    const statusLabel = { installed: "已安装", detected: "已检测到", missing: "未安装", failed: "状态读取失败" }[live.status] ?? "状态未知";
    return Object.freeze({
      ...engine,
      installation: live.version ? `${statusLabel} · ${live.version}` : statusLabel,
      verification: "未做运行时探测",
      detail: typeof live.reason === "string" && live.reason ? live.reason : engine.detail,
    });
  });
  const health = available && browserStatus.health && typeof browserStatus.health === "object" ? browserStatus.health : null;
  const rawCounts = health?.counts && typeof health.counts === "object" ? health.counts : null;
  const counts = rawCounts
    ? Object.freeze({
      healthy: Number.isInteger(rawCounts.healthy) ? rawCounts.healthy : 0,
      degraded: Number.isInteger(rawCounts.degraded) ? rawCounts.degraded : 0,
      unhealthy: Number.isInteger(rawCounts.unhealthy) ? rawCounts.unhealthy : 0,
      unknown: Number.isInteger(rawCounts.unknown) ? rawCounts.unknown : 0,
    })
    : null;
  const preferred = available
    && browserStatus.preferredEngine
    && typeof browserStatus.preferredEngine === "object"
    && typeof browserStatus.preferredEngine.engineId === "string"
    && ["system", "installed", "download-required"].includes(browserStatus.preferredEngine.source)
    ? Object.freeze({
      id: browserStatus.preferredEngine.engineId,
      source: browserStatus.preferredEngine.source,
      requiresDownload: browserStatus.preferredEngine.requiresDownload === true,
    })
    : null;
  return Object.freeze({
    available,
    reason: available ? null : (typeof browserStatus?.reason === "string" && browserStatus.reason ? browserStatus.reason : "浏览器运行时尚未接入。"),
    engines: Object.freeze(engines),
    preferredEngine: preferred,
    runtimeConfigured: runtime.runtimeConfigured,
    healthStatus: health && typeof health.status === "string" ? health.status : "unknown",
    counts,
    processCount: available && Array.isArray(browserStatus.processes) ? browserStatus.processes.length : 0,
    connectionCount: available && Array.isArray(browserStatus.cdpConnections) ? browserStatus.cdpConnections.length : 0,
    sessionCount: available && Array.isArray(browserStatus.sessions) ? browserStatus.sessions.length : 0,
    at: available && typeof browserStatus.at === "string" ? browserStatus.at : null,
    note: available
      ? "运行时状态来自本地只读快照；安装、启动与停止操作尚未开放。"
      : "运行时尚未接入；页面不会推断引擎已安装或已验证。",
  });
}

/** Stage 6.5 — safe fallback status for the Chat UI. */
export function describeFallbackStatus(fallback = null) {
  if (!fallback || typeof fallback !== "object") {
    return Object.freeze({
      state: "unknown",
      label: "备用引擎：状态未知",
      detail: "尚未获取备用引擎快照。",
      tone: "neutral",
      engines: Object.freeze([]),
    });
  }
  const engines = Object.freeze((Array.isArray(fallback.engines) ? fallback.engines : []).slice(0, 8).map((engine) => Object.freeze({
    engineId: typeof engine?.engineId === "string" ? engine.engineId : null,
    configured: engine?.configured === true,
    eligible: engine?.eligible === true,
    reasons: Object.freeze(Array.isArray(engine?.reasons) ? engine.reasons.filter((reason) => typeof reason === "string").slice(0, 8) : []),
    health: typeof engine?.health === "string" ? engine.health : null,
    circuit: typeof engine?.circuit === "string" ? engine.circuit : null,
  })));
  const available = fallback.available === true;
  if (available) {
    const ids = engines.filter((engine) => engine.eligible).map((engine) => engine.engineId).filter(Boolean);
    return Object.freeze({
      state: "available",
      label: "备用引擎：可用",
      detail: ids.length ? `可用引擎：${ids.join("、")}` : "至少一个备用引擎可用。",
      tone: "good",
      engines,
    });
  }
  if (fallback.configured !== true) {
    return Object.freeze({
      state: "unconfigured",
      label: "备用引擎：未配置",
      detail: typeof fallback.reason === "string" && fallback.reason ? fallback.reason : "尚未配置备用引擎适配器。",
      tone: "neutral",
      engines,
    });
  }
  return Object.freeze({
    state: "unavailable",
    label: "备用引擎：不可用",
    detail: typeof fallback.reason === "string" && fallback.reason ? fallback.reason : "当前没有健康的可用备用引擎。",
    tone: "warn",
    engines,
  });
}

/** Map a message provider or stream state to an honest execution path label. */
export function describeExecutionPath(provider = null) {
  const value = typeof provider === "string" ? provider.trim() : "";
  if (!value) {
    return Object.freeze({ id: "unknown", label: "执行路径未确认", detail: null, tone: "neutral" });
  }
  if (value.startsWith("fallback:")) {
    const engineId = value.slice("fallback:".length);
    return Object.freeze({ id: "fallback", label: "备用引擎", detail: engineId || null, tone: "warn" });
  }
  return Object.freeze({ id: "primary", label: "主通道", detail: value, tone: "info" });
}

/** Remove credential-shaped text before an activity entry is shown or kept. */
export function sanitizeActivityMessage(message) {
  let text = typeof message === "string" ? message : "Operation failed";
  text = text.replace(/[\u0000-\u001f]+/g, " ").trim() || "Operation failed";
  text = text.replace(/[0-9a-f]{32,}/gi, "[redacted]");
  text = text.replace(/\b(authorization|proxy-authorization)\b\s*[:=]\s*(?:(?:bearer|basic|token)\s+)?\S+/gi, "$1=[redacted]");
  text = text.replace(/\b(cookie|set-cookie)\b\s*[:=]\s*[^\n]+/gi, "$1=[redacted]");
  text = text.replace(/\b(token|pin|password|secret|api[-_]?key|access[-_]?token|refresh[-_]?token|session(?:id)?)\b\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]");
  text = text.replace(/\bBearer\s+\S+/gi, "Bearer [redacted]");
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

export function appendActivity(list, entry, maxEntries = 100) {
  const items = Array.isArray(list) ? list : [];
  if (!entry || typeof entry !== "object") return Object.freeze(items.slice(-maxEntries));
  const safeEntry = Object.freeze({
    at: isValidTimestamp(entry.at) ? entry.at : new Date(0).toISOString(),
    level: ["info", "warning", "error"].includes(entry.level) ? entry.level : "info",
    kind: safeText(entry.kind, "activity", 40),
    message: sanitizeActivityMessage(entry.message),
  });
  return Object.freeze([...items, safeEntry].slice(-maxEntries));
}

export function sanitizePreferences(input) {
  const raw = input && typeof input === "object" ? input : {};
  const theme = ["system", "light", "dark"].includes(raw.theme) ? raw.theme : DEFAULT_PREFERENCES.theme;
  const refreshMs = REFRESH_CHOICES.includes(raw.refreshMs) ? raw.refreshMs : DEFAULT_PREFERENCES.refreshMs;
  const compact = typeof raw.compact === "boolean" ? raw.compact : DEFAULT_PREFERENCES.compact;
  return Object.freeze({ theme, refreshMs, compact });
}

const MAX_BOOT_HASH_LENGTH = 64 * 1024;

function decodeBase64Url(token) {
  const padded = token.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(token.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Parse the public boot context handed over by the page entry hash. */
export function parseBootContext(hash) {
  const empty = Object.freeze({ theme: null, providers: Object.freeze([]) });
  if (typeof hash !== "string" || !hash.trim()) return empty;
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (raw.length > MAX_BOOT_HASH_LENGTH) return empty;
  const token = raw.split("&").map((part) => part.split("=")).find(([k]) => k === "boot")?.[1];
  if (!token || token.length > MAX_BOOT_HASH_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) return empty;
  let parsed;
  try { parsed = JSON.parse(decodeBase64Url(token)); } catch { return empty; }
  if (!parsed || typeof parsed !== "object") return empty;
  const theme = parsed.theme === "dark" || parsed.theme === "light" ? parsed.theme : null;
  const providers = [];
  if (Array.isArray(parsed.providers)) {
    const seen = new Set();
    for (const item of parsed.providers) {
      if (providers.length >= 200) break;
      if (!item || typeof item !== "object") continue;
      const id = typeof item.id === "string" ? item.id.trim().slice(0, 120) : "";
      const name = typeof item.name === "string" ? item.name.trim().slice(0, 160) : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      providers.push(Object.freeze({ id, name: name || id }));
    }
  }
  return Object.freeze({ theme, providers: Object.freeze(providers) });
}

export function loadPreferences(storage, key = PREF_STORAGE_KEY) {
  try {
    const parsed = JSON.parse(storage?.getItem(key) ?? "null");
    return sanitizePreferences(parsed);
  } catch {
    return sanitizePreferences(null);
  }
}

export function savePreferences(storage, preferences, key = PREF_STORAGE_KEY) {
  const safe = sanitizePreferences(preferences);
  try { storage?.setItem(key, JSON.stringify(safe)); } catch { /* storage unavailable */ }
  return safe;
}
