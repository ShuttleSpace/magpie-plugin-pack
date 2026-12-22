// 常规屏侧边竖状形态（Vertical Rail）：
// 当常规屏（bar）拖触屏幕左/右边框时自动平滑变形为纤细竖状屏（44px 宽）；
//   - 贴左向右展开抽屉，贴右向左展开抽屉，永不溢出屏幕；
//   - 每个 Agent 展示高辨识度品牌徽标 + 平台短名 + 鲜明运行/审批状态；
//   - 支持整栏拖拽、滚轮调透明度、双击切刘海屏、右键快捷菜单与微环遥测。
import { attachTooltip, el } from "../shared/components.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip } from "./engine-bar.mjs";
import { bindGestures, buildHudContextMenu } from "./interaction.mjs";
import { buildDraftBanner, buildDrawer, setDrawerTab } from "./mode-bar.mjs";
import { buildMicroTelemetry } from "./telemetry.mjs";

export function isVerticalBar(settings, mode = "bar") {
  if (mode === "notch") return false;
  if (settings?.edgeAutoOrient === false) return false;
  const pos = String(settings?.position || "");
  return pos === "left" || pos === "right";
}

export function renderVerticalBar(root, ctx) {
  const {
    state, channel, settings, engines, budget: ctxBudget,
    selectedEngine, expanded, contextMenu, onToggleExpand, onSelectEngine,
    onLaunchEngine, onHoldEngine, onDrag, onSwitchMode, onOpenContextMenu,
    onCloseContextMenu, onOpacityStep, offline,
  } = ctx;

  const budget = ctxBudget ?? computeAdaptiveBudget();
  const side = settings?.position === "right" ? "right" : "left";
  const hasOverlay = Boolean(expanded || contextMenu || ctx.settingsDraft);
  const shell = el(
    "div",
    `hud-glass vbar-shell side-${side}${hasOverlay ? " is-expanded" : " is-collapsed"}${contextMenu ? " has-ctx-menu" : ""}`,
  );

  stopCarousel("bar-quota");
  stopCarousel("notch-quota");

  const rail = el("div", "vbar-rail");
  bindGestures(rail, {
    ignoreClosest: "button, [role='button'], input, textarea",
    dragThresholdPx: 6,
    holdMs: 320,
    onClick: () => onToggleExpand(),
    onDblClick: () => onSwitchMode("notch"),
    onHoldStart: () => onDrag(),
    onDrag: () => onDrag(),
    onContextMenu: () => onOpenContextMenu?.({ kind: "surface" }),
    onWheel: (ev) => {
      if (ev.target?.closest?.(".vbar-strip")) return;
      ev.preventDefault();
      ev.stopPropagation();
      onOpacityStep?.(ev.deltaY > 0 ? -0.04 : 0.04);
    },
  });

  if (offline && !state) {
    const offDot = el("span", "vbar-offline", "连");
    attachTooltip(offDot, "正在连接本地鹊楼服务…");
    rail.append(offDot);
  } else {
    const strip = el("div", "vbar-strip");
    const shown = engines?.shown ?? [];
    if (shown.length) {
      for (const eng of shown) {
        strip.append(buildEngineChip(eng, {
          selected: selectedEngine === eng.id,
          size: 20,
          vertical: true,
          onSelect: (e) => onSelectEngine(e.id),
          onLaunch: (e) => onLaunchEngine(e),
          onHold: (e) => onHoldEngine?.(e),
          onContextMenu: (e) => onOpenContextMenu?.({ kind: "agent", target: e }),
        }));
      }
    } else {
      const standby = el("button", "vbar-standby");
      standby.type = "button";
      standby.append(el("i", "standby-dot"), el("span", "", "待命"));
      standby.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onToggleExpand(true);
      });
      attachTooltip(standby, "当前无活跃 Agent · 点击展开 · 拖离边框恢复横屏");
      strip.append(standby);
    }
    rail.append(strip);
    wireScrollStrip(strip, { axis: "y", step: 84 });

    const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
    if (asksCount > 0) {
      const askBtn = el("button", "vbar-ask");
      askBtn.type = "button";
      askBtn.append(uiIcon("alert", 11), el("b", "", String(asksCount)));
      askBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onToggleExpand(true);
      });
      attachTooltip(askBtn, `${asksCount} 项审批/提问等你处理`);
      rail.append(askBtn);
    }

    rail.append(el("span", "vbar-sep"));

    const { node: teleNode } = buildMicroTelemetry({
      ...ctx,
      onOpenQuotaTab: () => {
        setDrawerTab("quota");
        onToggleExpand(true);
      },
    }, { compactNotch: true });
    teleNode.classList.add("vbar-tele");
    rail.append(teleNode);

    const expBtn = el("button", "bar-icon-btn vbar-exp-btn");
    expBtn.type = "button";
    const iconName = side === "right"
      ? (expanded ? "chevronRight" : "chevronLeft")
      : (expanded ? "chevronLeft" : "chevronRight");
    expBtn.append(uiIcon(iconName, 13));
    bindGestures(expBtn, {
      stopPropagation: true,
      onClick: () => onToggleExpand(),
      onDblClick: () => onSwitchMode("notch"),
      onContextMenu: () => onOpenContextMenu?.({ kind: "surface" }),
    });
    attachTooltip(expBtn, expanded ? "收起 · 拖离边框恢复横屏" : "展开指挥面板 · 拖离边框恢复横屏");
    rail.append(expBtn);
  }

  shell.append(rail);

  if (hasOverlay) {
    const body = el("div", "vbar-body");
    const draftEl = buildDraftBanner(ctx);
    if (draftEl) body.append(draftEl);
    if (contextMenu) {
      body.append(buildHudContextMenu({
        kind: contextMenu.kind,
        target: contextMenu.target,
        ctx: { ...ctx, mode: "bar" },
        onClose: onCloseContextMenu,
      }));
    }
    if (expanded) {
      body.append(buildDrawer({ ...ctx, mode: "bar" }));
    }
    shell.append(body);
  }

  root.replaceChildren(shell);
  const railW = budget.dockWidth ?? 44;
  const needW = hasOverlay
    ? Math.min(budget.winMaxW ?? 440, Math.max(340, budget.dockExpandedW ?? 372))
    : railW;
  return { w: needW, vertical: true };
}

export function renderDockMode(root, ctx) {
  return renderVerticalBar(root, { ...ctx, mode: "bar" });
}
