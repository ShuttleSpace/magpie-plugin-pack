// 形态 2：刘海屏双翼融合模式（Notch Mode）v8
// 专为刘海屏（及顶部沉浸黑曜石岛用户）打造：
//   - 彻底去 Logo 与多余星环切换键，物理贴顶平切 + 外展圆角
//   - 左翼：多 Engine 圆形状态徽标组（六维手势 + 横向滚轮）
//   - 中区：可调宽物理刘海安全区（单击展开 / 双击切常规屏 / 长按拖窗 / 右键菜单 / 滚轮调透明度）
//   - 右翼：待办提醒 + 极简微环遥测单胶囊（≤ 86px，绝不拥挤） + 单展开键
import { attachTooltip, el, equalizer } from "../shared/components.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip } from "./engine-bar.mjs";
import { bindGestures, buildHudContextMenu } from "./interaction.mjs";
import { buildDraftBanner, buildDrawer, setDrawerTab } from "./mode-bar.mjs";
import { buildMicroTelemetry } from "./telemetry.mjs";

export function renderNotchMode(root, ctx) {
  const {
    state, channel, settings, engines, budget: ctxBudget,
    selectedEngine, expanded, contextMenu, onToggleExpand, onSelectEngine,
    onLaunchEngine, onHoldEngine, onDrag, onSwitchMode, onOpenContextMenu,
    onCloseContextMenu, onOpacityStep, offline,
  } = ctx;

  const budget = ctxBudget ?? computeAdaptiveBudget();
  const notchW = Math.min(
    Math.max(110, budget.notchMaxW - 290),
    Math.max(110, Number(settings?.notchWidth ?? 180)),
  );
  const shell = el("div", `hud-glass notch-shell${expanded ? " is-expanded" : ""}${contextMenu ? " has-ctx-menu" : ""}`);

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

  // ── 左翼：多 Engine 横向滚动排布（绝不挤入刘海区） ──────────
  const leftWing = el("div", "notch-wing left");
  const shown = engines?.shown ?? [];
  if (offline && !state) {
    leftWing.append(el("span", "hud-offline-inline", "连接中…"));
  } else if (shown.length) {
    const leftStrip = el("div", "eng-strip notch-strip");
    for (const eng of shown) {
      leftStrip.append(buildEngineChip(eng, {
        selected: selectedEngine === eng.id,
        size: budget.tier === "compact" ? 24 : 26,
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
    attachTooltip(standby, "当前无活跃 Agent · 点击展开快捷启动");
    leftWing.append(standby);
  }
  wingBar.append(leftWing);

  // ── 中央：物理刘海避让安全区（支持单击展开 / 双击切常规屏 / 右键菜单） ──
  const gap = el("div", "notch-gap");
  gap.style.width = `${notchW}px`;
  attachTooltip(gap, "刘海安全区 · 单击展开 · 双击切常规屏 · 右键菜单 · 滚轮调透明度");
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
  } else if (runningCount > 0) {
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

  const { node: teleNode } = buildMicroTelemetry({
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
  const wingEach = Math.max(150, Math.min(shown.length, 5) * 30 + 28);
  const totalW = Math.min(budget.notchMaxW, Math.max(440, wingEach * 2 + notchW));
  return { w: totalW };
}
