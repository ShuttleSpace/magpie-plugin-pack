// HUD 右侧极简「微环遥测胶囊（Micro Telemetry Pill）」v8
// 借鉴 agent-hud-open UsageRing 迷你同心弧视觉 + 超紧凑单胶囊布局（收起态 ≤ 92px，零臃肿）：
//   - 左侧 16px SVG 迷你进度环：一眼读懂最紧额度健康度与官方重置预告脉冲
//   - 右侧单行极简数值（tabular-nums）：滚轮原地切换「智能 / 24h Token / 最紧额度 / 重置倒计时」
//   - 六维手势：单击直达额度页 · 双击强制刷新 · 长按临时隐私脱敏 · 右键弹遥测快捷菜单 · 滚轮切视图
import { attachTooltip, el, svgEl } from "../shared/components.mjs";
import { ago, clamp, fmtMoney, fmtPct, freshnessInfo, quotaMetric, shortNum, shortUntil, until, upcomingResets } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { bindGestures } from "./interaction.mjs";

export const TELEMETRY_VIEWS = ["smart", "tokens", "quota", "reset"];

let activeViewIndex = 0;

export function getTelemetryViewIndex() {
  return activeViewIndex;
}

export function resetTelemetryViewIndex() {
  activeViewIndex = 0;
}

/**
 * 16px 迷你 SVG 进度环（借鉴 agent-hud-open UsageRing）：
 *   - 精确呈现最紧额度水位与颜色电平（ok / warn / bad / stale / official）
 *   - 支持官方重置预告外圈脉冲点
 */
export function buildMicroRing({ barPct = null, level = "ok", stale = false, hasOfficial = false, size = 16 } = {}) {
  const svg = svgEl("svg", {
    class: `micro-ring lvl-${stale ? "stale" : level}${hasOfficial ? " has-official" : ""}`,
    width: size,
    height: size,
    viewBox: `0 0 ${size} ${size}`,
    "aria-hidden": "true",
  });
  const c = size / 2;
  const strokeW = 2.2;
  const r = c - strokeW;
  const circ = 2 * Math.PI * r;

  svg.append(svgEl("circle", {
    class: "mr-track",
    cx: c,
    cy: c,
    r,
    fill: "none",
    "stroke-width": strokeW,
  }));

  const pct = typeof barPct === "number" && Number.isFinite(barPct) ? clamp(barPct, 0, 100) : null;
  if (pct != null && pct > 0.5) {
    const dash = (circ * pct) / 100;
    svg.append(svgEl("circle", {
      class: `mr-arc lvl-${stale ? "stale" : level}`,
      cx: c,
      cy: c,
      r,
      fill: "none",
      "stroke-width": strokeW,
      "stroke-linecap": "round",
      "stroke-dasharray": `${dash.toFixed(2)} ${circ.toFixed(2)}`,
      transform: `rotate(-90 ${c} ${c})`,
    }));
  } else {
    svg.append(svgEl("circle", {
      class: `mr-center-dot lvl-${hasOfficial ? "official" : (stale ? "stale" : level)}`,
      cx: c,
      cy: c,
      r: 2.3,
    }));
  }

  if (hasOfficial) {
    svg.append(svgEl("circle", {
      class: "mr-official-pip",
      cx: size - 2.6,
      cy: 2.6,
      r: 2.1,
    }));
  }

  return svg;
}

/**
 * 计算右侧微环遥测胶囊的紧凑视图模型（纯函数，便于测试与跨形态复用）。
 */
export function resolveMicroTelemetryModel(ctx, viewIndex = activeViewIndex) {
  const { tokens, quotas, settings, providers = [], intelResets } = ctx;
  const polarity = settings?.quotaPolarity ?? "remaining";
  const minimal = settings?.hudTelemetryStyle === "minimal";
  const hasTokens = tokens?.totals != null;
  const activeIntelResets = settings?.intel?.injectHudCarousel !== false ? intelResets : null;

  const topPersonal = providers[0] ?? null;
  const topM = topPersonal ? quotaMetric(topPersonal.usedPct, polarity) : null;
  const topFr = topPersonal ? freshnessInfo(topPersonal.freshness, topPersonal.readAtMs) : null;
  const isStale = Boolean(topFr?.stale);
  const soonReset = upcomingResets(quotas, 1)[0] ?? null;
  const hasOfficial = (activeIntelResets?.pendingCount ?? 0) > 0;

  const viewKey = TELEMETRY_VIEWS[((viewIndex % TELEMETRY_VIEWS.length) + TELEMETRY_VIEWS.length) % TELEMETRY_VIEWS.length];
  const ringLevel = isStale ? "stale" : (topM?.level || (hasOfficial ? "official" : "ok"));
  const ringPct = topM?.value != null ? topM.barPct : null;

  let mainText = "—";
  let tagText = "";
  let tagCls = "ok";

  if (viewKey === "tokens") {
    mainText = hasTokens ? shortNum(tokens.totals.total) : "0";
    tagText = !minimal ? (tokens?.cost?.usd > 0 ? fmtMoney(tokens.cost.usd, settings) : "24h") : "";
    tagCls = "ok";
  } else if (viewKey === "quota") {
    if (topPersonal && topM?.value != null) {
      mainText = topM.short;
      tagText = !minimal ? (isStale ? "旧" : clientMeta(topPersonal.provider).short.slice(0, 4)) : "";
      tagCls = isStale ? "stale" : topM.level;
    } else {
      mainText = "—";
      tagText = !minimal ? "额度" : "";
      tagCls = "stale";
    }
  } else if (viewKey === "reset") {
    if (hasOfficial) {
      mainText = "公告";
      tagText = !minimal ? `${activeIntelResets.pendingCount}项` : "";
      tagCls = "official";
    } else if (soonReset?.resetsAt) {
      mainText = `↻${shortUntil(soonReset.resetsAt).replace("重置", "")}`;
      tagText = !minimal ? clientMeta(soonReset.provider).short.slice(0, 4) : "";
      tagCls = "official";
    } else {
      mainText = "—";
      tagText = !minimal ? "重置" : "";
      tagCls = "stale";
    }
  } else {
    // smart（默认智能优先）：高危/警告额度 > 官方重置公告 > 24h Token > 最近重置
    const urgentQuota = topPersonal && !isStale && topM?.value != null && (topM.level === "bad" || topM.level === "warn");
    if (urgentQuota) {
      mainText = topM.short;
      tagText = !minimal ? clientMeta(topPersonal.provider).short.slice(0, 3) : "";
      tagCls = topM.level;
    } else if (hasTokens && tokens.totals.total > 0) {
      mainText = shortNum(tokens.totals.total);
      if (!minimal) {
        if (hasOfficial) {
          tagText = "公告";
          tagCls = "official";
        } else if (topPersonal && topM?.value != null) {
          tagText = isStale ? "旧" : topM.short;
          tagCls = isStale ? "stale" : topM.level;
        } else if (soonReset?.resetsAt) {
          tagText = `↻${shortUntil(soonReset.resetsAt).replace("重置", "")}`;
          tagCls = "official";
        }
      }
    } else if (topPersonal && topM?.value != null) {
      mainText = topM.short;
      tagText = !minimal ? (isStale ? "旧" : clientMeta(topPersonal.provider).short.slice(0, 3)) : "";
      tagCls = isStale ? "stale" : topM.level;
    } else if (soonReset?.resetsAt) {
      mainText = `↻${shortUntil(soonReset.resetsAt).replace("重置", "")}`;
      tagText = !minimal ? clientMeta(soonReset.provider).short.slice(0, 3) : "";
      tagCls = "official";
    } else if (hasOfficial) {
      mainText = "公告";
      tagCls = "official";
    }
  }

  const tipLines = [
    hasTokens ? `24h Token: ${shortNum(tokens.totals.total)}（入 ${shortNum(tokens.totals.in)} / 出 ${shortNum(tokens.totals.out)}）` : null,
    tokens?.totals?.cacheHitRate != null ? `缓存命中: ${fmtPct(tokens.totals.cacheHitRate)}` : null,
    tokens?.cost?.usd > 0 ? `折算花费: ${fmtMoney(tokens.cost.usd, settings)}` : null,
    topPersonal ? `最紧额度: ${topPersonal.name || clientMeta(topPersonal.provider).name} ${topM?.display || "—"}${isStale ? `（陈旧 · ${ago(topPersonal.readAtMs)}）` : ""}${topPersonal.resetsAt ? " · " + until(topPersonal.resetsAt) : ""}` : null,
    soonReset?.resetsAt ? `最近重置: ${clientMeta(soonReset.provider).short} ${until(soonReset.resetsAt)}` : null,
    hasOfficial ? `官方重置预告: ${activeIntelResets.pendingCount} 项待生效` : null,
    "单击查额度 · 双击强刷 · 长按临时隐私 · 右键菜单 · 滚轮切指标",
  ].filter(Boolean).join("\n");

  return {
    viewKey,
    minimal,
    mainText,
    tagText,
    tagCls,
    ringPct,
    ringLevel,
    isStale,
    hasOfficial,
    tipLines,
    estimatedWidth: minimal ? 58 : (tagText ? 88 : 66),
  };
}

/**
 * 渲染统一的高工艺「微环遥测胶囊」（常规屏与刘海屏收起态共用）。
 */
export function buildMicroTelemetry(ctx, { compactNotch = false } = {}) {
  const model = resolveMicroTelemetryModel(ctx, activeViewIndex);
  const btn = el("button", `bar-mini-tele${model.minimal ? " is-minimal" : ""}${compactNotch ? " is-notch" : ""} lvl-${model.ringLevel}`);
  btn.type = "button";
  btn.dataset.teleView = model.viewKey;

  btn.append(
    buildMicroRing({
      barPct: model.ringPct,
      level: model.ringLevel,
      stale: model.isStale,
      hasOfficial: model.hasOfficial,
      size: compactNotch ? 15 : 16,
    }),
    el("b", "bmt-val tabular privacy-blur", model.mainText),
  );
  if (model.tagText) {
    btn.append(el("span", `bmt-tag ${model.tagCls}`, model.tagText));
  }

  bindGestures(btn, {
    stopPropagation: true,
    holdMs: 300,
    onClick: () => ctx.onOpenQuotaTab?.(),
    onDblClick: () => {
      ctx.onForceRefreshState?.();
      ctx.onForceRefreshQuotas?.();
    },
    onHoldStart: () => ctx.onTempPrivacy?.(true),
    onHoldEnd: () => ctx.onTempPrivacy?.(false),
    onContextMenu: () => ctx.onOpenContextMenu?.({ kind: "telemetry" }),
    onWheel: (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const step = (ev.deltaY || ev.deltaX || 0) >= 0 ? 1 : TELEMETRY_VIEWS.length - 1;
      activeViewIndex = (activeViewIndex + step) % TELEMETRY_VIEWS.length;
      ctx.onRefresh?.();
    },
  });

  attachTooltip(btn, model.tipLines);
  return { node: btn, width: model.estimatedWidth };
}
