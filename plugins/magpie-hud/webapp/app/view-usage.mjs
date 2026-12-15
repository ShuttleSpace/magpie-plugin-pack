// 视图 4：用量、费用、缓存省钱、网关健康（TTFT/错误率）与活跃热力图
import { agentAvatar, attachTooltip, el, linearMeter } from "../shared/components.mjs";
import { ago, fmtLatency, fmtMoney, fmtPct, shortNum } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";

const PERIODS = [
  ["24h", "24h"],
  ["7d", "7 天"],
  ["30d", "30 天"],
  ["90d", "90 天"],
];

let showCache = true;

export function renderUsageView(body, actEl, ctx) {
  const { store, actions } = ctx;
  const settings = store.settings ?? {};
  const tokens = store.tokens;

  // 顶栏口径（全本机总计 / Magpie 网关）+ 时间范围 + 币种切换
  actEl.replaceChildren();
  const curScope = settings.usageScope === "gateway" ? "gateway" : "all";
  const sSeg = el("div", "seg");
  for (const [val, lbl] of [["all", "全本机总计"], ["gateway", "Magpie 网关口径"]]) {
    const b = el("button", curScope === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.setUsageScope(val));
    sSeg.append(b);
  }
  const pSeg = el("div", "seg");
  for (const [val, lbl] of PERIODS) {
    const b = el("button", store.tokenPeriod === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.setPeriod(val));
    pSeg.append(b);
  }
  const cSeg = el("div", "seg");
  for (const [val, lbl] of [["USD", "USD $"], ["CNY", "CNY ¥"]]) {
    const b = el("button", (settings.currency ?? "USD") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ currency: val }, true));
    cSeg.append(b);
  }
  actEl.append(sSeg, pSeg, cSeg);

  if (!tokens) {
    body.replaceChildren(el("div", "empty-box", "正在加载用量数据…"));
    return;
  }
  if (tokens.requires) {
    body.replaceChildren(el("div", "empty-box", "数据引擎不可用，无法统计用量。"));
    return;
  }

  const frag = document.createDocumentFragment();
  const totals = tokens.totals ?? {};
  const health = tokens.health ?? {};
  const cost = tokens.cost;

  // 0. 双口径对齐对照横幅 + 可展开口径核对抽屉（网关账簿 vs 本地转录 vs 重叠去重 vs 净补增量）
  const dual = tokens.dualScope;
  const recon = tokens.reconciliation;
  if (dual && (dual.gateway || dual.local)) {
    const dBar = el("div", "rec-banner info");
    const left = el("div", "rec-left");
    const gwT = dual.gateway ? `Magpie 网关账簿 ${shortNum(dual.gateway.total)} tok（${dual.gateway.events} 次 · ${fmtMoney(dual.gateway.usd, settings)}）` : "Magpie 网关暂无账簿";
    const locT = dual.local ? `本地直连转录 ${shortNum(dual.local.total)} tok` : "无本地转录增量";
    const ovT = recon?.overlapDedupedTokens > 0 ? ` · 已按时间桶去重 ${shortNum(recon.overlapDedupedTokens)}` : "";
    left.append(el("span", "", `双口径透明对照 · 当前「${curScope === "gateway" ? "Magpie 网关严格口径" : "全本机总计（网关+直连按桶去重）"}」：${gwT} ｜ ${locT}${ovT}`));
    dBar.append(left);
    frag.append(dBar);
  }
  if (recon && (recon.perClient?.length || recon.latestLedgerSample || recon.latestLocalSample)) {
    const det = el("details", "card recon-box");
    const sum = el("summary", "recon-summary");
    sum.append(
      el("b", "", "口径核对明细（网关账簿 vs 本地转录差分）"),
      el("span", "hint", `刷新于 ${ago(recon.syncedAt) || "刚刚"} · 净补本地 ${shortNum(recon.addedLocalTokens)} · 去重重叠 ${shortNum(recon.overlapDedupedTokens)}`),
    );
    det.append(sum);
    if (recon.perClient?.length) {
      const tbl = el("div", "recon-table");
      const hdr = el("div", "recon-row head");
      hdr.append(el("span", "", "客户端"), el("span", "", "网关账簿"), el("span", "", "本地转录"), el("span", "", "去重重叠"), el("span", "", "净补增量"), el("span", "", "口径"));
      tbl.append(hdr);
      for (const r of recon.perClient) {
        const row = el("div", "recon-row");
        row.append(
          el("span", "", clientMeta(r.client).short),
          el("span", "tabular", shortNum(r.gateway)),
          el("span", "tabular", shortNum(r.local)),
          el("span", "tabular", shortNum(r.overlap)),
          el("span", "tabular", shortNum(r.added)),
          el("span", "mh-pill", r.source === "hybrid" ? "混合去重" : r.source === "local" ? "纯直连" : "纯网关"),
        );
        tbl.append(row);
      }
      det.append(tbl);
    }
    const sampleBits = [];
    if (recon.latestLedgerSample) {
      const s = recon.latestLedgerSample;
      sampleBits.push(`最新网关样本：${clientMeta(s.client).short}/${s.model || "?"} (${shortNum(s.in + s.out)} tok · ${ago(s.at)})`);
    }
    if (recon.latestLocalSample) {
      const s = recon.latestLocalSample;
      sampleBits.push(`最新转录样本：${clientMeta(s.client).short}/${s.model || "?"} (${shortNum(s.in + s.out)} tok · ${ago(s.at)})`);
    }
    if (sampleBits.length) det.append(el("div", "recon-samples", sampleBits.join(" ｜ ")));
    frag.append(det);
  }

  // 1. 4 块核心分析 KPI
  const kpiGrid = el("div", "kpi-grid");
  const kpis = [
    {
      k: "总 Token 消耗",
      v: shortNum(totals.total ?? 0),
      s: `输入 ${shortNum(totals.in ?? 0)} · 输出 ${shortNum(totals.out ?? 0)} · ${totals.events ?? 0} 次请求`,
      cls: "",
    },
    {
      k: "折算费用",
      v: (cost && (cost.usd ?? 0) < 0.005 && (cost.unpriced ?? 0) > 0)
        ? "—"
        : fmtMoney(cost?.usd, settings),
      s: cost?.cacheSavedUsd > 0.01
        ? `缓存读已省 ${fmtMoney(cost.cacheSavedUsd, settings)}`
        : cost?.unpriced
          ? `${cost.unpriced} 次未定价（不编造）`
          : tokens.source === "hybrid"
            ? "网关账簿 + 本地转录（仅统计已定价模型）"
            : tokens.source === "ledger" ? "基于 Magpie 请求账簿" : "本地转录暂无官方单价",
      cls: "",
      blur: true,
    },
    {
      k: "缓存命中率",
      v: totals.cacheHitRate != null ? fmtPct(totals.cacheHitRate) : "—",
      s: `缓存读 ${shortNum(totals.cacheRead ?? 0)}${totals.cacheWrite ? ` · 写 ${shortNum(totals.cacheWrite)}` : ""}`,
      cls: totals.cacheHitRate >= 0.5 ? "ok" : "",
    },
    {
      k: "网关性能脉搏",
      v: health.avgTtftMs ? fmtLatency(health.avgTtftMs) : "—",
      s: health.p95TtftMs
        ? `平均首字 · P95 ${fmtLatency(health.p95TtftMs)} · 错误率 ${fmtPct(health.errorRate)}`
        : "等待账簿延迟采样",
      cls: health.errorRate > 0.08 ? "bad" : health.avgTtftMs > 5000 ? "warn" : "ok",
    },
  ];
  for (const item of kpis) {
    const card = el("div", "kpi " + item.cls);
    card.style.cursor = "default";
    card.append(
      el("div", "kpi-k", item.k),
      el("div", "kpi-v" + (item.blur ? " privacy-blur" : ""), item.v),
      el("div", "kpi-s", item.s),
    );
    kpiGrid.append(card);
  }
  frag.append(kpiGrid);

  // 2. 堆叠柱状图卡片
  const chartCard = el("section", "card");
  const cHead = el("div", "card-head");
  const srcBits = [];
  if (tokens.source === "hybrid") srcBits.push(`混合计量 · Magpie 账簿 + 多引擎本地转录`);
  else if (tokens.source === "ledger") srcBits.push(`Magpie 账簿 · ${tokens.total} 条`);
  else if (tokens.scanning) srcBits.push(`扫描中 ${tokens.parsed}/${tokens.total}`);
  else srcBits.push(`本地转录 · ${tokens.total} 份`);
  if (tokens.internal) srcBits.push(`已剔除 ${tokens.internal} 次网关内部调用`);
  if (cost?.unpriced) srcBits.push(`${cost.unpriced} 次未定价`);

  const toggleCache = el("button", "chip-btn" + (showCache ? " on" : ""), showCache ? "含缓存读" : "仅输入/输出");
  toggleCache.type = "button";
  toggleCache.addEventListener("click", () => { showCache = !showCache; renderUsageView(body, actEl, ctx); });

  const hRight = el("div");
  hRight.style.display = "flex";
  hRight.style.alignItems = "center";
  hRight.style.gap = "8px";
  hRight.append(el("span", "hint", srcBits.join(" · ")), toggleCache);
  cHead.append(el("h2", "", "Token 时序分布"), hRight);
  chartCard.append(cHead);

  const buckets = tokens.buckets ?? [];
  if (buckets.length) {
    const valOf = (b) => (b.in ?? 0) + (b.out ?? 0) + (showCache ? (b.cacheRead ?? 0) : 0);
    const peak = Math.max(1, ...buckets.map(valOf));
    const bars = el("div", "chart-bars");
    for (const b of buckets) {
      const col = el("div", "chart-col");
      const hCache = showCache ? ((b.cacheRead ?? 0) / peak) * 100 : 0;
      const hIn = ((b.in ?? 0) / peak) * 100;
      const hOut = ((b.out ?? 0) / peak) * 100;
      if (hCache > 0) { const i = el("i", "c-cache"); i.style.height = hCache + "%"; col.append(i); }
      if (hIn > 0) { const i = el("i", "c-in"); i.style.height = hIn + "%"; col.append(i); }
      if (hOut > 0) { const i = el("i", "c-out"); i.style.height = hOut + "%"; col.append(i); }
      attachTooltip(
        col,
        `${new Date(b.at).toLocaleString()}\n输入 ${shortNum(b.in ?? 0)} · 输出 ${shortNum(b.out ?? 0)}\n缓存读 ${shortNum(b.cacheRead ?? 0)}`,
      );
      bars.append(col);
    }
    chartCard.append(bars);

    const fmtStamp = (v) => {
      const d = new Date(v ?? NaN);
      return Number.isNaN(d.getTime()) ? "" : d.toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit" });
    };
    const axis = el("div", "chart-axis");
    axis.append(el("span", "", fmtStamp(tokens.from)), el("span", "", fmtStamp(tokens.to)));
    chartCard.append(axis);

    const legend = el("div", "chart-legend");
    const addLeg = (color, label) => {
      const sp = el("span");
      const dot = el("i");
      dot.style.background = color;
      sp.append(dot, document.createTextNode(label));
      legend.append(sp);
    };
    addLeg("var(--primary)", "输入");
    addLeg("var(--ok)", "输出");
    if (showCache) addLeg("var(--purple)", "缓存读");
    chartCard.append(legend);
  } else {
    chartCard.append(el("div", "empty-box", "当前时间窗口内没有 Token 记录。"));
  }
  frag.append(chartCard);

  // 3. 按日活跃热力图（当存在 daily 数据时渲染）
  const daily = tokens.daily ?? [];
  if (daily.length >= 2) {
    const hmCard = el("section", "card");
    const hmHead = el("div", "card-head");
    hmHead.append(el("h2", "", "每日活跃热力图"), el("span", "hint", `${daily.length} 个活跃日`));
    hmCard.append(hmHead);
    const maxDay = Math.max(1, ...daily.map((d) => d.total));
    const grid = el("div", "heatmap");
    for (const d of daily) {
      const ratio = d.total / maxDay;
      const lv = d.total === 0 ? 0 : ratio > 0.75 ? 4 : ratio > 0.45 ? 3 : ratio > 0.2 ? 2 : 1;
      const cell = el("div", "hm-cell");
      cell.dataset.lv = String(lv);
      attachTooltip(cell, `${d.day}\n${shortNum(d.total)} tok · ${d.requests} 次请求 · ${fmtMoney(d.cost, settings)}`);
      grid.append(cell);
    }
    hmCard.append(grid);
    frag.append(hmCard);
  }

  // 4. 下方模块：按 Engine 消耗总览（全客户端） + 按 Provider 表现 + 按模型明细
  const engRows = Object.entries(tokens.byClient ?? {})
    .map(([client, v]) => ({ client, ...v, total: v.total ?? (v.in ?? 0) + (v.out ?? 0) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);

  const eCard = el("section", "card");
  const eHead = el("div", "card-head");
  const srcTag = tokens.source === "hybrid" ? "网关 + 本地全引擎混合" : tokens.source === "transcripts" ? "本地多引擎转录" : "Magpie 网关";
  eHead.append(el("h2", "", "按 Engine 消耗总览"), el("span", "hint", `${engRows.length} 个活跃引擎 · ${srcTag}`));
  eCard.append(eHead);
  if (!engRows.length) {
    eCard.append(el("div", "empty-box", "当前周期暂无各 Engine 的 Token 消耗记录。"));
  } else {
    const maxE = Math.max(1, ...engRows.map((r) => r.total));
    const list = el("div", "rank-list");
    for (const r of engRows) {
      const row = el("div", "rank-row");
      const name = el("div", "rank-name");
      const srcPill = r.source === "local" ? "直连" : r.source === "hybrid" ? "混合" : "网关";
      name.append(agentAvatar(r.client, 18), el("span", "", clientMeta(r.client).name), el("span", "mh-pill", srcPill));
      const meter = linearMeter((r.total / maxE) * 100, "ok");
      const meta = el("div", "rank-meta");
      meta.append(
        el("div", "privacy-blur", shortNum(r.total) + (r.cost ? ` · ${fmtMoney(r.cost, settings)}` : "")),
        el("div", "rank-sub", `入 ${shortNum(r.in ?? 0)} · 出 ${shortNum(r.out ?? 0)}${r.cacheRead ? ` · 缓存 ${shortNum(r.cacheRead)}` : ""}`),
      );
      row.append(name, meter, meta);
      list.append(row);
    }
    eCard.append(list);
  }
  frag.append(eCard);

  const two = el("div", "two-col");

  // 按 Provider
  const pCard = el("section", "card");
  const pHead = el("div", "card-head");
  const provRows = Object.entries(tokens.byProvider ?? {})
    .map(([provider, v]) => ({ provider, ...v }))
    .sort((a, b) => b.total - a.total);
  pHead.append(el("h2", "", "按 Provider 表现"), el("span", "hint", `${provRows.length} 个渠道`));
  pCard.append(pHead);

  if (!provRows.length) {
    pCard.append(el("div", "empty-box", "暂无经 Magpie 转发的 Provider 统计。"));
  } else {
    const maxP = Math.max(1, ...provRows.map((r) => r.total));
    const list = el("div", "rank-list");
    const budgets = settings.planBudgets ?? {};
    for (const r of provRows) {
      const row = el("div", "rank-row");
      const name = el("div", "rank-name");
      name.append(agentAvatar(r.provider, 18), el("span", "", clientMeta(r.provider).name));
      const meter = linearMeter((r.total / maxP) * 100, r.errorRate > 0.1 ? "bad" : "ok");

      const meta = el("div", "rank-meta");
      const line1 = el("div", "privacy-blur", shortNum(r.total) + (r.cost ? ` · ${fmtMoney(r.cost, settings)}` : ""));
      const subBits = [`${r.requests ?? 0} 次`];
      if (r.avgTtftMs) subBits.push(`TTFT ${fmtLatency(r.avgTtftMs)}`);
      if (r.errorRate > 0) subBits.push(`错误 ${fmtPct(r.errorRate)}`);
      const budget = budgets[r.provider];
      if (budget > 0 && r.cost > 0) subBits.push(`回本 ${(r.cost / budget).toFixed(1)}×`);
      const line2 = el("div", "rank-sub", subBits.join(" · "));
      meta.append(line1, line2);

      row.append(name, meter, meta);
      list.append(row);
    }
    pCard.append(list);
  }
  two.append(pCard);

  // 按 Model
  const mCard = el("section", "card");
  const mHead = el("div", "card-head");
  const models = (tokens.byModel ?? []).filter((m) => (m.in ?? 0) + (m.out ?? 0) > 0).slice(0, 10);
  mHead.append(el("h2", "", "按模型明细"), el("span", "hint", `Top ${models.length}`));
  mCard.append(mHead);

  if (!models.length) {
    mCard.append(el("div", "empty-box", "暂无模型明细。"));
  } else {
    const maxM = Math.max(1, ...models.map((m) => (m.in ?? 0) + (m.out ?? 0)));
    const list = el("div", "rank-list");
    for (const m of models) {
      const tot = (m.in ?? 0) + (m.out ?? 0);
      const row = el("div", "rank-row");
      const name = el("div", "rank-name");
      const mLabel = m.model === "unknown" ? "未知模型" : m.model;
      const mSpan = el("span", "", mLabel);
      mSpan.title = mLabel;
      name.append(agentAvatar(m.provider || m.client, 16), mSpan);
      const meter = linearMeter((tot / maxM) * 100, "ok");
      const meta = el("div", "rank-meta");
      meta.append(
        el("div", "privacy-blur", shortNum(tot) + (m.cost ? ` · ${fmtMoney(m.cost, settings)}` : "")),
        el("div", "rank-sub", m.requests ? `${m.requests} 次请求` : ""),
      );
      row.append(name, meter, meta);
      list.append(row);
    }
    mCard.append(list);
  }
  two.append(mCard);

  frag.append(two);
  body.replaceChildren(frag);
}
