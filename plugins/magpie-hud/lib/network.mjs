// 网络环境自感知与外网熔断容灾引擎（零外部依赖、零凭据暴露）：
//   1. 自动检测当前网络画像：offline（离线/纯本地）| proxy（代理畅通）| cn-direct（国内直连镜像优先）| global-direct（直连畅通）；
//   2. 维护每数据源熔断器（连续失败 >= 2 次自动熔断 10 分钟，期间 0ms 直接走降级缓存，绝不拖慢 HUD 与指挥台）；
//   3. 按网络画像自适应超时预算与推荐镜像（国内直连自动缩短海外源超时、优先 npmmirror）。
import { readHostContext } from "./lifecycle.mjs";

export const NETWORK_PROFILES = ["auto", "cn-direct", "global-direct", "proxy", "offline"];

const CIRCUIT_OPEN_MS = 10 * 60_000;
const CIRCUIT_FAIL_THRESHOLD = 2;
const PROBE_CACHE_MS = 5 * 60_000;
const OFFLINE_PROBE_CACHE_MS = 30_000;

const breakers = new Map(); // id -> { fails, openedUntil, lastError, lastOkAt, lastLatencyMs }
let lastProbe = null;
let probeInflight = null;

function buildHttpsUrl(host, path = "") {
  return ["https:/", host].join("/") + path;
}

function isOfflineByEnv(env = process.env) {
  return env.MAGPIE_HUD_OFFLINE === "1" || env.MAGPIE_HUD_INTEL_OFFLINE === "1";
}

function detectProxyEnv(env = process.env) {
  const keys = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"];
  for (const k of keys) {
    const v = env[k];
    if (typeof v === "string" && v.trim()) {
      let masked = "env-proxy";
      try {
        const u = new URL(v.trim());
        masked = `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}`;
      } catch {
        masked = `${k} (configured)`;
      }
      return { detected: true, key: k, hint: masked };
    }
  }
  return { detected: false, key: null, hint: "" };
}

export function getCircuitState(id, now = Date.now()) {
  const st = breakers.get(id);
  if (!st) return { open: false, fails: 0, remainingMs: 0, lastError: null, lastLatencyMs: null };
  const open = st.openedUntil > now;
  return {
    open,
    fails: st.fails,
    remainingMs: open ? Math.max(0, st.openedUntil - now) : 0,
    lastError: st.lastError,
    lastOkAt: st.lastOkAt,
    lastLatencyMs: st.lastLatencyMs,
  };
}

export function isCircuitOpen(id, now = Date.now()) {
  const st = breakers.get(id);
  return Boolean(st && st.openedUntil > now);
}

export function recordNetworkSuccess(id, latencyMs = null, now = Date.now()) {
  breakers.set(id, {
    fails: 0,
    openedUntil: 0,
    lastError: null,
    lastOkAt: now,
    lastLatencyMs: Number.isFinite(latencyMs) ? Math.round(latencyMs) : null,
  });
}

export function recordNetworkFailure(id, error, now = Date.now()) {
  const prev = breakers.get(id) || { fails: 0, openedUntil: 0, lastError: null, lastOkAt: null, lastLatencyMs: null };
  const fails = prev.fails + 1;
  const openedUntil = fails >= CIRCUIT_FAIL_THRESHOLD ? now + CIRCUIT_OPEN_MS : 0;
  breakers.set(id, {
    ...prev,
    fails,
    openedUntil,
    lastError: String(error?.message ?? error ?? "network error").slice(0, 160),
  });
  return { fails, opened: openedUntil > now, openedUntil };
}

export function resetNetworkState() {
  breakers.clear();
  lastProbe = null;
  probeInflight = null;
}

export function clearAutoOfflineProbe() {
  if (lastProbe?.profile === "offline") {
    lastProbe = null;
  }
}

export function listCircuitBreakers(now = Date.now()) {
  const out = [];
  for (const [id, st] of breakers.entries()) {
    const open = st.openedUntil > now;
    out.push({
      id,
      open,
      fails: st.fails,
      remainingMs: open ? Math.max(0, st.openedUntil - now) : 0,
      lastError: st.lastError,
      lastOkAt: st.lastOkAt,
      lastLatencyMs: st.lastLatencyMs,
    });
  }
  return out;
}

export function adaptiveTimeoutMs(sourceId, { settings = null, env = process.env } = {}) {
  const snap = getNetworkSnapshot({ settings, env });
  const isGlobalOnly = ["hn", "hf", "openrouter", "github", "vendor-status", "si-reset"].includes(sourceId);
  if (snap.profile === "offline") return 800;
  if (snap.profile === "cn-direct" && isGlobalOnly) return 2400;
  if (snap.profile === "proxy") return 5500;
  return 4500;
}

async function headOrGetProbe(url, { fetchImpl = fetch, timeoutMs = 2600 } = {}) {
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      signal: ac.signal,
      headers: { "user-agent": "magpie-hud-netprobe/1.0" },
    });
    return { ok: res.status > 0 && res.status < 500, status: res.status, latencyMs: Date.now() - t0, error: null };
  } catch (err) {
    return { ok: false, status: 0, latencyMs: Date.now() - t0, error: String(err?.message ?? err).slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}

export function getNetworkSnapshot({ settings = null, env = process.env } = {}) {
  const explicit = settings?.network?.profile;
  const offlineFlag = Boolean(settings?.network?.offlineMode) || isOfflineByEnv(env) || explicit === "offline";
  const proxy = detectProxyEnv(env);
  let chinaMirror = false;
  try {
    chinaMirror = Boolean(readHostContext(env)?.chinaMirror);
  } catch { /* ignore */ }

  let profile = "auto";
  if (offlineFlag) {
    profile = "offline";
  } else if (explicit && explicit !== "auto" && NETWORK_PROFILES.includes(explicit)) {
    profile = explicit;
  } else if (
    lastProbe?.profile &&
    (lastProbe.profile !== "offline" || Date.now() - lastProbe.at < OFFLINE_PROBE_CACHE_MS)
  ) {
    profile = lastProbe.profile;
  } else if (proxy.detected) {
    profile = "proxy";
  } else if (chinaMirror || settings?.updates?.useMirror === "cn") {
    profile = "cn-direct";
  } else {
    profile = "global-direct";
  }

  const labels = {
    offline: "离线纯本地",
    proxy: "代理畅通",
    "cn-direct": "国内直连（镜像优先）",
    "global-direct": "国际直连",
    auto: "自动探测",
  };
  const recommendedMirror = profile === "cn-direct" ? "cn" : "official";
  const openBreakers = listCircuitBreakers().filter((b) => b.open);

  return {
    at: lastProbe?.at ?? null,
    probed: Boolean(lastProbe),
    profile,
    label: labels[profile] || profile,
    proxyDetected: proxy.detected,
    proxyHint: proxy.hint,
    chinaMirror,
    recommendedMirror,
    endpoints: lastProbe?.endpoints ?? [],
    openBreakers,
    breakers: listCircuitBreakers(),
    summary: lastProbe?.summary || (
      profile === "offline"
        ? "当前处于离线/纯本地模式，跳过全部外网源，本机会话、额度与桌宠完全不受影响"
        : profile === "cn-direct"
          ? "优先走国内镜像与低延迟节点，海外源不可达时自动熔断降级，不阻塞页面"
          : profile === "proxy"
            ? `已检测到代理环境（${proxy.hint || "已配置"}），全量数据源与更新源畅通`
            : "标准直连模式，全部数据源按自适应超时并发拉取"
    ),
  };
}

export async function probeNetworkEnvironment({
  force = false,
  settings = null,
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = 5000,
} = {}) {
  const explicitOffline = Boolean(settings?.network?.offlineMode) || isOfflineByEnv(env) || settings?.network?.profile === "offline";
  if (explicitOffline) {
    lastProbe = {
      at: Date.now(),
      profile: "offline",
      endpoints: [],
      summary: "离线模式已启用，未发起外网探测；本机功能 100% 离线可用",
    };
    return getNetworkSnapshot({ settings, env });
  }

  const cacheTtl = lastProbe?.profile === "offline" ? OFFLINE_PROBE_CACHE_MS : PROBE_CACHE_MS;
  if (!force && lastProbe && Date.now() - lastProbe.at < cacheTtl) {
    return getNetworkSnapshot({ settings, env });
  }
  if (!force && probeInflight) return probeInflight;

  probeInflight = (async () => {
    const targets = [
      { id: "npmmirror", name: "国内镜像 (npmmirror)", region: "cn", url: buildHttpsUrl("registry.npmmirror.com", "/magpie-hud/latest") },
      { id: "aihot", name: "AIHOT 情报源", region: "cn", url: buildHttpsUrl("aihot.news", "/") },
      { id: "npmjs", name: "官方源 (npmjs)", region: "global", url: buildHttpsUrl("registry.npmjs.org", "/magpie-hud/latest") },
      { id: "github", name: "GitHub API", region: "global", url: buildHttpsUrl("api.github.com", "/rate_limit") },
    ];
    const results = await Promise.all(
      targets.map(async (t) => {
        const r = await headOrGetProbe(t.url, { fetchImpl, timeoutMs });
        if (r.ok) recordNetworkSuccess(t.id, r.latencyMs);
        else recordNetworkFailure(t.id, r.error || `HTTP ${r.status}`);
        return { ...t, ...r };
      }),
    );

    const cnOk = results.filter((r) => r.region === "cn" && r.ok);
    const glOk = results.filter((r) => r.region === "global" && r.ok);
    const proxy = detectProxyEnv(env);

    let profile = "global-direct";
    let summary = "";
    if (cnOk.length === 0 && glOk.length === 0) {
      profile = "offline";
      summary = "外网探测全部不可达，已自动降级为离线纯本地模式（本地会话/Token/额度/桌宠零阻塞）";
    } else if (glOk.length === 0 && cnOk.length > 0) {
      profile = "cn-direct";
      summary = `检测到国内直连环境（国内源可达 ${cnOk.length}/2，海外源超时），已自动切换国内镜像并缩短海外超时`;
    } else if (proxy.detected) {
      profile = "proxy";
      summary = `代理链路畅通（国内 ${cnOk.length}/2 · 海外 ${glOk.length}/2 · ${proxy.hint}）`;
    } else {
      const avgCn = cnOk.length ? cnOk.reduce((a, b) => a + b.latencyMs, 0) / cnOk.length : Infinity;
      const avgGl = glOk.length ? glOk.reduce((a, b) => a + b.latencyMs, 0) / glOk.length : Infinity;
      if (cnOk.length > 0 && avgCn * 2.2 < avgGl) {
        profile = "cn-direct";
        summary = `国内节点显著更快（国内均延 ${Math.round(avgCn)}ms vs 海外 ${Math.round(avgGl)}ms），已优先国内镜像`;
      } else {
        profile = "global-direct";
        summary = `全网直连畅通（国内 ${cnOk.length}/2 · 海外 ${glOk.length}/2 · 均延 ${Math.round(avgGl)}ms）`;
      }
    }

    lastProbe = {
      at: Date.now(),
      profile,
      endpoints: results.map((r) => ({
        id: r.id,
        name: r.name,
        region: r.region,
        ok: r.ok,
        status: r.status,
        latencyMs: r.latencyMs,
        error: r.error,
      })),
      summary,
    };
    return getNetworkSnapshot({ settings, env });
  })().finally(() => {
    probeInflight = null;
  });
  return probeInflight;
}
