// HUD 六维立体交互引擎（借鉴 agent-hud-open HoverMachine + Coopanion/dsh-pet 手势分层）
// 支持：单击 / 双击 / 长按（Hold ≥ 320ms）/ 防误触拖拽（> 6px）/ 右键毛玻璃快捷菜单 / 滚轮调节
import { el } from "../shared/components.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";

/**
 * 四态悬停机（collapsed → opening → open → closing），借鉴 agent-hud-open HoverMachine：
 *   - 离开后提供 closeDelayMs（默认 200ms）宽限期，鼠标划回无缝取消收起；
 *   - 支持 typing 锁开保护与主动 collapse 抑制误重开。
 */
export function createHoverMachine({ openDelayMs = 340, closeDelayMs = 200, onChange } = {}) {
  let phase = "collapsed"; // collapsed | opening | open | closing
  let inside = false;
  let timer = null;

  const clear = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const setPhase = (next) => {
    if (phase === next) return;
    phase = next;
    onChange?.(phase);
  };

  return {
    get phase() { return phase; },
    get open() { return phase === "open" || phase === "closing"; },
    enter() {
      inside = true;
      clear();
      if (phase === "open") return;
      if (phase === "closing") {
        setPhase("open");
        return;
      }
      setPhase("opening");
      timer = setTimeout(() => {
        timer = null;
        if (inside) setPhase("open");
      }, openDelayMs);
    },
    leave({ locked = false } = {}) {
      inside = false;
      clear();
      if (locked) return;
      if (phase === "collapsed") return;
      if (phase === "opening") {
        setPhase("collapsed");
        return;
      }
      setPhase("closing");
      timer = setTimeout(() => {
        timer = null;
        if (!inside) setPhase("collapsed");
      }, closeDelayMs);
    },
    forceOpen() {
      clear();
      setPhase("open");
    },
    collapse() {
      inside = false;
      clear();
      setPhase("collapsed");
    },
    dispose() {
      clear();
    },
  };
}

/**
 * 为 HUD 顶栏、Agent 芯片或微环遥测胶囊挂载多维手势：
 *   - 单击：即时响应（同时兼容程序化 `.click()` 调用）
 *   - 双击：隔离独立动作（如切常规/刘海、前置 Agent、强刷遥测）
 *   - 长按（≥ holdMs）：视觉按压回馈 + 专属长按动作（精准拖动 / 临时隐私脱敏 / 聚焦语音指令）
 *   - 拖拽（位移 > dragThresholdPx）：立即进入系统拖窗并抑制松手后的误点击
 *   - 右键：弹出内联毛玻璃上下文菜单
 *   - 滚轮：原地快捷切换指标或平滑调节不透明度
 */
export function bindGestures(node, {
  ignoreClosest = "",
  dragThresholdPx = 6,
  holdMs = 320,
  stopPropagation = false,
  onClick,
  onDblClick,
  onHoldStart,
  onHoldEnd,
  onDrag,
  onContextMenu,
  onWheel,
} = {}) {
  if (!node) return;
  let down = null;
  let dragged = false;
  let held = false;
  let holdTimer = null;
  let suppressClickUntil = 0;

  const ignored = (ev) => Boolean(ignoreClosest && ev.target?.closest?.(ignoreClosest));

  const cancelHold = (notifyEnd = false) => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (held) {
      held = false;
      node.classList?.remove?.("is-holding");
      if (notifyEnd) onHoldEnd?.();
    }
  };

  node.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ignored(ev)) return;
    if (stopPropagation) ev.stopPropagation();
    down = { x: ev.screenX ?? ev.clientX ?? 0, y: ev.screenY ?? ev.clientY ?? 0 };
    dragged = false;
    held = false;
    if (onHoldStart) {
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        holdTimer = null;
        if (!down || dragged) return;
        held = true;
        suppressClickUntil = Date.now() + 450;
        node.classList?.add?.("is-holding");
        onHoldStart(ev);
      }, holdMs);
    }
  });

  node.addEventListener("mousemove", (ev) => {
    if (!down || dragged) return;
    const cx = ev.screenX ?? ev.clientX ?? 0;
    const cy = ev.screenY ?? ev.clientY ?? 0;
    if (Math.hypot(cx - down.x, cy - down.y) >= dragThresholdPx) {
      dragged = true;
      suppressClickUntil = Date.now() + 360;
      cancelHold(true);
      down = null;
      onDrag?.(ev);
    }
  });

  const endPointer = () => {
    down = null;
    cancelHold(true);
  };
  node.addEventListener("mouseup", endPointer);
  node.addEventListener("mouseleave", endPointer);

  if (onClick) {
    node.addEventListener("click", (ev) => {
      if (ignored(ev)) return;
      if (stopPropagation) ev.stopPropagation();
      if (Date.now() < suppressClickUntil) {
        ev.preventDefault();
        return;
      }
      onClick(ev);
    });
  }

  if (onDblClick) {
    node.addEventListener("dblclick", (ev) => {
      if (ignored(ev)) return;
      if (stopPropagation) ev.stopPropagation();
      cancelHold(false);
      onDblClick(ev);
    });
  }

  if (onContextMenu) {
    node.addEventListener("contextmenu", (ev) => {
      if (ignored(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      cancelHold(false);
      onContextMenu(ev);
    });
  }

  if (onWheel) {
    node.addEventListener("wheel", (ev) => {
      if (ignored(ev)) return;
      onWheel(ev);
    }, { passive: false });
  }
}

function menuRow({ label, hint = "", active = false, danger = false, onClick }) {
  const btn = el("button", `hud-ctx-item${active ? " on" : ""}${danger ? " danger" : ""}`);
  btn.type = "button";
  btn.append(el("span", "hud-ctx-lbl", label));
  if (hint) btn.append(el("span", "hud-ctx-hint", hint));
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    onClick?.();
  });
  return btn;
}

/**
 * 构建内联毛玻璃右键菜单（自动融入 HUD 窗口内并触发窗口高度适配，绝不在 52px 矮窗里被截断）。
 *   kind: "surface"（HUD 空白区） | "agent"（单个 Agent 芯片） | "telemetry"（右侧微环遥测）
 */
export function buildHudContextMenu({ kind = "surface", target = null, ctx, onClose }) {
  const s = ctx.settings ?? {};
  const menu = el("div", `hud-ctx-menu kind-${kind}`);
  menu.setAttribute("role", "menu");
  menu.addEventListener("mousedown", (ev) => ev.stopPropagation());
  menu.addEventListener("click", (ev) => ev.stopPropagation());

  const closeAnd = (fn) => () => {
    onClose?.();
    fn?.();
  };

  const head = el("div", "hud-ctx-head");
  const titleText = kind === "agent" && target
    ? `${target.name || clientMeta(target.id).name} · 快捷操作`
    : kind === "telemetry"
      ? "遥测与额度设置"
      : "HUD 快捷控制";
  head.append(el("span", "hud-ctx-title", titleText));
  const closeBtn = el("button", "hud-ctx-close", "×");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "关闭菜单");
  closeBtn.addEventListener("click", () => onClose?.());
  head.append(closeBtn);
  menu.append(head);

  const list = el("div", "hud-ctx-list");

  if (kind === "agent" && target) {
    const agentRule = s.notifications?.byAgent?.[String(target.id || "").toLowerCase()] ?? {};
    const completeMuted = agentRule.taskComplete === false;
    list.append(
      menuRow({
        label: target.runningProc ? "前置窗口 / 恢复会话" : "启动应用",
        hint: "双击",
        onClick: closeAnd(() => ctx.onLaunchEngine?.(target)),
      }),
      menuRow({
        label: "聚焦工作证明与下发指令",
        hint: "单击",
        onClick: closeAnd(() => ctx.onSelectEngine?.(target.id, { focusInput: true })),
      }),
      menuRow({
        label: target.pinned ? "取消钉选常驻 HUD" : "钉选常驻 HUD",
        active: Boolean(target.pinned),
        onClick: closeAnd(() => ctx.onTogglePinEngine?.(target.id)),
      }),
      menuRow({
        label: completeMuted ? "恢复该 Agent 完成提示" : "静音该 Agent 完成提示",
        hint: "保留审批/失败",
        active: completeMuted,
        onClick: closeAnd(() => ctx.onToggleMuteAgentComplete?.(target.id)),
      }),
    );
    if (target.latestSession?.id) {
      list.append(
        menuRow({
          label: "在指挥台查看最新会话",
          onClick: closeAnd(() => ctx.onOpenSession?.(target.latestSession.id)),
        }),
      );
    }
  } else if (kind === "telemetry") {
    const polarity = s.quotaPolarity ?? "remaining";
    const currency = s.currency ?? "USD";
    const teleStyle = s.hudTelemetryStyle === "minimal" ? "minimal" : "compact";
    list.append(
      menuRow({
        label: "立即强制刷新额度与会话",
        hint: "双击",
        onClick: closeAnd(() => {
          ctx.onForceRefreshState?.();
          ctx.onForceRefreshQuotas?.();
        }),
      }),
      menuRow({
        label: polarity === "remaining" ? "切换为「已用」百分比口径" : "切换为「剩余」百分比口径",
        hint: polarity === "remaining" ? "当前:剩余" : "当前:已用",
        onClick: closeAnd(() => ctx.onPatchSettings?.({ quotaPolarity: polarity === "remaining" ? "used" : "remaining" })),
      }),
      menuRow({
        label: currency === "CNY" ? "切换金额单位为 USD ($)" : "切换金额单位为 CNY (¥)",
        hint: currency,
        onClick: closeAnd(() => ctx.onPatchSettings?.({ currency: currency === "CNY" ? "USD" : "CNY" })),
      }),
      menuRow({
        label: teleStyle === "minimal" ? "遥测显示：紧凑微环（含短标）" : "遥测显示：极简微环（仅主值）",
        active: teleStyle === "minimal",
        onClick: closeAnd(() => ctx.onPatchSettings?.({ hudTelemetryStyle: teleStyle === "minimal" ? "compact" : "minimal" })),
      }),
      menuRow({
        label: s.privacyMode ? "关闭隐私脱敏模式" : "开启隐私脱敏模式",
        hint: "长按临时",
        active: Boolean(s.privacyMode),
        onClick: closeAnd(() => ctx.onPatchSettings?.({ privacyMode: !s.privacyMode })),
      }),
    );
  } else {
    const isNotch = ctx.mode === "notch";
    const petFlyOn = s.pet?.freeFlight !== false;
    list.append(
      menuRow({
        label: isNotch ? "切换为常规屏形态" : "切换为刘海屏形态",
        hint: "双击 / M",
        onClick: closeAnd(() => ctx.onSwitchMode?.(isNotch ? "bar" : "notch")),
      }),
      menuRow({
        label: ctx.expanded ? "收起指挥抽屉" : "展开指挥抽屉",
        hint: "单击",
        onClick: closeAnd(() => ctx.onToggleExpand?.()),
      }),
      menuRow({
        label: s.privacyMode ? "关闭隐私脱敏" : "开启隐私脱敏",
        hint: "P",
        active: Boolean(s.privacyMode),
        onClick: closeAnd(() => ctx.onPatchSettings?.({ privacyMode: !s.privacyMode })),
      }),
      menuRow({
        label: petFlyOn ? "小鹊桌宠：切为安静停栖" : "小鹊桌宠：开启自由飞翔",
        active: petFlyOn,
        onClick: closeAnd(() => ctx.onTogglePetFlight?.(!petFlyOn)),
      }),
      menuRow({
        label: "强制重扫会话与额度",
        hint: "R",
        onClick: closeAnd(() => {
          ctx.onForceRefreshState?.();
          ctx.onForceRefreshQuotas?.();
        }),
      }),
      menuRow({
        label: "打开完整指挥台",
        onClick: closeAnd(() => ctx.onOpenPanel?.()),
      }),
      menuRow({
        label: "打开 HUD 设置",
        onClick: closeAnd(() => ctx.onOpenSettings?.()),
      }),
      menuRow({
        label: "暂时隐藏 HUD（托盘可找回）",
        hint: "Esc",
        danger: true,
        onClick: closeAnd(() => ctx.onHideWindow?.()),
      }),
    );
  }

  menu.append(list);

  // 底部微提示（强化六维交互可发现性）
  const foot = el("div", "hud-ctx-foot");
  foot.append(uiIcon("sparkles", 11), el("span", "", "空白区滚轮调透明度 · 遥测滚轮切指标 · 芯片长按快捷指令"));
  menu.append(foot);

  return menu;
}
