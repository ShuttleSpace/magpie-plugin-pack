// 视图 1：总览（5 KPI 卡片 + 防爆建议 + 待办审批 + 活跃会话 + 核心额度快览）
import { agentAvatar, askCard, attachTooltip, el, equalizer, linearMeter } from "../shared/components.mjs";
import { ago, fmtLatency, fmtMoney, fmtPct, freshnessInfo, phaseText, quotaMetric, shortNum, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { api } from "../shared/api.mjs";
import { mountOrUpdate3DReceipt } from "../shared/receipt-webgl.mjs";
import { resolveHudEngines, statusLabel } from "../hud/engine-bar.mjs";

function buildChannelSetupCard(channels, onChanged) {
  const hooked = channels?.hooked ?? [];
  const needHook = hooked.filter((h) => h.detected && !h.installed);
  const box = el("div", "mh-ask");
  box.style.borderLeftColor = "var(--primary)";
  const names = needHook.map((h) => h.name).join(" / ") || "已安装的可挂钩 Agent";
  box.append(
    el("p", "mh-ask-reason", `检测到 ${names} 支持实时权限审批与提问拦截。Codex / Gemini / Qwen 等原生免装即用，可挂钩客户端点击即可自动接入：`),
    el("p", "mh-ask-sub", "默认开启「启动时自动接入」，接入后无需再手动配置，随时可在设置页一键卸载。"),
  );
  const acts = el("div", "mh-ask-acts");
  const btn = el("button", "mh-btn primary", "一键自动接入全部通道");
  btn.type = "button";
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "正在自动接入…";
    const out = await api.channelInstall("install", "all");
    if (!out.ok) {
      btn.disabled = false;
      btn.textContent = "重试接入";
      acts.append(el("span", "mh-pill bad", out.error || "接入失败"));
      return;
    }
    btn.textContent = "已全部自动接入";
    onChanged();
  });
  acts.append(btn);
  box.append(acts);
  return box;
}

// 持久化 3D 物理小票宿主（跨轮询保持同一个 DOM/物理实例，绝不打断拖拽甩动）
let receiptHost = null;
function ensureReceiptHost() {
  if (!receiptHost) receiptHost = el("div", "rc-host");
  return receiptHost;
}

export function renderOverview(body, actEl, ctx) {
  const { store, sessions, summaryProviders, actions } = ctx;
  const settings = store.settings ?? {};
  const polarity = settings.quotaPolarity ?? "remaining";
  const tokens = store.tokens;
  const channel = store.channel;
  const asks = (channel?.asks ?? []).filter((a) => !a.answered);
  const running = sessions.filter((s) => s.state === "running").length;

  actEl.replaceChildren();
  const refreshBtn = el("button", "mh-btn ghost");
  refreshBtn.type = "button";
  refreshBtn.append(uiIcon("refresh", 13), el("span", "", "刷新数据"));
  refreshBtn.addEventListener("click", () => actions.refreshAll());
  actEl.append(refreshBtn);

  const frag = document.createDocumentFragment();

  // 0. 数据可信度自检栏（会话 / Token 口径 / 额度新鲜度 / 网络画像透明一眼核验）
  const trustBar = el("div", "trust-bar");
  const trustItems = el("div", "trust-items");
  const sessSync = store.state?.at ? ago(store.state.at) : "等待扫描";
  const qFresh = freshnessInfo(store.quotas?.freshness, store.quotas?.providerAt);
  const qStaleN = store.quotas?.staleCount ?? 0;
  const tokModeLbl = tokens?.source === "hybrid" ? "网关+本地去重" : tokens?.source === "ledger" ? "网关账簿" : "本地转录";
  const netLbl = store.network?.label || "自动探测";
  trustItems.append(
    el("span", "trust-chip", `会话同步：${sessSync}`),
    el("span", "trust-chip", `Token 口径：${tokModeLbl}`),
    el("span", `trust-chip ${qStaleN > 0 ? "warn" : qFresh.cls}`, `个人额度：${qFresh.label}${qStaleN > 0 ? ` (${qStaleN} 项陈旧)` : ""}`),
    el("span", `trust-chip ${store.network?.profile === "offline" ? "warn" : "ok"}`, `网络画像：${netLbl}`),
  );
  const trustActs = el("div", "trust-acts");
  const qSyncBtn = el("button", "mh-btn ghost xs", "强刷额度");
  qSyncBtn.type = "button";
  qSyncBtn.addEventListener("click", async () => {
    qSyncBtn.disabled = true;
    qSyncBtn.textContent = "刷新中…";
    await actions.forceRefreshQuotas?.();
    qSyncBtn.disabled = false;
    qSyncBtn.textContent = "强刷额度";
  });
  const sSyncBtn = el("button", "mh-btn ghost xs", "重扫会话");
  sSyncBtn.type = "button";
  sSyncBtn.addEventListener("click", async () => {
    sSyncBtn.disabled = true;
    sSyncBtn.textContent = "扫描中…";
    await actions.forceRefreshState?.();
    sSyncBtn.disabled = false;
    sSyncBtn.textContent = "重扫会话";
  });
  trustActs.append(sSyncBtn, qSyncBtn);
  trustBar.append(trustItems, trustActs);
  frag.append(trustBar);

  // 0.5 实时工作台（谁在真干活 / 工作证明 / 一键操作；后台挂机进程单独隔离不误导）
  const liveEngines = resolveHudEngines({
    agents: store.agents,
    state: store.state,
    channel: store.channel,
    settings,
  });
  const workingNow = liveEngines.all.filter((e) => e.status === "waiting" || e.status === "working" || e.status === "done");
  const bgIdle = liveEngines.backgroundProcs ?? [];
  const wbCard = el("section", "card");
  const wbHead = el("div", "card-head");
  wbHead.append(
    el("h2", "", workingNow.length ? `实时工作台（${workingNow.length} 个活跃）` : "实时工作台（当前全部空闲）"),
    el("span", "hint", bgIdle.length ? `另有 ${bgIdle.length} 个后台挂机进程（未工作）` : "严格真工作优先判定"),
  );
  wbCard.append(wbHead);
  if (workingNow.length) {
    const wbGrid = el("div", "wb-grid");
    for (const eng of workingNow.slice(0, 6)) {
      const item = el("div", `wb-item st-${eng.status}`);
      const top = el("div", "wb-top");
      const id = el("div", "rank-name");
      id.append(agentAvatar(eng.id, 20), el("b", "", eng.name), el("span", `mh-pill ${eng.status === "waiting" ? "warn" : eng.status === "working" ? "ok" : "live"}`, eng.proof?.stage || statusLabel(eng.status)));
      const focusBtn = el("button", "mh-btn ghost xs", "前置窗口");
      focusBtn.type = "button";
      focusBtn.addEventListener("click", () => api.launchAgent({ client: eng.id, sessionId: eng.latestSession?.id || "", project: eng.latestSession?.project || "", mode: "focus" }));
      top.append(id, focusBtn);
      item.append(top);
      item.append(el("div", "wb-proof", [eng.proof?.summary || "无会话摘要", eng.proof?.sourceLabel, eng.proof?.ageText].filter(Boolean).join(" · ")));
      wbGrid.append(item);
    }
    wbCard.append(wbGrid);
  } else {
    wbCard.append(el("div", "empty-box", bgIdle.length
      ? `当前无 Agent 在生成或等待审批。后台已打开但空闲的进程：${bgIdle.map((e) => e.short).join("、")}。`
      : "当前没有运行中的 Agent 任务，打开任意编码工具开始对话后会实时呈现工作证明。"));
  }
  frag.append(wbCard);

  // 1. 顶部 5 块 KPI 瓦片
  const worst = summaryProviders[0] ?? null;
  const worstM = quotaMetric(worst?.usedPct ?? null, polarity);
  const cost = tokens?.cost?.usd;
  const saved = tokens?.cost?.cacheSavedUsd;
  const health = tokens?.health;
  const waitingTotal = asks.length || sessions.filter((s) => s.pending).length;

  const hasCost = cost != null && (cost > 0 || (tokens?.cost?.priced ?? 0) > 0);
  const kpis = [
    {
      k: "最紧额度",
      v: worst ? worstM.display : "—",
      s: worst ? `${clientMeta(worst.provider).short} · ${worst.window}` : "暂无额度数据",
      cls: worst ? worstM.level : "",
      go: "quotas",
    },
    {
      k: hasCost ? "24h 花费" : "24h 用量",
      v: hasCost ? fmtMoney(cost, settings) : shortNum(tokens?.totals?.total ?? 0),
      s: saved > 0.01
        ? `缓存已省 ${fmtMoney(saved, settings)}`
        : hasCost
          ? `${shortNum(tokens?.totals?.total)} tok`
          : `入 ${shortNum(tokens?.totals?.in)} · 出 ${shortNum(tokens?.totals?.out)}`,
      cls: "",
      blur: hasCost,
      go: "usage",
    },
    {
      k: "工作中会话",
      v: String(running),
      s: `共 ${store.state?.total ?? sessions.length} 个会话`,
      cls: running > 0 ? "ok" : "",
      go: "sessions",
    },
    {
      k: "待你处理",
      v: String(waitingTotal),
      s: waitingTotal > 0 ? "有审批或提问在等你" : "当前无阻塞待办",
      cls: waitingTotal > 0 ? "warn" : "",
      go: "sessions",
    },
    {
      k: "网关健康",
      v: health?.avgTtftMs ? fmtLatency(health.avgTtftMs) : "—",
      s: health?.errorRate != null ? `首字延迟 · 错误率 ${fmtPct(health.errorRate)}` : "暂无延迟采样",
      cls: health?.errorRate > 0.08 ? "bad" : health?.avgTtftMs > 5000 ? "warn" : "",
      go: "usage",
    },
  ];

  const kpiGrid = el("div", "kpi-grid");
  for (const item of kpis) {
    const card = el("button", "kpi " + item.cls);
    card.type = "button";
    const val = el("div", "kpi-v" + (item.blur ? " privacy-blur" : ""), item.v);
    card.append(el("div", "kpi-k", item.k), val, el("div", "kpi-s", item.s));
    card.addEventListener("click", () => actions.navigate(item.go));
    kpiGrid.append(card);
  }
  frag.append(kpiGrid);

  // 2. 智能额度防爆 / 429 限流与备用推荐横幅
  const rec = store.recommendations;
  if (rec?.rateLimited?.length || rec?.atRisk?.length) {
    const limited = rec?.rateLimited ?? [];
    const top = rec?.atRisk?.[0];
    const ban = el("div", "rec-banner");
    const left = el("div", "rec-left");
    left.append(uiIcon("alert", 16));
    const copy = el("span");
    if (limited.length) {
      copy.append(
        el("b", "", `${clientMeta(limited[0].provider).name} 触发 429 限流/爆额`),
        document.createTextNode(top && top.provider !== limited[0].provider ? ` · ${clientMeta(top.provider).short} 仅剩 ${Math.round(top.remainingPct)}%` : ""),
      );
    } else if (top) {
      copy.append(
        el("b", "", `${clientMeta(top.provider).name}（${top.window}）仅剩 ${Math.round(top.remainingPct)}%`),
        document.createTextNode(top.runsOut ? ` · ${top.runsOut}` : ""),
      );
    }
    left.append(copy);
    ban.append(left);

    if (rec.alternatives?.length) {
      const alts = el("div", "rec-alts");
      alts.append(el("span", "muted", "宽裕备用："));
      for (const alt of rec.alternatives.slice(0, 3)) {
        const pill = el("span", "mh-pill ok", `${clientMeta(alt.provider).short} 剩 ${alt.remainingPct}%`);
        alts.append(pill);
      }
      ban.append(alts);
    }
    frag.append(ban);
  }

  // 3. 下方双栏工作台
  const grid = el("div", "two-col");

  // 左栏：待办审批 + 活跃会话
  const colL = el("div");
  colL.style.display = "grid";
  colL.style.gap = "14px";

  const askCardWrap = el("section", "card");
  const cState = channel?.channel;
  const dsh = channel?.dsh;
  const askHead = el("div", "card-head");
  const hookedList = channel?.channels?.hooked ?? [];
  const hookedCount = hookedList.filter((h) => h.installed).length;
  const needHookCount = hookedList.filter((h) => h.detected && !h.installed).length;
  askHead.append(
    el("h2", "", "待你处理"),
    el("span", "hint", asks.length ? `${asks.length} 项待办` : cState?.online ? "实时通道在线" : hookedCount > 0 ? `已接入 ${hookedCount} 路钩子` : "免装引擎直连中"),
  );
  askCardWrap.append(askHead);

  if (asks.length) {
    for (const a of asks) {
      askCardWrap.append(askCard(a, {
        sessions: store.state?.sessions ?? [],
        onAnswered: () => setTimeout(() => actions.refreshChannel(), 600),
        onOpenSession: (id) => actions.openSession(id),
      }));
    }
  } else if (channel && needHookCount > 0 && hookedCount === 0) {
    askCardWrap.append(buildChannelSetupCard(channel.channels, () => actions.refreshChannel()));
  } else {
    askCardWrap.append(el("div", "empty-box", "当前无阻塞审批或提问，所有本地 Agent 正顺畅运行。"));
  }
  colL.append(askCardWrap);

  const sessWrap = el("section", "card");
  const sHead = el("div", "card-head");
  const sMore = el("button", "mh-btn ghost", "全部会话 →");
  sMore.type = "button";
  sMore.addEventListener("click", () => actions.navigate("sessions"));
  sHead.append(el("h2", "", running ? `活跃会话（${running}）` : "最近会话"), sMore);
  sessWrap.append(sHead);

  const previewSessions = sessions.slice(0, 6);
  if (!previewSessions.length) {
    sessWrap.append(el("div", "empty-box", "暂未发现本地会话。打开 Claude Code、Codex 或 DSH 后这里会自动出现。"));
  } else {
    const list = el("div");
    list.style.display = "grid";
    list.style.gap = "2px";
    for (const s of previewSessions) {
      const row = el("div", "s-row");
      row.addEventListener("click", () => actions.openSession(s.id));
      row.append(agentAvatar(s.client, 24));
      const mid = el("div");
      mid.style.minWidth = "0";
      mid.append(el("div", "s-row-title", s.title || s.id));
      const meta = clientMeta(s.client);
      mid.append(el("div", "s-row-sub privacy-blur", [meta.name, s.folder || s.project].filter(Boolean).join(" · ")));
      row.append(mid);
      const end = el("div", "s-row-end");
      if (s.pending) end.append(el("span", "mh-pill warn", "等你"));
      else if (s.state === "running") end.append(equalizer("var(--ok)"), el("span", "mh-pill ok", "工作中"));
      else end.append(el("span", "mh-pill", phaseText(s)));
      row.append(end);
      list.append(row);
    }
    sessWrap.append(list);
  }
  colL.append(sessWrap);

  // 右栏：核心额度健康 + 24h 用量简报
  const colR = el("div");
  colR.style.display = "grid";
  colR.style.gap = "14px";

  const qWrap = el("section", "card");
  const qHead = el("div", "card-head");
  const qMore = el("button", "mh-btn ghost", "全部额度 →");
  qMore.type = "button";
  qMore.addEventListener("click", () => actions.navigate("quotas"));
  qHead.append(el("h2", "", "核心额度健康"), qMore);
  qWrap.append(qHead);

  if (!summaryProviders.length) {
    qWrap.append(el("div", "empty-box", "还没有读取到可计算进度的套餐额度。"));
  } else {
    const qList = el("div", "qwin-list");
    for (const p of summaryProviders.slice(0, 5)) {
      const m = quotaMetric(p.usedPct, polarity);
      const item = el("div", "qwin");
      const top = el("div", "qwin-top");
      const left = el("div", "rank-name");
      left.append(agentAvatar(p.provider, 18), el("span", "", p.name || clientMeta(p.provider).name));
      top.append(left, el("span", "qwin-val " + m.level, m.display));
      item.append(top, linearMeter(m.barPct, m.level));
      const sub = el("div", "qwin-sub");
      sub.append(el("span", "", p.window), el("span", "", p.runsOut || (p.resetsAt ? until(p.resetsAt) : "")));
      item.append(sub);
      qList.append(item);
    }
    qWrap.append(qList);
  }
  colR.append(qWrap);

  // 24h 用量微览
  const uWrap = el("section", "card");
  const uHead = el("div", "card-head");
  const uMore = el("button", "mh-btn ghost", "用量与性能 →");
  uMore.type = "button";
  uMore.addEventListener("click", () => actions.navigate("usage"));
  uHead.append(el("h2", "", "24h 消耗走势"), uMore);
  uWrap.append(uHead);

  const buckets = tokens?.buckets ?? [];
  if (buckets.length) {
    const peak = Math.max(1, ...buckets.map((b) => (b.in ?? 0) + (b.out ?? 0)));
    const bars = el("div", "chart-bars");
    bars.style.height = "84px";
    for (const b of buckets) {
      const col = el("div", "chart-col");
      const hIn = ((b.in ?? 0) / peak) * 100;
      const hOut = ((b.out ?? 0) / peak) * 100;
      if (hIn > 0) { const i = el("i", "c-in"); i.style.height = hIn + "%"; col.append(i); }
      if (hOut > 0) { const i = el("i", "c-out"); i.style.height = hOut + "%"; col.append(i); }
      attachTooltip(col, `${new Date(b.at).toLocaleString()}\n输入 ${shortNum(b.in)} · 输出 ${shortNum(b.out)}`);
      bars.append(col);
    }
    uWrap.append(bars);
    const sum = el("div", "qwin-sub");
    sum.append(
      el("span", "", `输入 ${shortNum(tokens.totals?.in)} · 输出 ${shortNum(tokens.totals?.out)}`),
      el("span", "", tokens.totals?.cacheHitRate != null ? `缓存命中 ${fmtPct(tokens.totals.cacheHitRate)}` : ""),
    );
    uWrap.append(sum);
  } else {
    uWrap.append(el("div", "empty-box", "最近 24 小时暂无 Token 消耗记录。"));
  }
  colL.append(uWrap);

  // 3D 物理交互算力小票（持久化挂载：后台刷新不重建、不断拖拽手感）
  const rHost = ensureReceiptHost();
  mountOrUpdate3DReceipt(rHost, {
    tokens: store.tokens,
    quotas: store.quotas,
    summaryProviders,
    recommendations: store.recommendations,
    sessions,
    settings,
    period: store.tokenPeriod || "24h",
    scope: settings.usageScope || "all",
    theme: settings.receiptTheme || "thermal",
    onChangePeriod: (p) => actions.setPeriod(p),
    onChangeScope: (sc) => actions.setUsageScope(sc),
    onChangeTheme: (th) => actions.updateSettings({ receiptTheme: th }, true),
  });
  colR.append(rHost);

  // 多源情报与官方重置速览（AGY / Codex / Claude / Grok + 日报头条 + OpenRouter 免费模型）
  const iCard = el("section", "card");
  const iHead = el("div", "card-head");
  const iMore = el("button", "mh-btn ghost", "情报雷达 →");
  iMore.type = "button";
  iMore.addEventListener("click", () => actions.navigate("intel"));
  iHead.append(el("h2", "", "多源重置与 AI 情报速览"), iMore);
  iCard.append(iHead);

  if (settings?.intel?.enabled === false) {
    iCard.append(el("div", "empty-box", "多源情报监控已关闭，可在「设置」中开启。"));
  } else {
    const intel = store.intel;
    const resets = intel?.resets?.providers ?? [];
    if (resets.length) {
      const strip = el("div", "ov-intel-strip");
      for (const p of resets) {
        const hasPend = (p.pending?.length ?? 0) > 0;
        const box = el("button", `ov-intel-chip${hasPend ? " is-pending" : ""}`);
        box.type = "button";
        box.addEventListener("click", () => actions.navigate("intel"));
        const cons = p.comparison?.consensus === "agreed"
          ? "一致"
          : p.comparison?.consensus === "ahead"
            ? "领先"
            : p.comparison?.consensus === "single"
              ? "单源"
              : "—";
        const top = el("div", "ov-intel-top");
        top.append(agentAvatar(p.provider, 15), el("b", "", p.short), el("span", `mh-pill ${hasPend ? "warn" : p.comparison?.consensus === "agreed" ? "ok" : ""}`, hasPend ? "待生效预告" : cons));
        const subTxt = hasPend
          ? (p.pending[0].windowText || p.pending[0].title)
          : p.latest?.confirmTime
            ? `上次 ${p.latest.confirmTime}`
            : "暂无记录";
        box.append(top, el("div", "ov-intel-sub", subTxt));
        strip.append(box);
      }
      iCard.append(strip);
    } else {
      iCard.append(el("div", "intel-meta", "正在巡检 AIHOT / Si Reset / OpenRouter / HN / HF 多源情报…"));
    }

    const metaBits = [];
    if (intel?.briefing?.daily?.headline) metaBits.push(`日报头条：${intel.briefing.daily.headline}`);
    if (intel?.deals?.freeCount > 0) metaBits.push(`OpenRouter ${intel.deals.freeCount} 个免费模型可用`);
    if (metaBits.length) {
      iCard.append(el("div", "intel-meta", metaBits.join(" · ")));
    }
  }
  colL.append(iCard);

  grid.append(colL, colR);
  frag.append(grid);
  body.replaceChildren(frag);
}
