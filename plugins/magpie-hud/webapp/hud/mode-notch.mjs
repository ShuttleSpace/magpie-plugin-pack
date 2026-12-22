// 形态 2：刘海屏 / 灵动岛模式（Notch / Dynamic Island Mode）v9.5
// 彻底重构：
//   - 真正内容自适应宽度（0 空旷感）：默认紧凑灵动岛（notchWidth=0），仅物理刘海用户显式配置 >0 时保留避让桥；
//   - 全屏自由移动支持：贴顶呈精致黑曜石顶贴双翼，拖离顶边自动切换全圆角悬浮灵动岛（.is-floating）；
//   - 明确展示每个 Agent 平台徽标 + 短名 + 鲜明状态，右侧收敛极简微环遥测 + 单展开键。
import { attachTooltip, el, equalizer } from "../shared/components.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip } from "./engine-bar.mjs";
import { bindGestures, buildHudContextMenu } from "./interaction.mjs";
import { buildDraftBanner, buildDrawer, setDrawerTab } from "./mode-bar.mjs";
import { buildMicroTelemetry } from "./telemetry.mjs";

export function isNotchFloating(settings) {
  const pos = String(settings?.position || "top-center");
  if (pos === "top-center" || pos === "top-left" || pos === "top-right") return false;
  if (pos === "custom") {
    const y = Number(settings?.y ?? 0);
    return Number.isFinite(y) && y > 4;
  }
  return true;
}

export function renderNotchMode(root, ctx) {
  const {
    state, channel, settings, engines, budget: ctxBudget,
    selectedEngine, expanded, contextMenu, onToggleExpand, onSelectEngine,
    onLaunchEngine, onHoldEngine, onDrag, onSwitchMode, onOpenContextMenu,
    onCloseContextMenu, onOpacityStep, offline,
  } = ctx;

  const budget = ctxBudget ?? computeAdaptiveBudget();
  const floating = isNotchFloating(settings);
  const rawNotchGap = Math.max(0, Number(settings?.notchWidth ?? 0));
  const usePhysicalBridge = !floating && rawNotchGap > 0;
  const notchGapW = usePhysicalBridge
    ? Math.min(Math.max(80, budget.notchMaxW - 240), rawNotchGap)
    : 0;

  const shell = el(
    "div",
    `hud-glass notch-shell${expanded ? " is-expanded" : " is-collapsed"}${floating ? " is-floating" : " is-docked-top"}${usePhysicalBridge ? " has-bridge" : " is-compact-island"}${contextMenu ? " has-ctx-menu" : ""}`,
  );

  stopCarousel("bar-quota");
  stopCarousel("notch-quota");

  const wingBar = el("div", "notch-bar");
  bindGestures(wingBar, {
    ignoreClosest: "button, [role='button'], input, textarea",
    dragThresholdPx: 6,
    holdMs: 320,
    onClick: () => onToggleExpand(),
    onDblClick: () => onSwitchMode("bar"),
    onHoldStart: () => onDrag(),
    onDrag: () => onDrag(),
    onContextMenu: () => onOpenContextMenu?.({ kind: "surface" }),
    onWheel: (ev) => {
      if (ev.target?.closest?.(".eng-strip")) return;
      ev.preventDefault();
      ev.stopPropagation();
      onOpacityStep?.(ev.deltaY > 0 ? -0.04 : 0.04);
    },
  });

  // ── 左翼：高辨识度多 Agent 平台胶囊组（自适应伸缩） ──────────
  const leftWing = el("div", "notch-wing left");
  const shown = engines?.shown ?? [];
  const showLabels = shown.length <= 4;
  const compactChip = shown.length > 3;
  if (offline && !state) {
    leftWing.append(el("span", "hud-offline-inline", "连接中…"));
  } else if (shown.length) {
    const leftStrip = el("div", "eng-strip notch-strip");
    for (const eng of shown) {
      leftStrip.append(buildEngineChip(eng, {
        selected: selectedEngine === eng.id,
        size: showLabels ? 18 : 22,
        showLabel: showLabels,
        compact: compactChip,
        onSelect: (e) => onSelectEngine(e.id),
        onLaunch: (e) => onLaunchEngine(e),
        onHold: (e) => onHoldEngine?.(e),
        onContextMenu: (e) => onOpenContextMenu?.({ kind: "agent", target: e }),
      }));
    }
    leftWing.append(leftStrip);
    wireScrollStrip(leftStrip, { axis: "x", step: 96 });
  } else {
    const standby = el("button", "bar-pill standby compact");
    standby.type = "button";
    standby.append(el("i", "standby-dot"), el("span", "", "待命"));
    standby.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onToggleExpand(true);
    });
    attachTooltip(standby, "当前无活跃 Agent · 点击展开 · 可自由拖至任意位置");
    leftWing.append(standby);
  }
  wingBar.append(leftWing);

  // ── 中区：物理刘海避让桥（按需 >0px）或极细灵动岛分隔线（零空旷） ──
  const gap = el("div", `notch-gap${usePhysicalBridge ? "" : " is-compact"}`);
  if (usePhysicalBridge) {
    gap.style.width = `${notchGapW}px`;
    attachTooltip(gap, "物理刘海避让区 · 单击展开 · 双击切常规屏 · 拖拽自由移动 · 滚轮调透明度");
  } else {
    attachTooltip(gap, "灵动岛控制区 · 单击展开 · 双击切常规屏 · 拖拽自由移动 · 滚轮调透明度");
  }
  wingBar.append(gap);

  // ── 右翼：状态脉冲 + 极简微环遥测 + 展开按钮 ─────────────────
  const rightWing = el("div", "notch-wing right");
  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  const runningCount = (engines?.all ?? []).reduce((acc, e) => acc + (e.runningSessions || 0), 0);

  if (asksCount > 0) {
    const askPill = el("button", "bar-pill warn compact");
    askPill.type = "button";
    askPill.append(uiIcon("alert", 11), el("b", "", String(asksCount)), el("span", "", "待批"));
    askPill.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onToggleExpand(true);
    });
    attachTooltip(askPill, `${asksCount} 项审批/提问等你处理`);
    rightWing.append(askPill);
  } else if (runningCount > 0 && shown.length === 0) {
    const runPill = el("button", "bar-pill live compact");
    runPill.type = "button";
    runPill.append(equalizer("var(--ok)"), el("b", "", String(runningCount)));
    runPill.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onToggleExpand();
    });
    attachTooltip(runPill, `${runningCount} 个会话正在工作`);
    rightWing.append(runPill);
  }

  const { node: teleNode, width: teleW } = buildMicroTelemetry({
    ...ctx,
    onOpenQuotaTab: () => {
      setDrawerTab("quota");
      onToggleExpand(true);
    },
  }, { compactNotch: true });
  rightWing.append(teleNode);

  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  expBtn.append(uiIcon(expanded ? "chevronUp" : "chevronDown", 13));
  bindGestures(expBtn, {
    stopPropagation: true,
    onClick: () => onToggleExpand(),
    onDblClick: () => onSwitchMode("bar"),
    onContextMenu: () => onOpenContextMenu?.({ kind: "surface" }),
  });
  attachTooltip(expBtn, expanded ? "收起 · 双击切常规屏" : "展开指挥卡片 · 双击切常规屏");
  rightWing.append(expBtn);

  wingBar.append(rightWing);
  shell.append(wingBar);

  const draftEl = buildDraftBanner(ctx);
  if (draftEl) {
    shell.append(draftEl);
  }

  if (contextMenu) {
    shell.append(buildHudContextMenu({
      kind: contextMenu.kind,
      target: contextMenu.target,
      ctx: { ...ctx, mode: "notch" },
      onClose: onCloseContextMenu,
    }));
  }

  if (expanded) {
    shell.append(buildDrawer({ ...ctx, mode: "notch" }));
  }

  root.replaceChildren(shell);
  const perChip = showLabels ? (compactChip ? 62 : 78) : 26;
  const leftEst = shown.length ? Math.min(shown.length, 5) * perChip + 8 : 56;
  const rightEst = teleW + 30 + (asksCount > 0 ? 54 : 0);
  const compactW = Math.min(
    budget.notchMaxW,
    Math.max(172, leftEst + rightEst + (usePhysicalBridge ? notchGapW : 16) + 28),
  );
  const totalW = expanded
    ? Math.min(budget.notchMaxW, Math.max(compactW, Math.min(480, budget.notchMaxW)))
    : (contextMenu || draftEl)
      ? Math.max(compactW, 276)
      : compactW;
  return { w: totalW };
}
