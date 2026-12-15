// 纯函数格式化与额度极性计算：桌面 HUD 与完整指挥台共用，可独立单测。

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function percentOf(w) {
  const v = w?.percent ?? w?.usedPercent;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * 统一额度口径：默认 remaining（剩余），也支持 used（已用）。
 * 彻底解决 128% 挤进圆环与极性混淆的问题。
 * @param {number|null} usedPct 已用百分比（0..100+）
 * @param {"remaining"|"used"} [polarity="remaining"]
 */
export function quotaMetric(usedPct, polarity = "remaining") {
  if (typeof usedPct !== "number" || !Number.isFinite(usedPct)) {
    return { value: null, barPct: 0, display: "—", short: "—", level: "off", isOver: false, label: "" };
  }
  const used = Math.max(0, usedPct);
  const isOver = used > 100;
  const remaining = Math.max(0, 100 - used);
  const level = used >= 90 ? "bad" : used >= 70 ? "warn" : "ok";

  if (polarity === "used") {
    return {
      value: used,
      barPct: clamp(used, 0, 100),
      display: isOver ? `超额 +${Math.round(used - 100)}%` : `已用 ${Math.round(used)}%`,
      short: isOver ? `+${Math.round(used - 100)}%` : `${Math.round(used)}%`,
      level,
      isOver,
      label: "已用",
    };
  }

  return {
    value: remaining,
    barPct: clamp(remaining, 0, 100),
    display: isOver ? `超额 +${Math.round(used - 100)}%` : `剩余 ${Math.round(remaining)}%`,
    short: isOver ? "0%" : `${Math.round(remaining)}%`,
    level,
    isOver,
    label: "剩余",
  };
}

export function shortNum(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n <= 0) return "0";
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 1 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}

export function fmtMoney(usd, settings = {}) {
  if (typeof usd !== "number" || !Number.isFinite(usd)) return "—";
  const cur = settings?.currency === "CNY" ? "CNY" : "USD";
  const rate = Number.isFinite(settings?.cnyRate) ? settings.cnyRate : 7.25;
  const val = cur === "CNY" ? usd * rate : usd;
  const sym = cur === "CNY" ? "¥" : "$";
  if (val >= 1000) return sym + Math.round(val).toLocaleString();
  if (val >= 100) return sym + val.toFixed(1);
  return sym + val.toFixed(2);
}

export function fmtLatency(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "—";
  if (ms >= 1000) return (ms / 1000).toFixed(ms >= 10000 ? 0 : 1) + "s";
  return Math.round(ms) + "ms";
}

export function fmtPct(ratio) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return "—";
  return Math.round(ratio * 1000) / 10 + "%";
}

export function freshnessInfo(freshness, readAtMs, now = Date.now()) {
  let st = freshness;
  let ageMs = Number.isFinite(readAtMs) && readAtMs > 0 ? Math.max(0, now - readAtMs) : null;
  if (!st && ageMs != null) {
    st = ageMs <= 10 * 60_000 ? "fresh" : ageMs <= 30 * 60_000 ? "aging" : "stale";
  }
  if (st === "fresh") return { state: "fresh", label: "实时", cls: "ok", stale: false, ageMs };
  if (st === "aging") return { state: "aging", label: "较旧", cls: "warn", stale: false, ageMs };
  if (st === "stale") return { state: "stale", label: "陈旧", cls: "stale", stale: true, ageMs };
  return { state: "unknown", label: "未知", cls: "", stale: false, ageMs };
}

export function ago(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = Math.max(0, Date.now() - ms);
  if (d < 45_000) return "刚刚";
  if (d < 3_600_000) return Math.round(d / 60_000) + " 分钟前";
  if (d < 86_400_000) return Math.round(d / 3_600_000) + " 小时前";
  return Math.round(d / 86_400_000) + " 天前";
}

export function until(iso) {
  if (!iso) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = t - Date.now();
  if (d <= 0) return "即将重置";
  const h = d / 3_600_000;
  if (h < 1) return Math.max(1, Math.round(d / 60_000)) + " 分钟后重置";
  if (h < 48) return h.toFixed(h < 10 ? 1 : 0) + " 小时后重置";
  return Math.round(h / 24) + " 天后重置";
}

/** 极简重置倒计时（用于收起态药丸/桌宠角标） */
export function shortUntil(iso) {
  if (!iso) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = t - Date.now();
  if (d <= 0) return "即将重置";
  const h = d / 3_600_000;
  if (h < 1) return Math.max(1, Math.round(d / 60_000)) + "m重置";
  if (h < 48) return h.toFixed(h < 10 ? 1 : 0) + "h重置";
  return Math.round(h / 24) + "d重置";
}

/**
 * 汇总即将重置或即将耗尽的额度窗口，按最近重置时间排序（去重同 provider + window）。
 */
export function upcomingResets(quotas, limit = 4) {
  const byKey = new Map();
  const now = Date.now();

  const pushWin = (provider, name, w) => {
    if (!provider || !w) return;
    const rawReset = w.resetsAt || w.resetAt || null;
    const resetMs = rawReset ? (typeof rawReset === "number" ? rawReset : Date.parse(rawReset)) : NaN;
    const hasReset = Number.isFinite(resetMs) && resetMs > now - 60_000;
    const runsOut = w.runsOut || "";
    if (!hasReset && !runsOut) return;

    const p = percentOf(w);
    const winName = w.name || w.shortLabel || "额度";
    const key = `${provider}|${winName}`;
    const prev = byKey.get(key);
    const usedPct = p ?? 0;
    if (!prev || usedPct > prev.usedPct || (hasReset && (!prev.resetMs || resetMs < prev.resetMs))) {
      byKey.set(key, {
        provider,
        name: name || provider,
        window: winName,
        usedPct: p,
        resetsAt: hasReset ? rawReset : null,
        resetMs: hasReset ? resetMs : Number.MAX_SAFE_INTEGER,
        runsOut,
      });
    }
  };

  for (const a of quotas?.providers ?? []) {
    if (a?.drift) continue;
    const ws = Array.isArray(a.windows) ? a.windows : [];
    const primaries = ws.filter((w) => !w.aside);
    for (const w of (primaries.length ? primaries : ws)) {
      pushWin(a.provider, a.name, w);
    }
  }
  for (const c of quotas?.clients ?? []) {
    if (c?.status !== "ok") continue;
    for (const q of c.quotas ?? []) {
      pushWin(c.client, c.client, q);
    }
  }

  return [...byKey.values()]
    .sort((a, b) => (a.resetMs - b.resetMs) || ((b.usedPct ?? 0) - (a.usedPct ?? 0)))
    .slice(0, Math.max(1, limit));
}

/**
 * 汇总用于 HUD 轮播监控的多 Agent 额度与重置预告列表（按 provider 去重，单 provider 多窗口保留多窗）。
 * 若传入 intelResets 且其中存在第三方监控到的待生效官方重置预告，则将其作为独立「公告」项插入队列前端（不篡改个人真实额度）。
 * 排序优先级：官方待生效预告 > 个人爆额/高危（>=90%）> 最近个人重置时间升序 > 其余有额度 provider。
 */
export function buildResetCarouselItems(providers, quotas, { limit = 12, intelResets = null } = {}) {
  const officialAlerts = [];
  for (const p of intelResets?.providers ?? []) {
    for (const f of p?.pending ?? []) {
      officialAlerts.push({
        key: `official:${p.provider}:${f.id || f.title}`,
        provider: p.provider,
        name: p.label || p.provider,
        window: f.kind === "reset_card" ? "官方重置卡" : "官方预告",
        usedPct: null,
        resetsAt: null,
        resetMs: -1,
        runsOut: "",
        isOfficialAlert: true,
        badge: f.kind === "reset_card" ? "重置卡" : "公告",
        windowText: f.windowText || f.title || "即将重置",
        title: f.title || "",
        quote: f.quote || "",
        postUrl: f.postUrl || p.calendarUrl || "",
        scope: f.scope || "",
        consensus: p.comparison?.consensus || "single",
        sourcesChecked: p.comparison?.sourcesChecked || [],
      });
    }
  }

  const resets = upcomingResets(quotas, 30);
  const byProvider = new Map();

  for (const p of providers ?? []) {
    if (!p?.provider) continue;
    const rawReset = p.resetsAt || null;
    const parsedReset = rawReset ? (typeof rawReset === "number" ? rawReset : Date.parse(rawReset)) : NaN;
    const hasReset = Number.isFinite(parsedReset) && parsedReset > Date.now() - 60_000;
    byProvider.set(p.provider, {
      key: `${p.provider}|${p.window || "额度"}`,
      provider: p.provider,
      name: p.name || p.provider,
      window: p.window || "额度",
      usedPct: typeof p.usedPct === "number" && Number.isFinite(p.usedPct) ? p.usedPct : null,
      resetsAt: hasReset ? rawReset : null,
      resetMs: hasReset ? parsedReset : Number.MAX_SAFE_INTEGER,
      runsOut: p.runsOut || "",
      readAt: p.readAt || null,
      readAtMs: p.readAtMs || null,
      freshness: p.freshness || "unknown",
      stale: Boolean(p.stale),
    });
  }

  for (const r of resets) {
    if (!r?.provider) continue;
    const existing = byProvider.get(r.provider);
    const hasReset = r.resetsAt != null && Number.isFinite(r.resetMs);
    if (!existing) {
      byProvider.set(r.provider, {
        key: `${r.provider}|${r.window || "额度"}`,
        provider: r.provider,
        name: r.name || r.provider,
        window: r.window || "额度",
        usedPct: typeof r.usedPct === "number" && Number.isFinite(r.usedPct) ? r.usedPct : null,
        resetsAt: hasReset ? r.resetsAt : null,
        resetMs: hasReset ? r.resetMs : Number.MAX_SAFE_INTEGER,
        runsOut: r.runsOut || "",
      });
    } else if (
      (!existing.resetsAt && hasReset) ||
      (hasReset && existing.resetMs > r.resetMs && (existing.usedPct ?? 0) < 90 && (r.usedPct ?? 0) >= 70)
    ) {
      existing.resetsAt = r.resetsAt;
      existing.resetMs = r.resetMs;
      if (!existing.runsOut && r.runsOut) existing.runsOut = r.runsOut;
    } else if (!existing.runsOut && r.runsOut) {
      existing.runsOut = r.runsOut;
    }
  }

  // 若仅有单一家 provider 但其拥有多个可重置窗口（如 5h / 7d），直接展开窗口轮播
  let list;
  if (byProvider.size === 1 && resets.length > 1) {
    const onlyProvider = [...byProvider.keys()][0];
    const sameProviderResets = resets.filter((r) => r.provider === onlyProvider);
    list = (sameProviderResets.length > 1 ? sameProviderResets : [...byProvider.values()]).map((r) => ({
      key: `${r.provider}|${r.window || "额度"}`,
      provider: r.provider,
      name: r.name || r.provider,
      window: r.window || "额度",
      usedPct: typeof r.usedPct === "number" && Number.isFinite(r.usedPct) ? r.usedPct : null,
      resetsAt: r.resetsAt ?? null,
      resetMs: Number.isFinite(r.resetMs) ? r.resetMs : Number.MAX_SAFE_INTEGER,
      runsOut: r.runsOut || "",
    }));
  } else {
    list = [...byProvider.values()];
  }

  const tierOf = (it) => {
    if (it.usedPct != null && it.usedPct >= 90) return 0;
    if (it.resetsAt || it.runsOut) return 1;
    return 2;
  };

  const personalSorted = list.sort((a, b) => {
    const ta = tierOf(a);
    const tb = tierOf(b);
    if (ta !== tb) return ta - tb;
    if (ta === 0) return ((b.usedPct ?? 0) - (a.usedPct ?? 0)) || (a.resetMs - b.resetMs);
    if (ta === 1) return (a.resetMs - b.resetMs) || ((b.usedPct ?? 0) - (a.usedPct ?? 0));
    return ((b.usedPct ?? 0) - (a.usedPct ?? 0)) || a.provider.localeCompare(b.provider);
  });

  return [...officialAlerts, ...personalSorted].slice(0, Math.max(1, limit));
}

export function effectiveTheme(settings) {
  const want = settings?.theme ?? "auto";
  if (want === "dark" || want === "light") return want;
  const host = settings?.hostTheme?.theme ?? "system";
  if (host === "dark" || host === "light") return host;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "dark";
}

export function phaseText(session) {
  if (session?.pending) return "等你处理";
  if (session?.state === "running" || session?.phase === "working") return "工作中";
  if (session?.state === "unknown" || session?.phase === "unknown") return "状态未知";
  return session?.reachable ? "空闲" : "闲置";
}

/**
 * 归一化各 Provider 最吃紧的窗口（每家只取一个代表窗口用于总览/HUD）。
 */
export function summarizeProviders(quotas, opts = {}) {
  const usedSet = opts.usedProviders instanceof Set ? opts.usedProviders : null;
  const showAll = !!opts.showAll;
  const byProvider = new Map();

  const allAccounts = quotas?.providers ?? [];
  const filtered = showAll || !usedSet || usedSet.size === 0
    ? allAccounts
    : allAccounts.filter((a) => usedSet.has(a.provider));

  const add = (provider, name, plan, user, w, meta = {}) => {
    const p = percentOf(w);
    if (p == null) return;
    const prev = byProvider.get(provider);
    if (!prev || p > prev.usedPct) {
      byProvider.set(provider, {
        provider,
        name: name || provider,
        plan: plan || null,
        user: user || null,
        window: w.name || w.shortLabel || "额度",
        usedPct: p,
        resetsAt: w.resetsAt || w.resetAt || null,
        runsOut: w.runsOut || null,
        readAt: meta.readAt || null,
        readAtMs: meta.readAtMs || null,
        freshness: meta.freshness || "unknown",
        stale: Boolean(meta.stale),
        windows: (prev?.windows ?? []).concat({ name: w.name || w.shortLabel || "额度", usedPct: p, resetsAt: w.resetsAt || w.resetAt || null }),
      });
    } else {
      prev.windows.push({ name: w.name || w.shortLabel || "额度", usedPct: p, resetsAt: w.resetsAt || w.resetAt || null });
    }
  };

  for (const a of filtered) {
    if (a.drift) continue;
    const ws = Array.isArray(a.windows) ? a.windows : [];
    // 优先使用非 aside 主窗口（如 WorkBuddy 的 Total credits），没有主窗口时再退回 sub-windows
    const primaries = ws.filter((w) => !w.aside);
    const chosen = primaries.length ? primaries : ws;
    const readAtMs = a.readAtMs ?? (a.readAt ? Date.parse(a.readAt) || null : null);
    const fresh = freshnessInfo(a.freshness, readAtMs);
    for (const w of chosen) {
      add(a.provider, a.name, a.plan, a.user, w, {
        readAt: a.readAt || null,
        readAtMs,
        freshness: fresh.state,
        stale: fresh.stale,
      });
    }
  }
  // 兜底：若 magpie 聚合额度为空，用自家 CLI 读取的 claude/codex 额度
  if (!byProvider.size) {
    for (const c of quotas?.clients ?? []) {
      if (c?.status !== "ok") continue;
      for (const q of c.quotas ?? []) add(c.client, c.client, c.account?.plan, c.account?.label, q);
    }
  }
  return [...byProvider.values()].sort((a, b) => b.usedPct - a.usedPct);
}
