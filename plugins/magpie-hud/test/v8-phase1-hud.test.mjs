// v8 Phase 1 专项验收测试：
//   1. 严格双形态收敛（bar 常规屏 / notch 刘海屏）与旧配置平滑迁移（orb/dock/standard -> bar, full -> compact）；
//   2. 彻底去 Logo 与常驻三点抓手；
//   3. 右侧极简微环遥测胶囊（SVG MicroRing + 4 视图滚轮切换 + 单击/双击/长按/右键手势 + ≤96px 紧凑宽度）；
//   4. 六维立体手势引擎（HoverMachine 四态宽限 + bindGestures 拖拽防误触与长按 + 内联毛玻璃右键菜单）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

const { DEFAULTS, HUD_MODES, HUD_TELEMETRY_STYLES, sanitize } = await import("../lib/settings.mjs");
const { createHoverMachine, bindGestures, buildHudContextMenu } = await import("../webapp/hud/interaction.mjs");
const { buildMicroTelemetry, getTelemetryViewIndex, resetTelemetryViewIndex, resolveMicroTelemetryModel, TELEMETRY_VIEWS } = await import("../webapp/hud/telemetry.mjs");
const { renderBarMode } = await import("../webapp/hud/mode-bar.mjs");
const { isNotchFloating, renderNotchMode } = await import("../webapp/hud/mode-notch.mjs");
const { isVerticalBar, renderVerticalBar } = await import("../webapp/hud/mode-dock.mjs");
const { computeAdaptiveBudget, measureNotchNaturalWidth, measureVerticalBarNaturalHeight } = await import("../webapp/hud/adaptive.mjs");
const { clientBadgeText, clientMeta } = await import("../webapp/shared/icons.mjs");

function withMiniDom(fn) {
  return async () => {
    const saved = {
      document: globalThis.document,
      window: globalThis.window,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      getComputedStyle: globalThis.getComputedStyle,
    };

    const makeNode = (tag) => {
      const listeners = new Map();
      const attrs = new Map();
      const classes = new Set();
      const node = {
        tagName: String(tag).toUpperCase(),
        children: [],
        childNodes: [],
        dataset: {},
        style: { setProperty(k, v) { this[k] = v; } },
        parentNode: null,
        hidden: false,
        disabled: false,
        value: "",
        _text: "",
        get className() { return [...classes].join(" "); },
        set className(v) {
          classes.clear();
          for (const c of String(v || "").split(/\s+/).filter(Boolean)) classes.add(c);
        },
        classList: {
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? classes.add(c) : classes.delete(c), f)),
          contains: (c) => classes.has(c),
        },
        get textContent() { return node._text; },
        set textContent(v) { node._text = String(v ?? ""); },
        setAttribute(k, v) {
          attrs.set(k, String(v));
          if (k === "class") node.className = v;
        },
        getAttribute(k) { return attrs.get(k) ?? null; },
        append(...items) {
          for (const it of items) {
            if (it == null || it === false) continue;
            const child = typeof it === "string" ? { tagName: "#TEXT", textContent: it, children: [], childNodes: [] } : it;
            child.parentNode = node;
            node.childNodes.push(child);
            if (child.tagName && child.tagName !== "#TEXT") node.children.push(child);
          }
        },
        replaceChildren(...items) {
          node.children = [];
          node.childNodes = [];
          node.append(...items);
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        dispatch(type, extra = {}) {
          const ev = {
            type,
            button: 0,
            target: node,
            defaultPrevented: false,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() {},
            ...extra,
          };
          for (const fn of listeners.get(type) ?? []) fn(ev);
          return ev;
        },
        click() { return node.dispatch("click"); },
        closest(sel) {
          const want = String(sel).split(",").map((s) => s.trim().toLowerCase());
          let cur = node;
          while (cur) {
            for (const w of want) {
              if (w.startsWith(".") && cur.classList?.contains(w.slice(1))) return cur;
              if (w === cur.tagName?.toLowerCase()) return cur;
              if (w === "[role='button']" && cur.getAttribute?.("role") === "button") return cur;
            }
            cur = cur.parentNode;
          }
          return null;
        },
        querySelector(sel) { return node.querySelectorAll(sel)[0] ?? null; },
        querySelectorAll(sel) {
          const out = [];
          const match = (el) => {
            if (!el || !el.tagName || el.tagName === "#TEXT") return false;
            if (sel.startsWith(".")) return el.classList?.contains(sel.slice(1));
            return el.tagName.toLowerCase() === sel.toLowerCase();
          };
          const walk = (cur) => {
            for (const ch of cur.children ?? []) {
              if (match(ch)) out.push(ch);
              walk(ch);
            }
          };
          walk(node);
          return out;
        },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 26, right: 80, bottom: 26 }),
      };
      return node;
    };

    globalThis.document = {
      documentElement: makeNode("html"),
      body: makeNode("body"),
      createElement: (tag) => makeNode(tag),
      createElementNS: (_ns, tag) => makeNode(tag),
      createTextNode: (t) => ({ tagName: "#TEXT", textContent: String(t), children: [], childNodes: [] }),
    };
    globalThis.window = { innerWidth: 1440, innerHeight: 900, screen: { availWidth: 1440, availHeight: 900 } };
    globalThis.requestAnimationFrame = () => 1;
    globalThis.getComputedStyle = () => ({});

    try {
      await fn({ makeNode });
    } finally {
      resetTelemetryViewIndex();
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    }
  };
}

test("v8 Phase 1 strictly converges HUD modes to bar & notch and migrates legacy settings", () => {
  assert.deepEqual(HUD_MODES, ["bar", "notch"]);
  assert.deepEqual(HUD_TELEMETRY_STYLES, ["minimal", "compact"]);
  assert.equal(DEFAULTS.edgeAutoOrient, true);
  assert.equal(DEFAULTS.notchWidth, 0);

  assert.equal(sanitize({ hudMode: "bar" }).hudMode, "bar");
  assert.equal(sanitize({ hudMode: "standard" }).hudMode, "bar");
  assert.equal(sanitize({ hudMode: "orb" }).hudMode, "bar");
  assert.equal(sanitize({ hudMode: "dock" }).hudMode, "bar");
  assert.equal(sanitize({ hudMode: "notch" }).hudMode, "notch");
  assert.equal(sanitize({ notchWidth: 0 }).notchWidth, 0);
  assert.equal(sanitize({ hudTelemetryStyle: "full" }).hudTelemetryStyle, "compact");
  assert.equal(sanitize({ hudTelemetryStyle: "minimal" }).hudTelemetryStyle, "minimal");

  const modeBarSrc = readFileSync(join(ROOT, "webapp", "hud", "mode-bar.mjs"), "utf8");
  const modeNotchSrc = readFileSync(join(ROOT, "webapp", "hud", "mode-notch.mjs"), "utf8");
  const traySrc = readFileSync(join(ROOT, "desktop-rust", "src", "tray.rs"), "utf8");

  assert.equal(modeBarSrc.includes("bar-brand"), false, "常规屏 HUD 不应包含 Logo");
  assert.equal(modeBarSrc.includes("bar-grip"), false, "常规屏 HUD 移除常驻三点抓手");
  assert.equal(modeBarSrc.includes('uiIcon("orb"'), false, "常规屏 HUD 移除星环切换按钮");
  assert.equal(modeNotchSrc.includes('uiIcon("orb"'), false, "刘海屏 HUD 移除星环切换按钮");
  assert.ok(traySrc.includes("常规屏 / 刘海屏"), "Rust 托盘菜单同步收敛为双形态");
});

test("HoverMachine transitions across 4 states with grace-period cancel and typing lock", async () => {
  const phases = [];
  const hm = createHoverMachine({
    openDelayMs: 20,
    closeDelayMs: 30,
    onChange: (p) => phases.push(p),
  });

  hm.enter();
  assert.equal(hm.phase, "opening");
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(hm.phase, "open");
  assert.equal(hm.open, true);

  // 输入锁开时离开不关闭
  hm.leave({ locked: true });
  assert.equal(hm.phase, "open");

  // 正常离开进入 closing 宽限期，期间划回无缝恢复 open
  hm.leave();
  assert.equal(hm.phase, "closing");
  hm.enter();
  assert.equal(hm.phase, "open");

  // 离开并超过宽限期彻底收起
  hm.leave();
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(hm.phase, "collapsed");
  assert.equal(hm.open, false);
  hm.dispose();
  assert.ok(phases.includes("opening") && phases.includes("closing"));
});

test("bindGestures separates click, dblclick, hold, drag suppression, contextmenu, and wheel", withMiniDom(async ({ makeNode }) => {
  const target = makeNode("div");
  const events = [];
  bindGestures(target, {
    dragThresholdPx: 6,
    holdMs: 25,
    onClick: () => events.push("click"),
    onDblClick: () => events.push("dblclick"),
    onHoldStart: () => events.push("hold-start"),
    onHoldEnd: () => events.push("hold-end"),
    onDrag: () => events.push("drag"),
    onContextMenu: () => events.push("contextmenu"),
    onWheel: () => events.push("wheel"),
  });

  // 1. 单击 + 双击 + 右键 + 滚轮
  target.click();
  target.dispatch("dblclick");
  target.dispatch("contextmenu");
  target.dispatch("wheel", { deltaY: 12 });
  assert.deepEqual(events, ["click", "dblclick", "contextmenu", "wheel"]);

  // 2. 长按触发 hold-start，松手触发 hold-end，且抑制随后误点击
  events.length = 0;
  target.dispatch("mousedown", { screenX: 10, screenY: 10 });
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(target.classList.contains("is-holding"));
  target.dispatch("mouseup");
  assert.equal(target.classList.contains("is-holding"), false);
  target.click(); // 被长按抑制
  assert.deepEqual(events, ["hold-start", "hold-end"]);

  // 3. 拖动超过阈值进入 drag 并抑制误点击
  events.length = 0;
  target.dispatch("mousedown", { screenX: 10, screenY: 10 });
  target.dispatch("mousemove", { screenX: 25, screenY: 10 });
  target.dispatch("mouseup");
  target.click();
  assert.deepEqual(events, ["drag"]);
}));

test("Micro Telemetry Pill stays ultra-compact (<=96px), cycles 4 views on wheel, and supports all gestures", withMiniDom(async () => {
  const future = new Date(Date.now() + 3 * 3600_000).toISOString();
  const baseCtx = {
    settings: { quotaPolarity: "remaining", currency: "USD", hudTelemetryStyle: "compact" },
    tokens: { totals: { total: 2_450_000, in: 2_000_000, out: 450_000, cacheHitRate: 0.68 }, cost: { usd: 1.25 } },
    providers: [{ provider: "claude", name: "Claude", window: "5h", usedPct: 35, resetsAt: future }],
    quotas: { providers: [{ provider: "claude", name: "Claude", windows: [{ name: "5h", percent: 35, resetsAt: future }] }] },
    intelResets: { pendingCount: 0, providers: [] },
  };

  for (let i = 0; i < TELEMETRY_VIEWS.length; i++) {
    const m = resolveMicroTelemetryModel(baseCtx, i);
    assert.equal(m.viewKey, TELEMETRY_VIEWS[i]);
    assert.ok(m.estimatedWidth <= 96, `view ${m.viewKey} width=${m.estimatedWidth} 应 <= 96px`);
    assert.ok(m.mainText.length > 0);
  }

  let openedQuota = 0;
  let refreshed = 0;
  let tempPriv = [];
  let ctxMenus = [];
  const { node, width } = buildMicroTelemetry({
    ...baseCtx,
    onOpenQuotaTab: () => { openedQuota++; },
    onForceRefreshState: () => { refreshed++; },
    onForceRefreshQuotas: () => { refreshed++; },
    onTempPrivacy: (on) => tempPriv.push(on),
    onOpenContextMenu: (spec) => ctxMenus.push(spec.kind),
    onRefresh: () => {},
  });

  assert.ok(width <= 96);
  assert.ok(node.querySelector(".micro-ring"), "必须渲染迷你 SVG 进度环");

  node.click();
  assert.equal(openedQuota, 1);

  node.dispatch("dblclick");
  assert.equal(refreshed, 2);

  node.dispatch("contextmenu");
  assert.deepEqual(ctxMenus, ["telemetry"]);

  const beforeIdx = getTelemetryViewIndex();
  node.dispatch("wheel", { deltaY: 20 });
  assert.equal(getTelemetryViewIndex(), (beforeIdx + 1) % TELEMETRY_VIEWS.length);

  // 紧急预警（已用 92% / 剩余 8%，level=bad）在 smart 视图自动置顶告警
  const urgent = resolveMicroTelemetryModel({
    ...baseCtx,
    providers: [{ provider: "claude", name: "Claude", window: "5h", usedPct: 92, resetsAt: future }],
  }, 0);
  assert.equal(urgent.ringLevel, "bad");
  assert.equal(urgent.mainText, "8%");
}));

test("Bar and Notch modes render inline context menu & strictly 2 mode buttons in drawer", withMiniDom(async ({ makeNode }) => {
  const root = makeNode("div");
  const eng = { id: "claude", name: "Claude Code", short: "Claude", color: "#d97757", status: "working", runningSessions: 1, totalSessions: 3, waitingCount: 0, runningProc: true, pinned: false };
  const ctx = {
    mode: "bar",
    budget: computeAdaptiveBudget(1440, 900),
    settings: { quotaPolarity: "remaining", position: "top-center", opacity: 0.94, hudTelemetryStyle: "compact" },
    state: { total: 1, sessions: [] },
    tokens: { totals: { total: 500_000, in: 400_000, out: 100_000 }, cost: { usd: 0.3 } },
    quotas: { providers: [] },
    providers: [],
    channel: { asks: [] },
    recommendations: { atRisk: [], rateLimited: [], alternatives: [] },
    agents: { agents: [] },
    engines: { all: [eng], shown: [eng], backgroundProcs: [], inactiveInstalled: [] },
    sessions: [],
    expanded: true,
    selectedEngine: null,
    contextMenu: { kind: "agent", target: eng },
    offline: false,
    onToggleExpand: () => {},
    onSelectEngine: () => {},
    onLaunchEngine: () => {},
    onHoldEngine: () => {},
    onTogglePinEngine: () => {},
    onDrag: () => {},
    onSwitchMode: () => {},
    onOpenContextMenu: () => {},
    onCloseContextMenu: () => {},
    onOpenPanel: () => {},
    onOpenSettings: () => {},
    onOpenSession: () => {},
    onRefresh: () => {},
  };

  renderBarMode(root, ctx);
  assert.ok(root.querySelector(".hud-ctx-menu"), "常规屏应渲染内联右键菜单");
  const segBtns = root.querySelectorAll(".hd-seg-btn");
  assert.equal(segBtns.length, 2, "抽屉顶栏形态切换仅保留常规屏与刘海屏 2 项");
  assert.deepEqual(segBtns.map((b) => b.textContent), ["常规屏", "刘海屏"]);

  renderNotchMode(root, { ...ctx, mode: "notch", contextMenu: { kind: "surface" } });
  assert.ok(root.querySelector(".notch-shell"), "刘海屏正常渲染");
  assert.ok(root.querySelector(".hud-ctx-menu"), "刘海屏支持内联右键菜单");
  const menuDirect = buildHudContextMenu({ kind: "telemetry", ctx, onClose: () => {} });
  assert.ok(menuDirect.querySelectorAll(".hud-ctx-item").length >= 4);

  // 紧凑自适应刘海屏（notchWidth=0）收起态宽度随 Agent 数量收缩，绝不撑出 440px 空旷黑条
  const notchCollapsed1 = renderNotchMode(root, {
    ...ctx,
    mode: "notch",
    expanded: false,
    contextMenu: null,
    settings: { ...ctx.settings, notchWidth: 0, position: "top-center" },
  });
  assert.ok(notchCollapsed1.w < 340, `单 Agent 紧凑刘海屏宽度应 < 340px，实际 ${notchCollapsed1.w}`);
  assert.ok(root.querySelector(".notch-shell").classList.contains("is-compact-island"));

  // 刘海屏自由拖离顶部进入悬浮灵动岛态
  assert.equal(isNotchFloating({ position: "top-center" }), false);
  assert.equal(isNotchFloating({ position: "custom", y: 240 }), true);
  assert.equal(isNotchFloating({ position: "bottom-center" }), true);
  renderNotchMode(root, {
    ...ctx,
    mode: "notch",
    expanded: false,
    contextMenu: null,
    settings: { ...ctx.settings, notchWidth: 0, position: "custom", y: 240 },
  });
  assert.ok(root.querySelector(".notch-shell").classList.contains("is-floating"));

  // 常规屏触碰左右边框进入纤细竖状屏（44px 宽，贴右向左展开）
  assert.equal(isVerticalBar({ position: "left", edgeAutoOrient: true }, "bar"), true);
  assert.equal(isVerticalBar({ position: "right", edgeAutoOrient: true }, "bar"), true);
  assert.equal(isVerticalBar({ position: "top-center", edgeAutoOrient: true }, "bar"), false);
  assert.equal(isVerticalBar({ position: "left", edgeAutoOrient: true }, "notch"), false);

  const vHint = renderVerticalBar(root, {
    ...ctx,
    expanded: false,
    contextMenu: null,
    settings: { ...ctx.settings, position: "right", edgeAutoOrient: true },
  });
  assert.equal(vHint.vertical, true);
  assert.ok(vHint.w <= 48, `竖状屏收起宽度应 <= 48px，实际 ${vHint.w}`);
  assert.ok(root.querySelector(".vbar-shell").classList.contains("side-right"));
  assert.ok(root.querySelector(".eng-vlbl"), "竖状屏应展示清晰平台短名");

  // 平台独立图形区分与宽度/高度自适应测算函数
  const glyphs = new Set(["claude", "codex", "deepseek", "gemini", "opencode", "mimocode", "glm", "trae", "windsurf", "cline", "roo", "zed", "vscode"].map((id) => clientMeta(id).glyph));
  assert.equal(glyphs.size, 13, "13 个主流 Agent 平台应全部拥有互不重复的专属矢量图标");
  assert.equal(clientBadgeText("antigravity", 6), "AGY");
  assert.ok(typeof measureNotchNaturalWidth === "function");
  assert.ok(typeof measureVerticalBarNaturalHeight === "function");
}));
