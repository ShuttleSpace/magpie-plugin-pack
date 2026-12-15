// 各 provider 的额度：读 magpie 自己收集的 ~/.config/magpie/quotas.json。
//
// 为什么用它而不是 spawn 各家的 CLI：magpie 已经在后台把**所有 provider**
// 的额度读好并落了盘（本机实测 15 个 provider / 21 个账号），窗口对象带
// {name, used, amount, limit, unit, balance, display, resetsAt, runsOut,
// runsOutAt}。插件自己去 spawn claude/codex 只能覆盖两家，而且要求那两个
// CLI 装在 PATH 里（本机就没有）。用 magpie 的账，广度与准确度都更好。
//
// 归一化后的窗口：
//   percent    amount/limit 的百分比（两者都在才算，否则 null——不猜）
//   left       balance 形式的剩余量
//   display    厂商/ magpie 给的现成文案
//   runsOut / runsOutAt  magpie 已算好的耗尽时间，直接透传
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

const CACHE_MS = 30_000;
const EXTRAS_CACHE_MS = 15_000;
const FRESH_MS = 10 * 60_000;
const STALE_MS = 30 * 60_000;
let cache = null; // {at, key, value}
let extrasCache = null; // {at, key, value}

export function quotaFreshness(readAtMs, now = Date.now()) {
  if (!Number.isFinite(readAtMs) || readAtMs <= 0) {
    return { ageMs: null, freshness: "unknown", stale: false };
  }
  const ageMs = Math.max(0, now - readAtMs);
  if (ageMs <= FRESH_MS) return { ageMs, freshness: "fresh", stale: false };
  if (ageMs <= STALE_MS) return { ageMs, freshness: "aging", stale: false };
  return { ageMs, freshness: "stale", stale: true };
}

function homeDir() {
  return process.env.MAGPIE_AGENTS_HOME || homedir();
}

function configDirs() {
  const home = homeDir();
  if (process.env.MAGPIE_AGENTS_HOME) return [join(home, ".config", "magpie")];
  const out = [];
  if (process.env.XDG_CONFIG_HOME) out.push(join(process.env.XDG_CONFIG_HOME, "magpie"));
  out.push(join(home, ".config", "magpie"));
  if (process.env.APPDATA) out.push(join(process.env.APPDATA, "magpie"));
  return out;
}

function readJsonSafe(file) {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function magpieConfigRoot(qPath) {
  if (qPath) return dirname(qPath);
  for (const d of configDirs()) {
    if (existsSync(d)) return d;
  }
  return configDirs()[0];
}

export function readMagpieExtras(qPath = quotasPath()) {
  const root = magpieConfigRoot(qPath);
  const fNotices = join(root, "limit-notices.json");
  const fCredits = join(root, "credits-daily.json");
  const fBalance = join(root, "balance-history.json");
  const sig = [fNotices, fCredits, fBalance].map((f) => {
    try { const st = statSync(f); return `${st.size}:${Math.round(st.mtimeMs)}`; } catch { return "-"; }
  }).join("|");
  if (extrasCache && extrasCache.key === root + ":" + sig && Date.now() - extrasCache.at < EXTRAS_CACHE_MS) {
    return extrasCache.value;
  }

  const now = Date.now();
  const rawNotices = readJsonSafe(fNotices);
  const limitNotices = [];
  if (rawNotices && typeof rawNotices === "object" && !Array.isArray(rawNotices)) {
    for (const [key, entry] of Object.entries(rawNotices)) {
      if (!entry || typeof entry !== "object") continue;
      const at = typeof entry.at === "string" ? entry.at : null;
      const ts = at ? Date.parse(at) : NaN;
      const [provRaw, accRaw] = String(entry.key || key).split("@");
      limitNotices.push({
        key: String(entry.key || key),
        provider: (provRaw || "").toLowerCase(),
        account: accRaw || null,
        why: typeof entry.why === "string" ? entry.why : "limit",
        status: typeof entry.status === "number" ? entry.status : null,
        error: typeof entry.error === "string" ? entry.error : "",
        at,
        ageMs: Number.isFinite(ts) ? Math.max(0, now - ts) : null,
      });
    }
    limitNotices.sort((a, b) => (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0));
  }

  const rawCredits = readJsonSafe(fCredits);
  const creditsDaily = {};
  if (rawCredits && typeof rawCredits === "object" && !Array.isArray(rawCredits)) {
    for (const [k, v] of Object.entries(rawCredits)) {
      if (!v || typeof v !== "object") continue;
      creditsDaily[k] = {
        since: typeof v.since === "string" ? v.since : null,
        last: v.last && typeof v.last === "object"
          ? {
              used: typeof v.last.used === "number" ? v.last.used : null,
              total: typeof v.last.total === "number" ? v.last.total : null,
              at: typeof v.last.at === "string" ? v.last.at : null,
            }
          : null,
        days: Array.isArray(v.days) ? v.days.slice(-14) : undefined,
      };
    }
  }

  const rawBalance = readJsonSafe(fBalance);
  const balanceHistory = rawBalance && typeof rawBalance === "object" ? rawBalance : null;

  const value = { limitNotices, creditsDaily, balanceHistory };
  extrasCache = { at: now, key: root + ":" + sig, value };
  return value;
}

export function quotasPath() {
  if (process.env.MAGPIE_QUOTAS_JSON) return process.env.MAGPIE_QUOTAS_JSON;
  for (const d of configDirs()) {
    const p = join(d, "quotas.json");
    if (existsSync(p)) return p;
  }
  return null;
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function formatRunsOut(v, runsOutAt) {
  if (typeof v === "string" && v.trim()) return v;
  // Magpie quotas.json 中数值型 runsOut（如 100 / 292 / 300）是耗尽进度指标而非小时数，
  // 切勿误格式化成「几天后耗尽」；仅在 runsOutAt 位于未来时给出可读倒计时。
  if (typeof runsOutAt === "string" && runsOutAt) {
    const ts = Date.parse(runsOutAt);
    if (Number.isFinite(ts) && ts > Date.now()) {
      const hrs = (ts - Date.now()) / 3_600_000;
      if (hrs < 48) return `预计 ${hrs < 10 ? hrs.toFixed(1) : Math.round(hrs)}h 耗尽`;
      return `预计 ${Math.round(hrs / 24)} 天耗尽`;
    }
  }
  return null;
}

function normalizeWindow(w) {
  const amount = num(w?.amount);
  const limit = num(w?.limit);
  const balance = num(w?.balance);
  const usedNum = num(w?.used);
  let percent = null;
  if (amount != null && limit != null && limit > 0) {
    percent = Math.max(0, Math.min(100, (amount / limit) * 100));
  } else if (usedNum != null && usedNum >= 0 && usedNum <= 100) {
    // 仅有 balance 无 limit 且 used=0（纯余额钱包，如 qwenwork 1975 credits / 积分 600）不算百分比；
    // 其余（含 today 的 0%/22%、kiro 0/50、aws-quick 0/100、marvis 0/10M、codex 100%）直接采用 used 百分比。
    const isBalanceOnly = balance != null && limit == null && usedNum === 0;
    if (!isBalanceOnly) percent = usedNum;
  }
  return {
    name: typeof w?.name === "string" ? w.name : "额度",
    percent,
    amount,
    limit,
    left: balance,
    unit: typeof w?.unit === "string" ? w.unit : null,
    display: typeof w?.display === "string" ? w.display : typeof w?.text === "string" ? w.text : null,
    aside: w?.aside === true,
    resetsAt: typeof w?.resetsAt === "string" ? w.resetsAt : null,
    runsOut: formatRunsOut(w?.runsOut, w?.runsOutAt),
    runsOutAt: typeof w?.runsOutAt === "string" ? w.runsOutAt : null,
  };
}

/**
 * 全部 provider 的额度快照。
 * @returns {{providers: Array, totals: object, path: string|null, at: number|null}}
 */
export function providerQuotas() {
  const path = quotasPath();
  const extras = readMagpieExtras(path);
  if (!path) {
    return {
      providers: [],
      totals: { providers: 0, accounts: 0, windows: 0 },
      path: null,
      at: null,
      limitNotices: extras.limitNotices,
      creditsDaily: extras.creditsDaily,
      balanceHistory: extras.balanceHistory,
    };
  }
  let st;
  try { st = statSync(path); } catch {
    return {
      providers: [],
      totals: { providers: 0, accounts: 0, windows: 0 },
      path,
      at: null,
      limitNotices: extras.limitNotices,
      creditsDaily: extras.creditsDaily,
      balanceHistory: extras.balanceHistory,
    };
  }
  const key = path + ":" + st.size + ":" + Math.round(st.mtimeMs) + ":" + (extras.limitNotices[0]?.at ?? "");
  if (cache && cache.key === key && Date.now() - cache.at < CACHE_MS) return cache.value;

  const recentNoticeByProv = new Map();
  for (const n of extras.limitNotices) {
    if (n.provider && (n.ageMs == null || n.ageMs < 86_400_000) && !recentNoticeByProv.has(n.provider)) {
      recentNoticeByProv.set(n.provider, n);
    }
  }

  let raw;
  try { raw = JSON.parse(readFileSync(path, "utf8")); } catch { raw = {}; }

  const providers = [];
  let accounts = 0;
  let windows = 0;
  let at = 0;
  let staleCount = 0;
  const nowMs = Date.now();
  for (const [id, entry] of Object.entries(raw)) {
    const q = entry?.quota;
    if (!q) continue;
    accounts++;
    const readAt = typeof q.readAt === "string" ? q.readAt : typeof entry?.at === "string" ? entry.at : null;
    const ts = readAt ? Date.parse(readAt) : NaN;
    const readAtMs = Number.isFinite(ts) ? ts : null;
    if (readAtMs && readAtMs > at) at = readAtMs;
    const fInfo = quotaFreshness(readAtMs, nowMs);
    if (fInfo.stale) staleCount++;
    // 结构不符（windows 不是数组）不能安静地变成「没有额度」：记进 drift，
    // 让仲裁层与面板能说「这个源读不出来」，而不是「你没有额度」（v7 §4.2 规则 4）。
    const drift = q.windows != null && !Array.isArray(q.windows) ? "windows-not-array" : null;
    const rawWs = Array.isArray(q.windows) ? q.windows : [];
    // 只有 text:true 才是纯说明信息行（如 ai-studio 代理出口/管理页）；
    // aside:true（如 WorkBuddy 的 Credits / Extra credits）是真实配额子窗口，必须保留！
    const info = rawWs
      .filter((w) => w && w.text === true)
      .map((w) => ({ name: typeof w.name === "string" ? w.name : "", display: typeof w.display === "string" ? w.display : "" }));
    const ws = rawWs
      .filter((w) => w && w.text !== true)
      .map(normalizeWindow);
    windows += ws.length;
    const provId = q.provider ?? id.split("/")[0];
    providers.push({
      id,
      provider: provId,
      name: q.name ?? q.provider ?? id,
      plan: q.plan ?? null,
      user: q.user ?? null,
      readAt,
      readAtMs,
      ageMs: fInfo.ageMs,
      freshness: fInfo.freshness,
      stale: fInfo.stale,
      dataSource: "magpie-quotas",
      drift,
      windows: ws,
      info,
      limitNotice: recentNoticeByProv.get(String(provId).toLowerCase()) ?? null,
    });
  }
  // 同 provider 多账号排在一起，缺数据的排后
  providers.sort((a, b) => (a.provider === b.provider ? String(a.user).localeCompare(String(b.user)) : a.provider.localeCompare(b.provider)));

  const overallFresh = quotaFreshness(at || null, nowMs);
  const value = {
    providers,
    totals: { providers: new Set(providers.map((p) => p.provider)).size, accounts, windows, stale: staleCount },
    path,
    at: at || null,
    syncedAt: nowMs,
    freshness: overallFresh.freshness,
    staleCount,
    limitNotices: extras.limitNotices,
    creditsDaily: extras.creditsDaily,
    balanceHistory: extras.balanceHistory,
  };
  cache = { at: Date.now(), key, value };
  return value;
}

export function resetProviderQuotaCache() {
  cache = null;
  extrasCache = null;
}
