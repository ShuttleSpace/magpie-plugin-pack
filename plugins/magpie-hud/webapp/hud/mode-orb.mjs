// 形态 2：圆形多 Engine 星环悬浮球（Radial Orb Mode）
// 核心升级：打破旧版只能看 2 家额度的限制，将用户启用的 3–8 个 Agent Engine 呈真正几何圆形环绕排布！
//   - 中心圆核：显示实时运行数 / 待办红点 / 最紧额度环与今日花费；
//   - 外围星环：每个已选 Engine 均匀分布在圆周上（工作流光 / 待办脉冲 / 一键筛选 / 双击启动）；
//   - 单击圆核或任一星环节点即刻展开交互审批与会话抽屉。
import { attachTooltip, el, svgEl } from "../shared/components.mjs";
import { clamp, fmtMoney, quotaMetric, shortNum, shortUntil, until, upcomingResets } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { computeAdaptiveBudget } from "./adaptive.mjs";
import { buildEngineChip } from "./engine-bar.mjs";
import { buildDrawer } from "./mode-bar.mjs";

let orbPageOffset = 0;

export function renderOrbMode(root, ctx) {
  const {
    settings, providers, sessions, channel, tokens, quotas, engines, budget: ctxBudget,
    selectedEngine, expanded, onToggleExpand, onSelectEngine,
    onLaunchEngine, onDrag, onOpenPanel, onRefresh,
  } = ctx;
  const budget = ctxBudget ?? computeAdaptiveBudget();
  const polarity = settings?.quotaPolarity ?? "remaining";

  const allShown = engines?.shown ?? [];
  const totalShown = allShown.length;
  const hasMore = totalShown > 8;
  const pageSlot = hasMore ? 7 : 8;
  if (orbPageOffset >= totalShown) orbPageOffset = 0;
  const ringEngines = totalShown <= 8
    ? allShown
    : Array.from({ length: pageSlot }, (_, i) => allShown[(orbPageOffset + i) % totalShown]);
  const hasRing = totalShown > 0;
  // 按屏幕档位自适应外径与芯片尺寸，小屏更精致且不截断流光环
  const STAGE_SIZE = hasRing ? budget.orbStageSize : 112;
  const CENTER = STAGE_SIZE / 2;
  const ORBIT_R = budget.orbRadius;
  const nodeSize = budget.orbNodeSize;
  const S = budget.orbDiscSize;

  const stage = el("div", "orb-stage");
  const orbitWrap = el("div", "orb-orbit-wrap");
  orbitWrap.style.width = `${STAGE_SIZE}px`;
  orbitWrap.style.height = `${STAGE_SIZE}px`;

  // 外围极细轨道光圈
  if (hasRing) {
    const trackSvg = svgEl("svg", {
      class: "orb-orbit-svg",
      viewBox: `0 0 ${STAGE_SIZE} ${STAGE_SIZE}`,
      "aria-hidden": "true",
    });
    trackSvg.append(svgEl("circle", {
      cx: CENTER, cy: CENTER, r: ORBIT_R,
      fill: "none", stroke: "var(--hud-border)", "stroke-width": "1",
      "stroke-dasharray": "3 4", opacity: "0.75",
    }));
    orbitWrap.append(trackSvg);
  }

  // 中心悬浮球核心
  const disc = el("div", "orb-disc");
  disc.setAttribute("role", "button");

  let start = null;
  let dragged = false;
  disc.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0) return;
    start = { x: ev.screenX, y: ev.screenY };
    dragged = false;
  });
  disc.addEventListener("mousemove", (ev) => {
    if (!start || dragged) return;
    if (Math.hypot(ev.screenX - start.x, ev.screenY - start.y) > 4) {
      dragged = true;
      start = null;
      onDrag();
    }
  });
  disc.addEventListener("mouseup", () => {
    if (start && !dragged) onToggleExpand();
    start = null;
  });
  disc.addEventListener("mouseleave", () => { start = null; });
  disc.addEventListener("dblclick", (ev) => { ev.stopPropagation(); onOpenPanel(); });

  // 中心额度进度整环
  const C = S / 2;
  const topQ = providers[0] ?? null;
  const m = quotaMetric(topQ?.usedPct ?? null, polarity);
  const svg = svgEl("svg", { class: "orb-svg", viewBox: `0 0 ${S} ${S}`, "aria-hidden": "true" });
  const r = Math.max(24, C - 6);
  const circ = 2 * Math.PI * r;
  svg.append(svgEl("circle", { cx: C, cy: C, r, fill: "none", stroke: "var(--track)", "stroke-width": "4.5" }));
  if (topQ && m.barPct > 0.5) {
    const col = m.level === "bad" ? "var(--bad)" : m.level === "warn" ? "var(--warn)" : clientMeta(topQ.provider).color;
    svg.append(svgEl("circle", {
      cx: C, cy: C, r, fill: "none", stroke: col, "stroke-width": "4.5", "stroke-linecap": "round",
      "stroke-dasharray": `${(circ * clamp(m.barPct, 0, 100)) / 100} ${circ}`,
      transform: `rotate(-90 ${C} ${C})`,
    }));
  }
  disc.append(svg);

  // 球心数值
  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  const runningCount = (engines?.all ?? []).reduce((acc, e) => acc + (e.runningSessions || 0), 0);

  const centerCol = el("div", "orb-half");
  const soonReset = upcomingResets(quotas, 1)[0] ?? null;
  const subStat = (tokens?.totals?.total > 0)
    ? `${shortNum(tokens.totals.total)} tok`
    : (tokens?.cost?.usd > 0)
      ? fmtMoney(tokens.cost.usd, settings)
      : `${sessions.length} 会话`;
  const resetSub = topQ?.resetsAt
    ? shortUntil(topQ.resetsAt)
    : (soonReset?.resetsAt ? shortUntil(soonReset.resetsAt) : subStat);
  if (asksCount > 0) {
    centerCol.append(
      el("span", "orb-cap warn-txt", "待处理"),
      el("span", "orb-num warn-txt", String(asksCount)),
      el("span", "orb-sub", "点击审批"),
    );
  } else if (runningCount > 0) {
    centerCol.append(
      el("span", "orb-cap ok-txt", "工作中"),
      el("span", "orb-num ok-txt", String(runningCount)),
      el("span", "orb-sub privacy-blur", subStat),
    );
  } else if (topQ) {
    centerCol.append(
      el("span", "orb-cap", clientMeta(topQ.provider).short),
      el("span", "orb-num", m.short),
      el("span", "orb-sub privacy-blur", tokens?.totals?.total > 0 ? subStat : resetSub),
    );
  } else {
    centerCol.append(
      el("span", "orb-cap", tokens?.totals?.total > 0 ? "24h" : "待命"),
      el("span", "orb-num", tokens?.totals?.total > 0 ? shortNum(tokens.totals.total) : String(ringEngines.length)),
      el("span", "orb-sub", tokens?.cost?.usd > 0 ? fmtMoney(tokens.cost.usd, settings) : `${sessions.length} 会话`),
    );
  }
  disc.append(centerCol);

  attachTooltip(disc, [
    `${ringEngines.length} 个活跃 Agent`,
    tokens?.totals?.total > 0 ? `24h Token: ${shortNum(tokens.totals.total)} · ${fmtMoney(tokens?.cost?.usd, settings)}` : null,
    "单击展开 · 按住拖动 · 双击打开指挥台",
    topQ ? `${topQ.name || topQ.provider}: ${m.display}${topQ.resetsAt ? " · " + until(topQ.resetsAt) : ""}` : null,
    soonReset && soonReset.provider !== topQ?.provider ? `最近重置: ${clientMeta(soonReset.provider).short} · ${until(soonReset.resetsAt)}` : null,
  ].filter(Boolean).join("\n"));

  orbitWrap.append(disc);

  // 外围圆形均匀排列的多个 Engine 节点（>8 个时第 8 格为 +N 翻页旋转钮，滚轮也可切换）
  if (hasRing) {
    if (hasMore) {
      orbitWrap.addEventListener("wheel", (ev) => {
        if (!ev.deltaY) return;
        ev.preventDefault();
        ev.stopPropagation();
        orbPageOffset = (orbPageOffset + (ev.deltaY > 0 ? 1 : totalShown - 1)) % totalShown;
        onRefresh?.();
      }, { passive: false });
    }
    const slotCount = ringEngines.length + (hasMore ? 1 : 0);
    ringEngines.forEach((eng, idx) => {
      const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / slotCount;
      const x = CENTER + Math.cos(angle) * ORBIT_R;
      const y = CENTER + Math.sin(angle) * ORBIT_R;
      const node = buildEngineChip(eng, {
        selected: selectedEngine === eng.id,
        size: nodeSize,
        onSelect: (e) => onSelectEngine(e.id),
        onLaunch: (e) => onLaunchEngine(e),
      });
      node.classList.add("orb-node");
      node.style.left = `${x.toFixed(1)}px`;
      node.style.top = `${y.toFixed(1)}px`;
      orbitWrap.append(node);
    });
    if (hasMore) {
      const angle = (-Math.PI / 2) + (ringEngines.length * 2 * Math.PI) / slotCount;
      const x = CENTER + Math.cos(angle) * ORBIT_R;
      const y = CENTER + Math.sin(angle) * ORBIT_R;
      const moreBtn = el("button", "eng-chip orb-node orb-more-btn", `+${totalShown - pageSlot}`);
      moreBtn.type = "button";
      moreBtn.style.setProperty("--eng-size", `${nodeSize}px`);
      moreBtn.style.left = `${x.toFixed(1)}px`;
      moreBtn.style.top = `${y.toFixed(1)}px`;
      attachTooltip(moreBtn, `共 ${totalShown} 个 Agent · 点击或滚轮切换其余 ${totalShown - pageSlot} 个`);
      moreBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        orbPageOffset = (orbPageOffset + pageSlot) % totalShown;
        onRefresh?.();
      });
      orbitWrap.append(moreBtn);
    }
  }

  stage.append(orbitWrap);

  if (expanded) {
    const bubble = el("div", "hud-glass orb-bubble");
    bubble.append(buildDrawer({ ...ctx, mode: "orb" }));
    stage.append(bubble);
  }

  root.replaceChildren(stage);
  return { w: expanded ? budget.orbExpandedW : STAGE_SIZE + 14 };
}
