// 多源情报引擎总调度：分级缓存 + 网络画像自适应 + 熔断容灾 + 健康度遥测 + 非阻塞 HUD 快照供给。
import { readSettings } from "../settings.mjs";
import {
  adaptiveTimeoutMs,
  clearAutoOfflineProbe,
  getCircuitState,
  getNetworkSnapshot,
  isCircuitOpen,
  probeNetworkEnvironment,
  recordNetworkFailure,
  recordNetworkSuccess,
} from "../network.mjs";
import { providerQuotas } from "../usage/provider-quotas.mjs";
import {
  fetchAihotBriefing,
  fetchAihotDeals,
  fetchAihotResets,
  fetchAihotStory,
} from "./providers/aihot.mjs";
import { fetchSiResets } from "./providers/si-reset.mjs";
import { fetchVendorStatus } from "./providers/vendor-status.mjs";
import { fetchOpenRouterDeals } from "./providers/openrouter.mjs";
import { fetchHfPapers, fetchHnAi } from "./providers/community-feeds.mjs";
import { fuseBriefing, fuseDeals, fuseResets } from "./fusion.mjs";
import { budgetGovernor } from "../budget-governor.mjs";

export const INTEL_PROVIDERS = [
  { id: "aihot", name: "AIHOT 情报与重置", role: "主数据源（重置预告 / 热点榜 / AI 日报 / 羊毛搜索）", ttlMs: 10 * 60_000, url: "https://aihot.news" },
  { id: "si-reset", name: "Si Reset 重置日历", role: "备用重置源 & 多源交叉核验（AGY / Codex / Claude）", ttlMs: 10 * 60_000, url: "https://si-reset.com" },
  { id: "vendor-status", name: "官方服务状态 (5家)", role: "OpenAI / Anthropic / Kimi / GitHub Copilot / Cursor Statuspage 健康监控", ttlMs: 10 * 60_000, url: "https://status.openai.com" },
  { id: "openrouter", name: "OpenRouter 免费模型", role: "实时扫描 :free 零元大模型与上下文窗口", ttlMs: 30 * 60_000, url: "https://openrouter.ai/models?q=free" },
  { id: "hn", name: "Hacker News AI 热帖", role: "国际开发者 AI 讨论热点（兼任热点兜底源）", ttlMs: 30 * 60_000, url: "https://news.ycombinator.com" },
  { id: "hf", name: "Hugging Face 每日论文", role: "arXiv / HF 今日高赞 AI 论文（兼任日报兜底源）", ttlMs: 30 * 60_000, url: "https://huggingface.co/papers" },
];

const RESETS_TTL_MS = 10 * 60_000;
const BRIEFING_TTL_MS = 30 * 60_000;
const DEALS_TTL_MS = 30 * 60_000;

let sectionCache = {
  resets: null,   // { at, value }
  briefing: null, // { at, value }
  deals: null,    // { at, value }
};
let inflightSections = {
  resets: null,
  briefing: null,
  deals: null,
};
let providerHealth = new Map();

export function resetIntelCache() {
  sectionCache = { resets: null, briefing: null, deals: null };
  inflightSections = { resets: null, briefing: null, deals: null };
  providerHealth = new Map();
}

function isExplicitOffline(settings = null) {
  if (process.env.MAGPIE_HUD_INTEL_OFFLINE === "1" || process.env.MAGPIE_HUD_OFFLINE === "1") return true;
  if (settings?.network?.offlineMode || settings?.network?.profile === "offline") return true;
  return false;
}

function isOfflineEnv(settings = null) {
  if (isExplicitOffline(settings)) return true;
  return getNetworkSnapshot({ settings }).profile === "offline";
}

function isIntelEnabled(settings) {
  return settings?.intel?.enabled !== false;
}

function isProviderEnabled(settings, id) {
  if (!isIntelEnabled(settings)) return false;
  const map = settings?.intel?.providers;
  if (map && typeof map === "object" && typeof map[id] === "boolean") {
    return map[id];
  }
  return true;
}

function setHealth(id, patch) {
  const prev = providerHealth.get(id) || {
    id,
    status: "idle",
    latencyMs: null,
    fetchedAt: null,
    error: null,
    itemCount: 0,
  };
  const next = { ...prev, ...patch };
  providerHealth.set(id, next);
  return next;
}

function getProvidersHealthSnapshot(settings) {
  return INTEL_PROVIDERS.map((meta) => {
    const enabled = isProviderEnabled(settings, meta.id);
    const h = providerHealth.get(meta.id);
    if (!enabled) {
      return {
        ...meta,
        enabled: false,
        status: "disabled",
        latencyMs: null,
        fetchedAt: h?.fetchedAt ?? null,
        error: null,
        itemCount: 0,
      };
    }
    return {
      ...meta,
      enabled: true,
      status: h?.status ?? (isOfflineEnv(settings) ? "offline" : isCircuitOpen(meta.id) ? "circuit-open" : "idle"),
      latencyMs: h?.latencyMs ?? null,
      fetchedAt: h?.fetchedAt ?? null,
      error: h?.error ?? null,
      itemCount: h?.itemCount ?? 0,
      circuit: getCircuitState(meta.id),
    };
  });
}

async function runAdapter(id, settings, fn, countFn = () => 0, { force = false, useCustomFetch = false } = {}) {
  if (!isProviderEnabled(settings, id)) {
    setHealth(id, { status: "disabled", error: null });
    return null;
  }
  if (isOfflineEnv(settings)) {
    setHealth(id, { status: "offline", error: "offline mode" });
    return null;
  }
  if (!force && !useCustomFetch && isCircuitOpen(id)) {
    const cst = getCircuitState(id);
    setHealth(id, {
      status: "circuit-open",
      latencyMs: 0,
      error: `已自动熔断降级（${Math.ceil(cst.remainingMs / 60_000)}m 后重试 · ${cst.lastError || "网络超时"}）`,
    });
    return null;
  }
  const timeoutMs = adaptiveTimeoutMs(id, { settings });
  const t0 = Date.now();
  try {
    const data = await fn(timeoutMs);
    const latencyMs = Date.now() - t0;
    const itemCount = countFn(data);
    if (!useCustomFetch) recordNetworkSuccess(id, latencyMs);
    setHealth(id, {
      status: "online",
      latencyMs,
      fetchedAt: Date.now(),
      error: null,
      itemCount,
    });
    return data;
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const cb = !useCustomFetch ? recordNetworkFailure(id, err) : { opened: false };
    setHealth(id, {
      status: cb.opened ? "circuit-open" : "offline",
      latencyMs,
      fetchedAt: Date.now(),
      error: String(err?.message ?? err),
    });
    return null;
  }
}

function readLocalFreeChannels() {
  try {
    const wide = providerQuotas();
    const rows = [];
    const seen = new Set();
    for (const p of wide?.providers ?? []) {
      if (p?.drift || seen.has(p.provider)) continue;
      const ws = Array.isArray(p.windows) ? p.windows : [];
      const best = ws.find((w) => !w.aside) || ws[0];
      if (!best) continue;
      if (best.percent == null || best.percent < 95 || best.left != null) {
        seen.add(p.provider);
        rows.push({
          provider: p.provider,
          name: p.name || p.provider,
          window: best.name || "额度",
          usedPct: best.percent,
          left: best.left,
          resetsAt: best.resetsAt || null,
          display: best.display || null,
        });
      }
    }
    return rows.slice(0, 12);
  } catch {
    return [];
  }
}

async function loadResets(settings, { force = false, fetchImpl } = {}) {
  if (!isIntelEnabled(settings)) {
    return {
      at: Date.now(),
      enabled: false,
      ...fuseResets({}),
    };
  }
  const fresh = !force && sectionCache.resets && Date.now() - sectionCache.resets.at < RESETS_TTL_MS;
  if (fresh) return sectionCache.resets.value;
  if (!force && inflightSections.resets) return inflightSections.resets;

  inflightSections.resets = (async () => {
    try {
      const useCustomFetch = typeof fetchImpl === "function" && fetchImpl !== fetch;
      const [aihot, siReset, vendorStatus] = await Promise.all([
        runAdapter(
          "aihot",
          settings,
          (timeoutMs) => fetchAihotResets({ fetchImpl, timeoutMs }),
          (d) => Object.keys(d?.byProvider || {}).length,
          { force, useCustomFetch },
        ),
        runAdapter(
          "si-reset",
          settings,
          (timeoutMs) => fetchSiResets({ fetchImpl, timeoutMs }),
          (d) => Object.keys(d?.byProvider || {}).length,
          { force, useCustomFetch },
        ),
        runAdapter(
          "vendor-status",
          settings,
          (timeoutMs) => fetchVendorStatus({ fetchImpl, timeoutMs }),
          (d) => Object.keys(d || {}).length,
          { force, useCustomFetch },
        ),
      ]);
      // 若 AIHOT 部分报错但部分成功，保留在线但可标 degraded
      if (aihot?.errors?.length && aihot.errors.length < 5) {
        setHealth("aihot", { status: "degraded", error: aihot.errors.join("; ") });
      }
      const value = {
        at: Date.now(),
        enabled: true,
        ...fuseResets({ aihot, siReset, vendorStatus }),
      };
      // 仅在非离线且至少一个源返回数据时写入长效缓存，避免冷启动超时或假离线锁死空数据 10 分钟
      if (!isOfflineEnv(settings) && Boolean(aihot || siReset || vendorStatus)) {
        sectionCache.resets = { at: Date.now(), value };
      }
      return value;
    } finally {
      inflightSections.resets = null;
    }
  })();
  return inflightSections.resets;
}

async function loadBriefing(settings, { force = false, fetchImpl } = {}) {
  if (!isIntelEnabled(settings)) {
    return { at: Date.now(), enabled: false, ...fuseBriefing({}) };
  }
  const fresh = !force && sectionCache.briefing && Date.now() - sectionCache.briefing.at < BRIEFING_TTL_MS;
  if (fresh) return sectionCache.briefing.value;
  if (!force && inflightSections.briefing) return inflightSections.briefing;

  inflightSections.briefing = (async () => {
    try {
      const useCustomFetch = typeof fetchImpl === "function" && fetchImpl !== fetch;
      const [aiBrief, hn, hf] = await Promise.all([
        runAdapter(
          "aihot",
          settings,
          (timeoutMs) => fetchAihotBriefing({ fetchImpl, timeoutMs }),
          (d) => (d?.hotTopics?.length || 0) + (d?.daily?.sections?.length || 0),
          { force, useCustomFetch },
        ),
        runAdapter("hn", settings, (timeoutMs) => fetchHnAi({ fetchImpl, timeoutMs }), (d) => d?.length || 0, { force, useCustomFetch }),
        runAdapter("hf", settings, (timeoutMs) => fetchHfPapers({ fetchImpl, timeoutMs }), (d) => d?.length || 0, { force, useCustomFetch }),
      ]);
      const value = {
        at: Date.now(),
        enabled: true,
        ...fuseBriefing({
          aihotHot: aiBrief?.hotTopics ?? [],
          aihotDaily: aiBrief?.daily ?? null,
          hn: hn ?? [],
          hf: hf ?? [],
        }),
      };
      if (!isOfflineEnv(settings) && Boolean(aiBrief || hn || hf)) {
        sectionCache.briefing = { at: Date.now(), value };
      }
      return value;
    } finally {
      inflightSections.briefing = null;
    }
  })();
  return inflightSections.briefing;
}

async function loadDeals(settings, { force = false, fetchImpl } = {}) {
  if (!isIntelEnabled(settings)) {
    return { at: Date.now(), enabled: false, ...fuseDeals({ localChannels: readLocalFreeChannels() }) };
  }
  const fresh = !force && sectionCache.deals && Date.now() - sectionCache.deals.at < DEALS_TTL_MS;
  if (fresh) return sectionCache.deals.value;
  if (!force && inflightSections.deals) return inflightSections.deals;

  inflightSections.deals = (async () => {
    try {
      const useCustomFetch = typeof fetchImpl === "function" && fetchImpl !== fetch;
      const [openrouter, aihotDeals] = await Promise.all([
        runAdapter("openrouter", settings, (timeoutMs) => fetchOpenRouterDeals({ fetchImpl, timeoutMs }), (d) => d?.freeCount || 0, { force, useCustomFetch }),
        runAdapter("aihot", settings, (timeoutMs) => fetchAihotDeals({ fetchImpl, timeoutMs }), (d) => d?.length || 0, { force, useCustomFetch }),
      ]);
      const value = {
        at: Date.now(),
        enabled: true,
        ...fuseDeals({
          openrouter,
          aihotDeals: aihotDeals ?? [],
          localChannels: readLocalFreeChannels(),
        }),
      };
      if (!isOfflineEnv(settings) && Boolean(openrouter || aihotDeals)) {
        sectionCache.deals = { at: Date.now(), value };
      }
      return value;
    } finally {
      inflightSections.deals = null;
    }
  })();
  return inflightSections.deals;
}

/**
 * 拉取多源情报聚合快照（支持分 section 按需抓取与强制巡检）。
 */
export async function getIntelSnapshot({ settings = readSettings(), section = "all", force = false, fetchImpl, governor = budgetGovernor } = {}) {
  const sec = ["all", "resets", "briefing", "deals"].includes(section) ? section : "all";
  if (force && !isExplicitOffline(settings)) {
    clearAutoOfflineProbe();
    if (typeof fetchImpl !== "function") {
      probeNetworkEnvironment({ force: true, settings }).catch(() => {});
    }
  }
  const needResets = sec === "all" || sec === "resets";
  const needBriefing = sec === "all" || sec === "briefing";
  const needDeals = sec === "all" || sec === "deals";

  const nowTs = Date.now();
  const anyStale =
    (needResets && (!sectionCache.resets || nowTs - sectionCache.resets.at >= RESETS_TTL_MS)) ||
    (needBriefing && (!sectionCache.briefing || nowTs - sectionCache.briefing.at >= BRIEFING_TTL_MS)) ||
    (needDeals && (!sectionCache.deals || nowTs - sectionCache.deals.at >= DEALS_TTL_MS));

  let lease = null;
  if (!force && anyStale && isIntelEnabled(settings) && !isOfflineEnv(settings) && governor?.tryAcquire) {
    lease = governor.tryAcquire("intel-refresh");
    if (!lease.allowed) {
      return {
        at: nowTs,
        enabled: true,
        offline: false,
        deferred: true,
        budgetDeferred: {
          deferred: true,
          bucket: lease.bucket,
          reason: lease.reason,
          nextAvailableAt: lease.nextAvailableAt,
        },
        network: getNetworkSnapshot({ settings }),
        resets: sectionCache.resets?.value ?? null,
        briefing: sectionCache.briefing?.value ?? null,
        deals: sectionCache.deals?.value ?? null,
        providersHealth: getProvidersHealthSnapshot(settings),
      };
    }
  }

  try {
    const [resets, briefing, deals] = await Promise.all([
      needResets ? loadResets(settings, { force, fetchImpl }) : Promise.resolve(sectionCache.resets?.value ?? null),
      needBriefing ? loadBriefing(settings, { force, fetchImpl }) : Promise.resolve(sectionCache.briefing?.value ?? null),
      needDeals ? loadDeals(settings, { force, fetchImpl }) : Promise.resolve(sectionCache.deals?.value ?? null),
    ]);

    return {
      at: Date.now(),
      enabled: isIntelEnabled(settings),
      offline: isOfflineEnv(settings),
      network: getNetworkSnapshot({ settings }),
      resets,
      briefing,
      deals,
      providersHealth: getProvidersHealthSnapshot(settings),
    };
  } finally {
    lease?.release?.();
  }
}

/**
 * 供 `/api/hud-snapshot` 使用的零阻塞同步读取：立刻返回内存缓存中的重置公告（<1ms），
 * 若已启用且缓存过期则后台异步续期（受 `intel-refresh` 滑动窗口预算器治理），绝不在 HUD 关键路径上阻塞外网请求。
 */
export function getCachedResetRadar(settings = readSettings(), { fetchImpl, governor = budgetGovernor } = {}) {
  const enabled = isIntelEnabled(settings);
  if (!enabled) {
    return {
      at: Date.now(),
      enabled: false,
      pendingCount: 0,
      agreedCount: 0,
      providers: [],
      providersHealth: getProvidersHealthSnapshot(settings),
    };
  }
  const cached = sectionCache.resets;
  const stale = !cached || Date.now() - cached.at >= RESETS_TTL_MS;
  let budgetDeferred = null;
  if (stale && !isOfflineEnv(settings) && !inflightSections.resets) {
    const lease = governor?.tryAcquire ? governor.tryAcquire("intel-refresh") : { allowed: true, release() {} };
    if (lease.allowed) {
      loadResets(settings, { force: false, fetchImpl })
        .catch(() => {})
        .finally(() => lease.release());
    } else {
      budgetDeferred = {
        deferred: true,
        bucket: lease.bucket,
        reason: lease.reason,
        nextAvailableAt: lease.nextAvailableAt,
      };
    }
  }
  if (cached?.value) {
    return {
      ...cached.value,
      ...(budgetDeferred ? { deferred: true, budgetDeferred } : {}),
      providersHealth: getProvidersHealthSnapshot(settings),
    };
  }
  return {
    at: null,
    enabled: true,
    pendingCount: 0,
    agreedCount: 0,
    providers: [],
    ...(budgetDeferred ? { deferred: true, budgetDeferred } : {}),
    providersHealth: getProvidersHealthSnapshot(settings),
  };
}

export async function getIntelStory(publicId, { settings = readSettings(), fetchImpl } = {}) {
  if (!isProviderEnabled(settings, "aihot") || isOfflineEnv(settings)) {
    return { ok: false, error: "AIHOT 情报源未启用或处于离线模式" };
  }
  if (!publicId || !/^[a-zA-Z0-9-]{4,80}$/.test(String(publicId))) {
    return { ok: false, error: "无效的 story public_id" };
  }
  const story = await fetchAihotStory(String(publicId), { fetchImpl });
  return { ok: true, ...story };
}
