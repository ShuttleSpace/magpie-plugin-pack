// 真柔性 3D 物理交互算力小票（零依赖、dt 帧率自适应三段式折曲弹簧物理、跨轮询零打断、双口径全维度账单、热敏/赛博双主题、高清导出与打印）
import { el, svgEl } from "./components.mjs";
import { fmtLatency, fmtMoney, fmtPct, quotaMetric, shortNum } from "./format.mjs";
import { clientMeta } from "./icons.mjs";
import { playSound } from "./sound.mjs";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 组装全维度小票账单数据：
 *  - 双口径（全本机总计 vs Magpie 网关口径，含网关请求数 / TTFT / 错误率对比）
 *  - 全活跃 Engine 消耗与来源（直连 / 混合 / 网关）
 *  - Top 模型消耗、缓存命中与省钱、高峰时段、活跃会话数
 *  - Magpie 供应商健康统计（账号数 · 正常/紧缺/429 爆额）+ 原生直连摘要
 */
export function buildReceiptModel({
  tokens,
  quotas,
  summaryProviders = [],
  recommendations = null,
  sessions = [],
  settings = {},
  period = "24h",
  scope = "all",
  theme = "thermal",
}) {
  const polarity = settings.quotaPolarity ?? "remaining";
  const byClient = tokens?.byClient ?? {};
  const engines = Object.entries(byClient)
    .map(([id, v]) => ({
      id,
      name: clientMeta(id).name || id,
      short: clientMeta(id).short || id,
      in: v.in || 0,
      out: v.out || 0,
      cacheRead: v.cacheRead || 0,
      total: v.total || (v.in || 0) + (v.out || 0),
      cost: v.cost || 0,
      source: v.source || (scope === "gateway" ? "ledger" : tokens?.source || "ledger"),
    }))
    .filter((e) => e.total > 0)
    .sort((a, b) => b.total - a.total);

  const models = (tokens?.byModel ?? [])
    .filter((m) => (m.in || 0) + (m.out || 0) > 0)
    .slice(0, 5)
    .map((m) => ({
      model: String(m.model || "unknown").slice(0, 32),
      total: (m.in || 0) + (m.out || 0),
      cost: m.cost || 0,
    }));

  const provList = Array.isArray(quotas?.providers) ? quotas.providers : [];
  const nativeList = Array.isArray(quotas?.clients) ? quotas.clients : [];
  const totalAccounts = provList.length;
  const worst = summaryProviders[0] ?? null;
  const best = summaryProviders.length > 1 ? summaryProviders[summaryProviders.length - 1] : null;
  const rateLimited = recommendations?.rateLimited ?? [];
  const qSum = recommendations?.summary ?? { tight: 0, warn: 0, ok: 0, limited: rateLimited.length };

  const totalTok = tokens?.totals?.total ?? 0;
  const cacheHit = tokens?.totals?.cacheHitRate ?? null;
  const priced = tokens?.cost?.priced ?? 0;
  const unpriced = tokens?.cost?.unpriced ?? 0;
  const totalUsd = tokens?.cost?.usd ?? null;
  const hasCost = totalUsd != null && (totalUsd > 0 || (priced > 0 && unpriced === 0));
  const savedUsd = tokens?.cost?.cacheSavedUsd ?? 0;

  const sourceLabel =
    scope === "gateway"
      ? "Magpie 网关严格口径"
      : tokens?.source === "hybrid"
        ? "全本机混合（网关+直连去重）"
        : tokens?.source === "transcripts"
          ? "本地多引擎转录口径"
          : "Magpie 网关账簿";

  const dualGw = tokens?.dualScope?.gateway ?? null;
  const dualLocal = tokens?.dualScope?.local ?? null;
  const peak = tokens?.peakHour ?? tokens?.totals?.peakHour ?? null;
  const activeSessCount = Array.isArray(sessions) ? sessions.filter((s) => s.state === "running" || s.pending).length : 0;

  let stamp = "READY TO SHIP";
  if (rateLimited.length > 0) stamp = `${rateLimited.length} RATE LIMITED`;
  else if (cacheHit != null && cacheHit >= 0.65) stamp = `CACHE MASTER ${Math.round(cacheHit * 100)}%`;
  else if (totalTok >= 5_000_000) stamp = "HEAVY BUILDER";
  else if (engines.length >= 3) stamp = `${engines.length} ENGINES SYNC`;

  return {
    period,
    scope,
    theme,
    printedAt: new Date().toLocaleString("zh-CN", { hour12: false }),
    orderNo: "MQ-" + Date.now().toString(36).toUpperCase().slice(-7),
    sourceLabel,
    dualGw,
    dualLocal,
    engines: engines.slice(0, 8),
    models,
    totalAccounts,
    nativeOkCount: nativeList.filter((c) => c.status === "ok").length,
    nativeTotalCount: nativeList.length,
    quotaSummary: qSum,
    rateLimited,
    worst: worst ? { name: clientMeta(worst.provider).short, text: quotaMetric(worst.usedPct, polarity).display } : null,
    best: best ? { name: clientMeta(best.provider).short, text: quotaMetric(best.usedPct, polarity).display } : null,
    peakHour: peak?.at ? { label: new Date(peak.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), total: peak.total } : null,
    activeSessCount,
    totalSessCount: Array.isArray(sessions) ? sessions.length : 0,
    totals: {
      in: tokens?.totals?.in ?? 0,
      out: tokens?.totals?.out ?? 0,
      cacheRead: tokens?.totals?.cacheRead ?? 0,
      total: totalTok,
      cacheHit,
      requests: tokens?.totals?.events ?? 0,
    },
    costText: hasCost ? fmtMoney(totalUsd, settings) : `${shortNum(totalTok)} tok`,
    costDetail: hasCost ? fmtMoney(totalUsd, settings) : "部分模型未定价",
    savedText: savedUsd > 0.005 ? fmtMoney(savedUsd, settings) : null,
    settings,
    stamp,
  };
}

function buildBarcodeSvg(seed, isCyber = false) {
  const svg = svgEl("svg", { class: "rc-barcode", viewBox: "0 0 220 32", "aria-hidden": "true" });
  const fill = isCyber ? "#cbd5e1" : "#1b1f27";
  let x = 6;
  for (let i = 0; i < 42 && x < 214; i++) {
    const code = seed.charCodeAt(i % seed.length) + i * 17;
    const w = (code % 3) + 1;
    if (i % 2 === 0) svg.append(svgEl("rect", { x, y: 2, width: w, height: 24, fill }));
    x += w + ((code % 2) + 1.5);
  }
  return svg;
}

/**
 * 1:1 渲染 2x 高清小票 PNG（完整还原热敏/赛博双主题与全维度数据）。
 */
export function renderReceiptCanvas(model) {
  const isCyber = model.theme === "cyber";
  const scale = 2;
  const W = 368;
  const lineH = 19;
  const rows = [];

  rows.push({ kind: "title", text: "MAGPIE HUD · 鹊楼算力账单" });
  rows.push({ kind: "sub", text: `${model.printedAt}  #${model.orderNo}` });
  rows.push({ kind: "sub", text: `${model.period.toUpperCase()} · ${model.sourceLabel}` });
  rows.push({ kind: "dash" });

  rows.push({ kind: "sec", left: "双口径核对", right: "TOKENS / REQ" });
  rows.push({
    kind: "kv",
    left: model.scope === "gateway" ? "当前: Magpie 网关" : "当前: 全本机混合",
    right: `${shortNum(model.totals.total)} · ${model.totals.requests}次`,
  });
  if (model.dualGw) {
    const gwMeta = [shortNum(model.dualGw.total), `${model.dualGw.events}次`];
    if (model.dualGw.avgTtftMs) gwMeta.push(fmtLatency(model.dualGw.avgTtftMs));
    rows.push({ kind: "kv", left: "对照: Magpie 网关账簿", right: gwMeta.join(" · ") });
  }
  if (model.dualLocal && model.scope !== "gateway") {
    rows.push({ kind: "kv", left: "对照: 本地直连转录", right: `${shortNum(model.dualLocal.total)} · ${model.dualLocal.events}次` });
  }
  rows.push({ kind: "dash" });

  rows.push({ kind: "sec", left: "ENGINE 消耗明细", right: "TOKENS / EST" });
  if (!model.engines.length) {
    rows.push({ kind: "kv", left: "当前口径暂无消耗记录", right: "0" });
  } else {
    for (const e of model.engines) {
      const tag = e.source === "local" ? "直连" : e.source === "hybrid" ? "混合" : "网关";
      rows.push({
        kind: "kv",
        left: `${e.short} (${tag})`,
        right: e.cost > 0 ? `${shortNum(e.total)} · ${fmtMoney(e.cost, model.settings)}` : shortNum(e.total),
      });
    }
  }
  rows.push({ kind: "dash" });

  if (model.models.length) {
    rows.push({ kind: "sec", left: "TOP 模型明细", right: "TOKENS" });
    for (const m of model.models) rows.push({ kind: "kv", left: m.model, right: shortNum(m.total) });
    rows.push({ kind: "dash" });
  }

  rows.push({ kind: "sec", left: "MAGPIE 额度与 429 健康", right: `${model.totalAccounts} 账号` });
  rows.push({
    kind: "kv",
    left: "状态分布",
    right: `正常 ${model.quotaSummary.ok} ·  tight ${model.quotaSummary.tight} · 429 ${model.rateLimited.length}`,
  });
  if (model.rateLimited.length) {
    rows.push({
      kind: "warn",
      left: "429 爆额限流",
      right: model.rateLimited.map((x) => clientMeta(x.provider).short).join(", "),
    });
  }
  if (model.worst) rows.push({ kind: "kv", left: `最紧 · ${model.worst.name}`, right: model.worst.text });
  if (model.best) rows.push({ kind: "kv", left: `备用 · ${model.best.name}`, right: model.best.text });
  if (model.nativeTotalCount) rows.push({ kind: "kv", left: "Agent 原生订阅", right: `${model.nativeOkCount}/${model.nativeTotalCount} 在线` });
  rows.push({ kind: "dash" });

  rows.push({ kind: "kv", left: "输入 / 输出", right: `${shortNum(model.totals.in)} / ${shortNum(model.totals.out)}` });
  if (model.totals.cacheRead > 0) {
    rows.push({
      kind: "kv",
      left: "缓存命中读",
      right: `${shortNum(model.totals.cacheRead)}${model.totals.cacheHit != null ? " (" + fmtPct(model.totals.cacheHit) + ")" : ""}`,
    });
  }
  if (model.peakHour) {
    rows.push({ kind: "kv", left: `高峰时段 ${model.peakHour.label}`, right: shortNum(model.peakHour.total) });
  }
  if (model.savedText) rows.push({ kind: "saved", left: "CACHE SAVED 缓存省钱", right: `- ${model.savedText}` });
  rows.push({ kind: "double" });
  rows.push({ kind: "total", left: `TOTAL (${model.period})`, right: `${shortNum(model.totals.total)} · ${model.costText}` });
  rows.push({ kind: "stamp", text: `[ ${model.stamp} ]` });

  const H = 48 + rows.length * lineH + 74;
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);

  ctx.fillStyle = isCyber ? "#070b14" : "#0f131b";
  ctx.fillRect(0, 0, W, H);

  const px = 14;
  const py = 14;
  const pw = W - 28;
  const ph = H - 28;
  const tooth = 8;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.48)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.moveTo(px, py + 6);
  for (let x = px; x < px + pw; x += tooth) {
    ctx.lineTo(x + tooth / 2, py);
    ctx.lineTo(Math.min(x + tooth, px + pw), py + 6);
  }
  ctx.lineTo(px + pw, py + ph - 6);
  for (let x = px + pw; x > px; x -= tooth) {
    ctx.lineTo(x - tooth / 2, py + ph);
    ctx.lineTo(Math.max(x - tooth, px), py + ph - 6);
  }
  ctx.closePath();
  ctx.fillStyle = isCyber ? "#111827" : "#faf7f0";
  ctx.fill();
  ctx.restore();

  let y = py + 28;
  const leftX = px + 16;
  const rightX = px + pw - 16;

  for (const r of rows) {
    if (r.kind === "title") {
      ctx.font = "700 13.5px 'JetBrains Mono', 'Microsoft YaHei', monospace";
      ctx.fillStyle = isCyber ? "#f8fafc" : "#111827";
      ctx.textAlign = "center";
      ctx.fillText(r.text, W / 2, y);
    } else if (r.kind === "sub") {
      ctx.font = "400 10px 'JetBrains Mono', 'Microsoft YaHei', monospace";
      ctx.fillStyle = isCyber ? "#94a3b8" : "#6b7280";
      ctx.textAlign = "center";
      ctx.fillText(r.text, W / 2, y);
    } else if (r.kind === "dash" || r.kind === "double") {
      ctx.strokeStyle = isCyber ? "#334155" : "#cbd5e1";
      ctx.setLineDash(r.kind === "dash" ? [3, 3] : []);
      ctx.lineWidth = r.kind === "double" ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(leftX, y - 4);
      ctx.lineTo(rightX, y - 4);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (r.kind === "sec") {
      ctx.font = "700 10px 'JetBrains Mono', 'Microsoft YaHei', monospace";
      ctx.fillStyle = isCyber ? "#38bdf8" : "#475569";
      ctx.textAlign = "left";
      ctx.fillText(r.left, leftX, y);
      ctx.textAlign = "right";
      ctx.fillText(r.right, rightX, y);
    } else if (r.kind === "kv" || r.kind === "saved" || r.kind === "warn") {
      ctx.font = "500 11px 'JetBrains Mono', 'Microsoft YaHei', monospace";
      ctx.fillStyle = r.kind === "saved"
        ? (isCyber ? "#34d399" : "#059669")
        : r.kind === "warn"
          ? "#f43f5e"
          : (isCyber ? "#e2e8f0" : "#1f2937");
      ctx.textAlign = "left";
      ctx.fillText(r.left.slice(0, 24), leftX, y);
      ctx.textAlign = "right";
      ctx.fillText(r.right, rightX, y);
    } else if (r.kind === "total") {
      ctx.font = "800 12.5px 'JetBrains Mono', 'Microsoft YaHei', monospace";
      ctx.fillStyle = isCyber ? "#ffffff" : "#0f172a";
      ctx.textAlign = "left";
      ctx.fillText(r.left, leftX, y + 2);
      ctx.textAlign = "right";
      ctx.fillText(r.right, rightX, y + 2);
    } else if (r.kind === "stamp") {
      ctx.font = "700 10.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = isCyber ? "#818cf8" : "#4f46e5";
      ctx.textAlign = "center";
      ctx.fillText(r.text, W / 2, y + 4);
    }
    y += lineH;
  }

  let bx = leftX + 24;
  for (let i = 0; i < 40 && bx < rightX - 24; i++) {
    const code = model.orderNo.charCodeAt(i % model.orderNo.length) + i * 17;
    const bw = (code % 3) + 1;
    if (i % 2 === 0) {
      ctx.fillStyle = isCyber ? "#e2e8f0" : "#111827";
      ctx.fillRect(bx, y + 2, bw, 24);
    }
    bx += bw + ((code % 2) + 1.8);
  }
  ctx.font = "400 9.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = isCyber ? "#94a3b8" : "#64748b";
  ctx.textAlign = "center";
  ctx.fillText("THANK YOU FOR BUILDING WITH MAGPIE", W / 2, y + 40);

  return canvas;
}

function populateSegments(segTop, segMid, segBot, model) {
  const settings = model.settings;
  const isCyber = model.theme === "cyber";

  // ── 上段：票头 + 双口径核对 ─────────────────────────────
  const cTop = el("div", "rc-content");
  cTop.append(
    el("div", "rc-brand", "MAGPIE HUD · 鹊楼账单"),
    el("div", "rc-meta", `${model.printedAt} · #${model.orderNo}`),
    el("div", "rc-meta", `${model.period.toUpperCase()} · ${model.sourceLabel}`),
    el("div", "rc-dash"),
  );
  const dHead = el("div", "rc-row head");
  dHead.append(el("span", "", "双口径核对"), el("span", "", "TOKENS / REQ"));
  cTop.append(dHead);
  const curRow = el("div", "rc-row");
  curRow.append(
    el("span", "rc-k", model.scope === "gateway" ? "当前: Magpie 网关" : "当前: 全本机总计"),
    el("span", "rc-v", `${shortNum(model.totals.total)} · ${model.totals.requests}次`),
  );
  cTop.append(curRow);
  if (model.dualGw) {
    const gwRow = el("div", "rc-row");
    const gwBits = [shortNum(model.dualGw.total), `${model.dualGw.events}次`];
    if (model.dualGw.avgTtftMs) gwBits.push(fmtLatency(model.dualGw.avgTtftMs));
    gwRow.append(el("span", "rc-k", "Magpie 网关账簿"), el("span", "rc-v", gwBits.join(" · ")));
    cTop.append(gwRow);
  }
  if (model.dualLocal && model.scope !== "gateway") {
    const locRow = el("div", "rc-row");
    locRow.append(
      el("span", "rc-k", "本地直连转录"),
      el("span", "rc-v", `${shortNum(model.dualLocal.total)} · ${model.dualLocal.events}次`),
    );
    cTop.append(locRow);
  }
  segTop.replaceChildren(cTop);

  // ── 中段：全 Engine 消耗 + Top 模型 + 缓存命中 ──────────
  const cMid = el("div", "rc-content");
  cMid.append(el("div", "rc-dash"));
  const eHead = el("div", "rc-row head");
  eHead.append(el("span", "", "ENGINE 消耗明细"), el("span", "", "TOKENS / EST"));
  cMid.append(eHead);
  if (!model.engines.length) {
    const r = el("div", "rc-row muted");
    r.append(el("span", "", "当前口径暂无消耗"), el("span", "", "0"));
    cMid.append(r);
  } else {
    for (const e of model.engines) {
      const r = el("div", "rc-row");
      const tag = e.source === "local" ? "直连" : e.source === "hybrid" ? "混合" : "网关";
      const val = e.cost > 0 ? `${shortNum(e.total)} · ${fmtMoney(e.cost, settings)}` : shortNum(e.total);
      r.append(el("span", "rc-k", `${e.short} (${tag})`), el("span", "rc-v privacy-blur", val));
      cMid.append(r);
    }
  }
  if (model.models.length) {
    cMid.append(el("div", "rc-dash"));
    const mHead = el("div", "rc-row head");
    mHead.append(el("span", "", "TOP 模型消耗"), el("span", "", "TOKENS"));
    cMid.append(mHead);
    for (const m of model.models.slice(0, 4)) {
      const r = el("div", "rc-row");
      r.append(el("span", "rc-k", m.model), el("span", "rc-v", shortNum(m.total)));
      cMid.append(r);
    }
  }
  if (model.totals.cacheRead > 0) {
    cMid.append(el("div", "rc-dash"));
    const cr = el("div", "rc-row");
    cr.append(
      el("span", "rc-k", "缓存命中读"),
      el("span", "rc-v", `${shortNum(model.totals.cacheRead)}${model.totals.cacheHit != null ? " · " + fmtPct(model.totals.cacheHit) : ""}`),
    );
    cMid.append(cr);
  }
  segMid.replaceChildren(cMid);

  // ── 下段：Magpie 供应商与 429 健康 + 汇总 + 条码撕纸边 ──
  const cBot = el("div", "rc-content");
  cBot.append(el("div", "rc-dash"));
  const qHead = el("div", "rc-row head");
  qHead.append(el("span", "", "MAGPIE 额度与健康"), el("span", "", `${model.totalAccounts} 账号`));
  cBot.append(qHead);
  const hRow = el("div", "rc-row");
  hRow.append(
    el("span", "rc-k", "健康分布"),
    el("span", "rc-v", `稳 ${model.quotaSummary.ok} · 紧 ${model.quotaSummary.tight} · 429 ${model.rateLimited.length}`),
  );
  cBot.append(hRow);
  if (model.rateLimited.length) {
    const rl = el("div", "rc-row warn");
    rl.append(
      el("span", "rc-k", "429 爆额限流"),
      el("span", "rc-v", model.rateLimited.map((x) => clientMeta(x.provider).short).join(", ")),
    );
    cBot.append(rl);
  }
  if (model.worst) {
    const r = el("div", "rc-row");
    r.append(el("span", "rc-k", `最紧 · ${model.worst.name}`), el("span", "rc-v", model.worst.text));
    cBot.append(r);
  }
  if (model.best) {
    const r = el("div", "rc-row");
    r.append(el("span", "rc-k", `备用 · ${model.best.name}`), el("span", "rc-v", model.best.text));
    cBot.append(r);
  }
  if (model.peakHour || model.totalSessCount > 0) {
    const sr = el("div", "rc-row");
    sr.append(
      el("span", "rc-k", model.peakHour ? `高峰 ${model.peakHour.label}` : "活跃/总会话"),
      el("span", "rc-v", model.peakHour ? `${shortNum(model.peakHour.total)} · ${model.activeSessCount}/${model.totalSessCount} 活` : `${model.activeSessCount}/${model.totalSessCount}`),
    );
    cBot.append(sr);
  }

  cBot.append(el("div", "rc-dash"));
  if (model.savedText) {
    const sv = el("div", "rc-row saved");
    sv.append(el("span", "", "CACHE SAVED"), el("span", "privacy-blur", `- ${model.savedText}`));
    cBot.append(sv);
  }
  const tot = el("div", "rc-row total");
  tot.append(el("span", "", `TOTAL (${model.period})`), el("span", "privacy-blur", `${shortNum(model.totals.total)} · ${model.costText}`));
  cBot.append(tot);

  cBot.append(el("div", "rc-stamp", model.stamp), buildBarcodeSvg(model.orderNo, isCyber));
  cBot.append(el("div", "rc-foot", "DRAG · FLICK · COPY · PRINT"));
  segBot.replaceChildren(cBot);
}

/**
 * 持久化挂载/更新真柔性 3D 物理交互算力小票：
 *   - 支持多段耦合弯曲（上/中/下三段协同形变 + dt 帧率自适应二阶弹簧 + 甩动惯性）
 *   - 后台轮询或 SSE 更新数据时仅原地更新文字 DOM，绝不销毁实例、绝不打断正在进行的拖拽手感！
 */
export function mountOrUpdate3DReceipt(container, props) {
  if (!container) return container;
  let ctrl = container.__rcCtrl;
  const model = buildReceiptModel(props);

  if (!ctrl || !container.contains(ctrl.wrap)) {
    const wrap = el("section", "card receipt-card");
    const head = el("div", "card-head");
    const titleWrap = el("div", "rc-head-left");
    titleWrap.append(el("h2", "", "3D 柔性算力小票"), el("span", "mh-pill live", "真物理可甩动"));

    const ctrls = el("div", "rc-top-ctrls");
    const scopeSeg = el("div", "seg");
    const periodSeg = el("div", "seg");
    const themeBtn = el("button", "mh-btn xs");
    themeBtn.type = "button";
    ctrls.append(scopeSeg, periodSeg, themeBtn);

    head.append(titleWrap, ctrls);
    wrap.append(head);

    const stage = el("div", "rc-stage");
    const slot = el("div", "rc-slot");
    slot.append(el("span", "rc-slot-led"), el("span", "rc-slot-lbl", "MAGPIE THERMAL · DRAG & FLICK"));
    stage.append(slot);

    const paperWrap = el("div", "rc-paper-wrap");
    const paper = el("div", "rc-paper");
    const sheen = el("div", "rc-sheen");
    const segTop = el("div", "rc-seg rc-seg-top");
    const segMid = el("div", "rc-seg rc-seg-mid");
    const segBot = el("div", "rc-seg rc-seg-bot");
    const bodyTop = el("div", "rc-body");
    const bodyMid = el("div", "rc-body");
    const bodyBot = el("div", "rc-body");
    // 独立 body 节点与级联 seg 容器分离，确保原地更新内容时绝不销毁 segMid/segBot
    segBot.append(bodyBot);
    segMid.append(bodyMid, segBot);
    segTop.append(bodyTop, segMid);
    paper.append(sheen, segTop);
    paperWrap.append(paper);
    stage.append(paperWrap);
    wrap.append(stage);

    const acts = el("div", "rc-actions");
    const statusEl = el("span", "rc-status muted");

    const reprintBtn = el("button", "mh-btn ghost xs", "重新出纸");
    reprintBtn.type = "button";
    const copyBtn = el("button", "mh-btn primary xs", "复制为图片");
    copyBtn.type = "button";
    const saveBtn = el("button", "mh-btn xs", "保存 PNG");
    saveBtn.type = "button";
    const printBtn = el("button", "mh-btn xs", "打印小票");
    printBtn.type = "button";

    acts.append(reprintBtn, copyBtn, saveBtn, printBtn);
    wrap.append(acts, statusEl);
    container.replaceChildren(wrap);

    // ── dt 帧率自适应三段柔性弹簧物理引擎（60Hz/120Hz/144Hz 等速顺滑） ──
    const phys = {
      x: 0, y: 0, rx: 0, ry: 0, rz: 0, bend1: 0, bend2: 0,
      vx: 0, vy: 0, vrx: 0, vry: 0, vrz: 0, vb1: 0, vb2: 0,
      tx: 0, ty: 0, trx: 0, try: 0, trz: 0, tb1: 0, tb2: 0,
      dragging: false,
      startX: 0, startY: 0,
      lastX: 0, lastY: 0, lastMoveT: 0,
      relVx: 0, relVy: 0,
      raf: null,
      lastTs: 0,
    };

    const stepPhysics = (ts) => {
      if (!phys.lastTs) phys.lastTs = ts;
      const dt = Math.min(0.033, Math.max(0.004, (ts - phys.lastTs) / 1000));
      phys.lastTs = ts;
      const f = dt * 60; // 归一化至 60fps 基准步长

      const stiffness = phys.dragging ? 0.36 : 0.14;
      const damping = Math.pow(phys.dragging ? 0.68 : 0.84, f);
      const step = 1 - Math.pow(1 - stiffness, f);

      phys.vx = (phys.vx + (phys.tx - phys.x) * step) * damping;
      phys.vy = (phys.vy + (phys.ty - phys.y) * step) * damping;
      phys.vrx = (phys.vrx + (phys.trx - phys.rx) * step) * damping;
      phys.vry = (phys.vry + (phys.try - phys.ry) * step) * damping;
      phys.vrz = (phys.vrz + (phys.trz - phys.rz) * step) * damping;
      // 柔性下段滞后耦合弯曲：水平拖曳带出 S 形扭摆，向下拉扯产生自然折曲
      const targetB1 = phys.dragging ? phys.tb1 : clamp(-phys.vy * 0.65 - phys.vrx * 0.35, -18, 18);
      const targetB2 = phys.dragging ? phys.tb2 : clamp(-phys.vy * 0.9 + phys.vx * 0.25, -24, 24);
      phys.vb1 = (phys.vb1 + (targetB1 - phys.bend1) * step) * Math.pow(0.86, f);
      phys.vb2 = (phys.vb2 + (targetB2 - phys.bend2) * step) * Math.pow(0.84, f);

      phys.x += phys.vx * f;
      phys.y += phys.vy * f;
      phys.rx += phys.vrx * f;
      phys.ry += phys.vry * f;
      phys.rz += phys.vrz * f;
      phys.bend1 += phys.vb1 * f;
      phys.bend2 += phys.vb2 * f;

      const stretch = 1 + Math.max(0, phys.y) * 0.0014;
      paper.style.transform = `translate3d(${phys.x.toFixed(2)}px, ${phys.y.toFixed(2)}px, 0) rotateX(${phys.rx.toFixed(2)}deg) rotateY(${phys.ry.toFixed(2)}deg) rotateZ(${phys.rz.toFixed(2)}deg) scaleY(${stretch.toFixed(4)})`;
      segMid.style.transform = `rotateX(${phys.bend1.toFixed(2)}deg) rotateZ(${(phys.vx * 0.14).toFixed(2)}deg)`;
      segBot.style.transform = `rotateX(${phys.bend2.toFixed(2)}deg) rotateZ(${(phys.vx * 0.22).toFixed(2)}deg)`;
      sheen.style.background = `linear-gradient(${120 + phys.ry * 2.5}deg, rgba(255,255,255,${Math.min(0.42, Math.abs(phys.ry) / 36 + 0.06).toFixed(3)}) 0%, transparent 55%)`;

      const energy =
        Math.abs(phys.vx) + Math.abs(phys.vy) + Math.abs(phys.vrx) + Math.abs(phys.vry) + Math.abs(phys.vrz) +
        Math.abs(phys.vb1) + Math.abs(phys.vb2) +
        Math.abs(phys.tx - phys.x) + Math.abs(phys.ty - phys.y) + Math.abs(phys.bend1) + Math.abs(phys.bend2);

      if ((phys.dragging || energy > 0.05) && paper.isConnected) {
        phys.raf = requestAnimationFrame(stepPhysics);
      } else {
        phys.raf = null;
        phys.lastTs = 0;
      }
    };

    const wake = () => {
      if (!phys.raf) {
        phys.lastTs = 0;
        phys.raf = requestAnimationFrame(stepPhysics);
      }
    };

    paper.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      phys.dragging = true;
      phys.startX = ev.clientX;
      phys.startY = ev.clientY;
      phys.lastX = ev.clientX;
      phys.lastY = ev.clientY;
      phys.lastMoveT = performance.now();
      phys.relVx = 0;
      phys.relVy = 0;
      paper.setPointerCapture?.(ev.pointerId);
      paper.classList.add("grabbing");
      wake();
    });

    paper.addEventListener("pointermove", (ev) => {
      const rect = paper.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const ny = ((ev.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      if (phys.dragging) {
        const now = performance.now();
        const edt = Math.max(4, now - phys.lastMoveT);
        phys.relVx = clamp(((ev.clientX - phys.lastX) / edt) * 14, -22, 22);
        phys.relVy = clamp(((ev.clientY - phys.lastY) / edt) * 14, -22, 22);
        phys.lastX = ev.clientX;
        phys.lastY = ev.clientY;
        phys.lastMoveT = now;

        const dx = ev.clientX - phys.startX;
        const dy = ev.clientY - phys.startY;
        phys.tx = clamp(dx * 0.56, -78, 78);
        phys.ty = clamp(dy * 0.52, -20, 74);
        phys.try = clamp(dx * 0.24, -26, 26);
        phys.trx = clamp(-dy * 0.16, -20, 20);
        phys.trz = clamp(-dx * 0.11, -15, 15);
        phys.tb1 = clamp(-dy * 0.12 + ny * 6, -16, 16);
        phys.tb2 = clamp(-dy * 0.18 + Math.abs(nx) * 8, -22, 22);
      } else {
        phys.try = nx * 12;
        phys.trx = -ny * 9;
        phys.trz = nx * -1.6;
      }
      wake();
    });

    const release = () => {
      if (phys.dragging) {
        phys.dragging = false;
        paper.classList.remove("grabbing");
        // 注入松手惯性速度，让多段纸张自然甩荡回弹
        phys.vx += phys.relVx * 0.85;
        phys.vy += phys.relVy * 0.85;
        phys.vb1 += -phys.relVy * 0.65;
        phys.vb2 += -phys.relVy * 1.1;
      }
      phys.tx = 0;
      phys.ty = 0;
      phys.trx = 0;
      phys.try = 0;
      phys.trz = 0;
      phys.tb1 = 0;
      phys.tb2 = 0;
      wake();
    };
    paper.addEventListener("pointerup", release);
    paper.addEventListener("pointercancel", release);
    paper.addEventListener("pointerleave", () => { if (!phys.dragging) release(); });

    reprintBtn.addEventListener("click", () => {
      const p = ctrl.props;
      playSound("wood", p.settings?.sound);
      paper.classList.remove("printing");
      void paper.offsetWidth;
      paper.classList.add("printing");
      phys.vy = 8;
      phys.vrx = -12;
      phys.vb1 = -10;
      phys.vb2 = 14;
      wake();
      statusEl.textContent = "已重新打印热敏算力账单";
    });

    copyBtn.addEventListener("click", async () => {
      const m = ctrl.model;
      copyBtn.disabled = true;
      statusEl.textContent = "正在生成 2x 高清图片…";
      // canvas 只渲染一次；把 toBlob 的 Promise 直接交给 ClipboardItem，
      // 并在用户手势的同步调用栈里立即发起 clipboard.write()。
      // 若先 await blob 再 write，transient activation 已过期，浏览器会以
      // NotAllowedError 拒绝，这正是「点复制却变成下载」的根因。
      const canvas = renderReceiptCanvas(m);
      try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
          throw new Error("clipboard-unavailable");
        }
        const blobPromise = new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
        statusEl.textContent = "已复制到剪贴板，直接 Ctrl+V 即可分享！";
        playSound("complete", ctrl.props.settings?.sound);
      } catch {
        // 兜底：复用同一张 canvas 直接下载，不重复渲染、不丢图
        const a = document.createElement("a");
        a.download = `magpie-receipt-${m.scope}-${m.period}.png`;
        a.href = canvas.toDataURL("image/png");
        a.click();
        statusEl.textContent = "剪贴板受限，已自动保存高清 PNG 小票";
      } finally {
        copyBtn.disabled = false;
      }
    });

    saveBtn.addEventListener("click", () => {
      const m = ctrl.model;
      const canvas = renderReceiptCanvas(m);
      const a = document.createElement("a");
      a.download = `magpie-receipt-${m.scope}-${m.period}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
      statusEl.textContent = "已保存高清 PNG 小票";
    });

    printBtn.addEventListener("click", () => {
      playSound("wood", ctrl.props.settings?.sound);
      document.body.classList.add("printing-receipt");
      const cleanup = () => document.body.classList.remove("printing-receipt");
      window.addEventListener("afterprint", cleanup, { once: true });
      window.print();
      setTimeout(cleanup, 1500);
    });

    ctrl = { wrap, scopeSeg, periodSeg, themeBtn, paper, segTop, segMid, segBot, bodyTop, bodyMid, bodyBot, props, model };
    container.__rcCtrl = ctrl;
  }

  // ── 原地更新控制栏与票面数据（不重造物理实例，保持拖拽零打断） ──
  ctrl.props = props;
  ctrl.model = model;
  ctrl.paper.classList.toggle("theme-cyber", model.theme === "cyber");

  ctrl.scopeSeg.replaceChildren();
  for (const [val, lbl] of [["all", "全本机"], ["gateway", "Magpie 网关"]]) {
    const b = el("button", model.scope === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => ctrl.props.onChangeScope?.(val));
    ctrl.scopeSeg.append(b);
  }

  ctrl.periodSeg.replaceChildren();
  for (const p of ["24h", "7d", "30d"]) {
    const b = el("button", model.period === p ? "on" : "", p);
    b.type = "button";
    b.addEventListener("click", () => ctrl.props.onChangePeriod?.(p));
    ctrl.periodSeg.append(b);
  }

  ctrl.themeBtn.textContent = model.theme === "cyber" ? "赛博黑" : "热敏纸";
  ctrl.themeBtn.onclick = () => ctrl.props.onChangeTheme?.(model.theme === "cyber" ? "thermal" : "cyber");

  populateSegments(ctrl.bodyTop, ctrl.bodyMid, ctrl.bodyBot, model);
  return ctrl.wrap;
}

export function build3DReceiptWidget(props) {
  const host = el("div", "rc-host");
  mountOrUpdate3DReceipt(host, props);
  return host;
}
