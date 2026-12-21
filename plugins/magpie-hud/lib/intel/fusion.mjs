// 多源情报融合与交叉核验引擎（纯函数，无网络副作用，可独立单测）。

const PROVIDER_META = [
  { provider: "antigravity", label: "Antigravity (AGY)", short: "AGY" },
  { provider: "codex", label: "OpenAI Codex", short: "Codex" },
  { provider: "claude", label: "Anthropic Claude", short: "Claude" },
  { provider: "minimax", label: "MiniMax", short: "MiniMax" },
  { provider: "grok", label: "Grok Bot", short: "Grok" },
  { provider: "kimi", label: "Moonshot Kimi", short: "Kimi" },
  { provider: "copilot", label: "GitHub Copilot", short: "Copilot" },
  { provider: "cursor", label: "Cursor", short: "Cursor" },
];

/** 将 ISO/日期转为北京时间 YYYY-MM-DD，对齐 AIHOT 北京时间口径 */
export function toBeijingDateStr(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ts = Date.parse(s);
  if (!Number.isFinite(ts)) return null;
  const bj = new Date(ts + 8 * 3600_000);
  return bj.toISOString().slice(0, 10);
}

function monthDayToDateStr(mmdd, fallbackYear = new Date().getUTCFullYear()) {
  const m = /(\d{2})-(\d{2})/.exec(String(mmdd || ""));
  if (!m) return null;
  return `${fallbackYear}-${m[1]}-${m[2]}`;
}

function buildSiResetLatest(si) {
  if (!si) return null;
  const dateStr = toBeijingDateStr(si.lastResetAt);
  return {
    id: si.tweetId || `si:${si.provider}:${dateStr || "last"}`,
    kind: si.lastResetType === "banked" ? "reset_card" : "quota_reset",
    status: "confirmed",
    title: si.lastResetType === "banked" ? "重置卡已发放" : "官方额度重置记录",
    confirmTime: dateStr || si.lastResetAt || "",
    scope: si.lastResetScope || "",
    author: si.account || "",
    postTime: dateStr || "",
    quote: si.lastResetNote || "",
    postUrl: si.lastResetUrl || "",
    tweetId: si.tweetId || null,
    sourceId: si.sourceId || "si-reset",
  };
}

/**
 * 融合 AIHOT + Si Reset + 官方 Statuspage：
 *   - 自动选出最新待生效预告（pending）与最近已确认记录（latest）
 *   - 执行多源一致性对比（agreed / ahead / single / none）
 *   - AIHOT 宕机时无缝降级为 Si Reset，不留空白
 */
export function fuseResets({ aihot = null, siReset = null, vendorStatus = null } = {}) {
  const aiMap = aihot?.byProvider ?? aihot ?? {};
  const siMap = siReset?.byProvider ?? siReset ?? {};
  const stMap = vendorStatus ?? {};

  const providers = PROVIDER_META.map((meta) => {
    const id = meta.provider;
    const ai = aiMap[id] ?? null;
    const si = siMap[id] ?? null;
    const st = stMap[id] ?? null;

    const pending = Array.isArray(ai?.pending) ? ai.pending : [];
    const aiRecent = Array.isArray(ai?.recent) ? ai.recent : [];
    const siLatest = buildSiResetLatest(si);

    const sourcesChecked = [];
    if (ai) sourcesChecked.push("aihot");
    if (si) sourcesChecked.push("si-reset");
    if (st) sourcesChecked.push("vendor-status");

    const aiTop = aiRecent[0] ?? null;
    const aiLatestDate =
      monthDayToDateStr(aiTop?.confirmTime) ||
      ai?.stats?.lastResetDate ||
      null;
    const siDate = toBeijingDateStr(si?.lastResetAt);

    // 决定 latest（优先 AIHOT 确认记录；若 AIHOT 缺失或 Si Reset 明显更新，则切 Si Reset）
    let latest = aiTop || siLatest || null;
    if (!aiTop && siLatest) latest = siLatest;
    else if (siDate && aiLatestDate && siDate > aiLatestDate && siLatest) {
      latest = siLatest;
    }

    // 多源交叉核验逻辑
    const aiTweetSet = new Set(
      [...pending, ...aiRecent].map((x) => x.tweetId).filter(Boolean),
    );
    let consensus = "none";
    let aheadSource = null;
    let laggingSource = null;
    let compareNote = "";

    if (ai && si) {
      const tweetMatched = Boolean(si.tweetId && aiTweetSet.has(si.tweetId));
      const sameDay = Boolean(aiLatestDate && siDate && aiLatestDate === siDate);
      if (pending.length > 0 && (!siDate || (aiLatestDate && aiLatestDate >= siDate))) {
        consensus = "ahead";
        aheadSource = "aihot";
        laggingSource = "si-reset";
        compareNote = `AIHOT 已捕获待生效预告（Si Reset 最近记录为 ${siDate || "未知"}）`;
      } else if (tweetMatched || sameDay) {
        consensus = "agreed";
        compareNote = tweetMatched
          ? "两源引用同一条官方 X 原帖（交叉核验一致）"
          : `两源最近重置日期一致（${aiLatestDate}）`;
      } else if (aiLatestDate && siDate && aiLatestDate > siDate) {
        consensus = "ahead";
        aheadSource = "aihot";
        laggingSource = "si-reset";
        compareNote = `AIHOT 更新至 ${aiLatestDate}，Si Reset 停留在 ${siDate}`;
      } else if (aiLatestDate && siDate && siDate > aiLatestDate) {
        consensus = "ahead";
        aheadSource = "si-reset";
        laggingSource = "aihot";
        compareNote = `Si Reset 更新至 ${siDate}，AIHOT 停留在 ${aiLatestDate}`;
      } else {
        consensus = "single";
        compareNote = "双源口径时间格式不同，已展示最近有效记录";
      }
    } else if (ai || si) {
      consensus = "single";
      compareNote = ai ? "仅 AIHOT 有该渠道重置记录" : "AIHOT 暂不可用，已由 Si Reset 自动接管";
    } else if (st) {
      consensus = st.healthy ? "status-ok" : "status-degraded";
      compareNote = st.healthy
        ? `官方状态正常（${st.description || "Operational"}）`
        : `官方服务异常（${st.description || st.indicator}）`;
    }

    return {
      provider: id,
      label: meta.label,
      short: meta.short,
      pending,
      latest,
      recent: aiRecent.length ? aiRecent : (siLatest ? [siLatest] : []),
      calendarUrl: ai?.calendarUrl || (si ? "https://si-reset.com/" : null),
      stats: {
        resetCount90d: ai?.stats?.resetCount90d ?? null,
        cardCount90d: ai?.stats?.cardCount90d ?? null,
        lastResetDate: ai?.stats?.lastResetDate ?? siDate ?? null,
        totalResets: si?.totalResets ?? null,
        bankedResets: si?.bankedResets ?? null,
        avgIntervalDays: si?.avgIntervalDays ?? null,
      },
      vendorStatus: st,
      comparison: {
        sourcesChecked,
        consensus, // agreed | ahead | single | none
        aheadSource,
        laggingSource,
        note: compareNote,
        perSource: {
          aihot: ai
            ? {
                checkedAt: ai.checkedAt,
                pendingCount: pending.length,
                lastResetDate: aiLatestDate,
                tweetId: aiTop?.tweetId || pending[0]?.tweetId || null,
                title: pending[0]?.title || aiTop?.title || null,
              }
            : null,
          "si-reset": si
            ? {
                generatedAt: si.generatedAt || null,
                lastResetDate: siDate,
                tweetId: si.tweetId || null,
                totalResets: si.totalResets,
                avgIntervalDays: si.avgIntervalDays,
                title: si.lastResetNote || null,
              }
            : null,
        },
      },
    };
  });

  const pendingCount = providers.reduce((n, p) => n + p.pending.length, 0);
  const agreedCount = providers.filter((p) => p.comparison.consensus === "agreed").length;
  return {
    pendingCount,
    agreedCount,
    providers,
  };
}

/**
 * 融合 AI 日报与热点榜：主源 AIHOT（热点 Top 10 + 日报）与国际兜底源 HN AI + HF Daily Papers。
 */
export function fuseBriefing({ aihotHot = [], aihotDaily = null, hn = [], hf = [] } = {}) {
  const hotTopics = Array.isArray(aihotHot) ? aihotHot : [];
  const daily = aihotDaily && (aihotDaily.sections?.length || aihotDaily.flashes?.length || aihotDaily.headline)
    ? aihotDaily
    : null;
  const hnList = Array.isArray(hn) ? hn : [];
  const hfList = Array.isArray(hf) ? hf : [];
  const fallbackActive = !hotTopics.length && !daily && (hnList.length > 0 || hfList.length > 0);
  return {
    fallbackActive,
    hotTopics,
    daily,
    hn: hnList,
    hf: hfList,
  };
}

/**
 * 融合 Token 羊毛数据：OpenRouter 实时 `:free` 模型 + AIHOT 7 日免费/重置卡检索 + 本机已有免费/积分渠道。
 */
export function fuseDeals({ openrouter = null, aihotDeals = [], localChannels = [] } = {}) {
  return {
    totalOpenRouterModels: openrouter?.totalModels ?? null,
    freeCount: openrouter?.freeCount ?? (openrouter?.freeModels?.length ?? 0),
    freeModels: Array.isArray(openrouter?.freeModels) ? openrouter.freeModels : [],
    communityDeals: Array.isArray(aihotDeals) ? aihotDeals : [],
    localChannels: Array.isArray(localChannels) ? localChannels : [],
  };
}
