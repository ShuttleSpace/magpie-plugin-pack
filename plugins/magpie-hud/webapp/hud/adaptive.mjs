// 多屏幕自适应预算（1280×720 笔记本 / 1920×1080 / 2K-4K 宽屏 / 竖屏）与超多 Agent 滚动条工具。

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 按当前所在屏幕的可用逻辑宽高（availWidth / availHeight）计算各 HUD 形态尺寸上限，
 * 确保小屏/高 DPI 缩放下不超长、不遮挡，大屏下不过长、侧边模式不过高。
 */
export function computeAdaptiveBudget(availW = 1440, availH = 900) {
  const w = Number.isFinite(availW) && availW >= 320 ? availW : 1440;
  const h = Number.isFinite(availH) && availH >= 320 ? availH : 900;
  const tier = w <= 1366 || h <= 768 ? "compact" : w >= 2200 ? "wide" : "standard";

  const dockMaxH = Math.round(clamp(h * 0.58, 280, 480));
  const dockScrollMaxH = Math.max(96, Math.min(200, dockMaxH - 220));

  return {
    tier,
    availW: w,
    availH: h,
    barMaxW: Math.round(clamp(w * 0.54, 420, 720)),
    barExpandedW: Math.round(clamp(w * 0.48, 400, 580)),
    notchMaxW: Math.round(clamp(w * 0.50, 440, 660)),
    dockWidth: 62,
    dockMaxH,
    dockScrollMaxH,
    dockExpandedW: Math.round(clamp(w * 0.32, 360, 440)),
    orbStageSize: tier === "compact" ? 186 : 212,
    orbRadius: tier === "compact" ? 62 : 72,
    orbNodeSize: tier === "compact" ? 28 : 32,
    orbDiscSize: tier === "compact" ? 74 : 84,
    orbExpandedW: Math.round(clamp(w * 0.34, 330, 400)),
    drawerMaxH: Math.round(clamp(h * 0.54, 240, 440)),
    winMaxW: Math.max(320, Math.round(w - 24)),
    winMaxH: Math.max(200, Math.round(h - 24)),
  };
}

/**
 * 为横向（Bar / Notch）或纵向（Dock）Agent 滚动条接入滚轮平移、首尾渐隐遮罩与快捷翻页按钮。
 */
export function wireScrollStrip(scrollEl, { axis = "x", prevBtn = null, nextBtn = null, step = 110 } = {}) {
  if (!scrollEl) return () => {};
  const isX = axis !== "y";

  const sync = () => {
    const pos = isX ? scrollEl.scrollLeft : scrollEl.scrollTop;
    const client = isX ? scrollEl.clientWidth : scrollEl.clientHeight;
    const total = isX ? scrollEl.scrollWidth : scrollEl.scrollHeight;
    const overflow = total > client + 1;
    const canStart = overflow && pos > 2;
    const canEnd = overflow && pos + client < total - 2;
    scrollEl.classList.toggle("can-scroll-start", canStart);
    scrollEl.classList.toggle("can-scroll-end", canEnd);
    if (prevBtn) prevBtn.hidden = !overflow || !canStart;
    if (nextBtn) nextBtn.hidden = !overflow || !canEnd;
  };

  scrollEl.addEventListener("scroll", sync, { passive: true });
  scrollEl.addEventListener("wheel", (ev) => {
    const client = isX ? scrollEl.clientWidth : scrollEl.clientHeight;
    const total = isX ? scrollEl.scrollWidth : scrollEl.scrollHeight;
    if (total <= client + 1) return;
    const delta = isX
      ? (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY)
      : ev.deltaY;
    if (!delta) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (isX) scrollEl.scrollLeft += delta;
    else scrollEl.scrollTop += delta;
  }, { passive: false });

  if (prevBtn) {
    prevBtn.addEventListener("mousedown", (ev) => ev.stopPropagation());
    prevBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      scrollEl.scrollBy(isX ? { left: -step, behavior: "smooth" } : { top: -step, behavior: "smooth" });
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("mousedown", (ev) => ev.stopPropagation());
    nextBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      scrollEl.scrollBy(isX ? { left: step, behavior: "smooth" } : { top: step, behavior: "smooth" });
    });
  }

  requestAnimationFrame(() => requestAnimationFrame(sync));
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => sync());
    ro.observe(scrollEl);
  }
  return sync;
}

function cssPx(el, prop, fallback = 0) {
  try {
    if (typeof getComputedStyle !== "function") return fallback;
    const v = Number.parseFloat(getComputedStyle(el)?.[prop]);
    return Number.isFinite(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function ownWidth(node) {
  if (!node || node.hidden || node.style?.display === "none") return 0;
  const rectW = typeof node.getBoundingClientRect === "function" ? Number(node.getBoundingClientRect()?.width) : 0;
  const offW = Number(node.offsetWidth);
  return Math.max(Number.isFinite(offW) ? offW : 0, Number.isFinite(rectW) ? Math.ceil(rectW) : 0);
}

/**
 * 基于 `.bar-head` 内部各元素的真实固有宽度（而非受窗口宽度拉宽后的容器宽度）计算自适应窗口宽度，
 * 避免 flex 容器反向撑宽并导致窗口宽度只增不减、中间留出大片空白。
 */
export function measureBarNaturalWidth(head, { rootPadX = 12, minW = 240, maxW = 640 } = {}) {
  if (!head) return null;
  const children = Array.from(head.children ?? []).filter((ch) => ch && !ch.hidden && ch.style?.display !== "none");
  if (!children.length) return null;

  const headPadL = cssPx(head, "paddingLeft", 10);
  const headPadR = cssPx(head, "paddingRight", 10);
  const headGap = cssPx(head, "columnGap", cssPx(head, "gap", 7));

  let total = headPadL + headPadR + rootPadX + 4;
  let visibleCount = 0;

  for (const ch of children) {
    const cls = String(ch.className || "");
    let w = 0;
    if (cls.includes("eng-scroll-wrap")) {
      const wrapChildren = Array.from(ch.children ?? []).filter((x) => x && !x.hidden && x.style?.display !== "none");
      const wrapGap = cssPx(ch, "columnGap", cssPx(ch, "gap", 2));
      let wrapVisible = 0;
      for (const wc of wrapChildren) {
        const wcls = String(wc.className || "");
        let ww = 0;
        if (wcls.includes("eng-strip")) {
          const stripChips = Array.from(wc.children ?? []).filter((x) => x && !x.hidden && x.style?.display !== "none");
          const sPadL = cssPx(wc, "paddingLeft", 2);
          const sPadR = cssPx(wc, "paddingRight", 2);
          const sGap = cssPx(wc, "columnGap", cssPx(wc, "gap", 6));
          let sw = sPadL + sPadR;
          let chipCount = 0;
          for (const chip of stripChips) {
            const cw = ownWidth(chip);
            if (cw > 0) {
              sw += cw + (chipCount > 0 ? sGap : 0);
              chipCount++;
            }
          }
          ww = chipCount > 0 ? sw : 0;
        } else {
          ww = ownWidth(wc);
        }
        if (ww > 0) {
          w += ww + (wrapVisible > 0 ? wrapGap : 0);
          wrapVisible++;
        }
      }
    } else {
      w = ownWidth(ch);
    }
    if (w > 0) {
      total += w + (visibleCount > 0 ? headGap : 0);
      visibleCount++;
    }
  }

  if (!visibleCount) return null;
  return Math.round(clamp(total, minW, Math.max(minW, maxW)));
}

function ownHeight(node) {
  if (!node || node.hidden || node.style?.display === "none") return 0;
  const rectH = typeof node.getBoundingClientRect === "function" ? Number(node.getBoundingClientRect()?.height) : 0;
  const offH = Number(node.offsetHeight);
  return Math.max(Number.isFinite(offH) ? offH : 0, Number.isFinite(rectH) ? Math.ceil(rectH) : 0);
}

/**
 * 计算刘海屏双翼（`.notch-bar`）的真实固有宽度，避免被空洞占位或固定 440px 下限撑宽导致太空旷。
 */
export function measureNotchNaturalWidth(wingBar, { rootPadX = 12, minW = 168, maxW = 660 } = {}) {
  if (!wingBar) return null;
  const children = Array.from(wingBar.children ?? []).filter((ch) => ch && !ch.hidden && ch.style?.display !== "none");
  if (!children.length) return null;

  const padL = cssPx(wingBar, "paddingLeft", 8);
  const padR = cssPx(wingBar, "paddingRight", 8);
  const barGap = cssPx(wingBar, "columnGap", cssPx(wingBar, "gap", 6));

  let total = padL + padR + rootPadX + 4;
  let visibleCount = 0;

  for (const ch of children) {
    const cls = String(ch.className || "");
    let w = 0;
    if (cls.includes("notch-wing")) {
      const wingKids = Array.from(ch.children ?? []).filter((x) => x && !x.hidden && x.style?.display !== "none");
      const wingGap = cssPx(ch, "columnGap", cssPx(ch, "gap", 5));
      let wingVis = 0;
      for (const wk of wingKids) {
        const wcls = String(wk.className || "");
        let ww = 0;
        if (wcls.includes("eng-strip")) {
          const chips = Array.from(wk.children ?? []).filter((x) => x && !x.hidden && x.style?.display !== "none");
          const sPadL = cssPx(wk, "paddingLeft", 2);
          const sPadR = cssPx(wk, "paddingRight", 2);
          const sGap = cssPx(wk, "columnGap", cssPx(wk, "gap", 5));
          let sw = sPadL + sPadR;
          let chipCount = 0;
          for (const chip of chips) {
            const cw = ownWidth(chip);
            if (cw > 0) {
              sw += cw + (chipCount > 0 ? sGap : 0);
              chipCount++;
            }
          }
          ww = chipCount > 0 ? sw : 0;
        } else {
          ww = ownWidth(wk);
        }
        if (ww > 0) {
          w += ww + (wingVis > 0 ? wingGap : 0);
          wingVis++;
        }
      }
    } else if (cls.includes("notch-gap")) {
      const inlineW = Number.parseFloat(ch.style?.width);
      w = Number.isFinite(inlineW) && inlineW >= 0 ? inlineW : ownWidth(ch);
    } else {
      w = ownWidth(ch);
    }
    if (w > 0) {
      total += w + (visibleCount > 0 ? barGap : 0);
      visibleCount++;
    }
  }

  if (!visibleCount) return null;
  return Math.round(clamp(total, minW, Math.max(minW, maxW)));
}

/**
 * 计算竖状屏（`.vbar-rail`）收起态的自然高度，随活跃 Agent 数量平滑伸缩。
 */
export function measureVerticalBarNaturalHeight(rail, { rootPadY = 8, minH = 116, maxH = 480 } = {}) {
  if (!rail) return null;
  const children = Array.from(rail.children ?? []).filter((ch) => ch && !ch.hidden && ch.style?.display !== "none");
  if (!children.length) return null;

  const padT = cssPx(rail, "paddingTop", 7);
  const padB = cssPx(rail, "paddingBottom", 7);
  const gap = cssPx(rail, "rowGap", cssPx(rail, "gap", 6));

  let total = padT + padB + rootPadY + 4;
  let visibleCount = 0;
  for (const ch of children) {
    const cls = String(ch.className || "");
    let h = 0;
    if (cls.includes("vbar-strip")) {
      const items = Array.from(ch.children ?? []).filter((x) => x && !x.hidden && x.style?.display !== "none");
      const sGap = cssPx(ch, "rowGap", cssPx(ch, "gap", 5));
      let sh = 0;
      let cnt = 0;
      for (const it of items) {
        const ih = ownHeight(it);
        if (ih > 0) {
          sh += ih + (cnt > 0 ? sGap : 0);
          cnt++;
        }
      }
      h = cnt > 0 ? Math.min(sh + 4, Math.max(88, maxH - 120)) : 0;
    } else {
      h = ownHeight(ch);
    }
    if (h > 0) {
      total += h + (visibleCount > 0 ? gap : 0);
      visibleCount++;
    }
  }

  if (!visibleCount) return null;
  return Math.round(clamp(total, minH, Math.max(minH, maxH)));
}

const carouselRegistry = new Map();

/**
 * 停止并清理指定槽位的自动轮播定时器（切换形态或暂无数据时调用）。
 */
export function stopCarousel(slotId) {
  const slot = carouselRegistry.get(slotId);
  if (!slot) return;
  if (slot.timer) {
    clearTimeout(slot.timer);
    slot.timer = null;
  }
}

/**
 * 为多 Agent 额度 / 重置预告区域挂载自适应轮播监控：
 *   - 按 key 跨数据刷新保持当前页，不因 8s 拉数重置回第 1 项；
 *   - 悬停自动暂停，鼠标滚轮/点击序号手动切换；
 *   - 仅重绘槽位内部 DOM，绝不触发外层全量 render() 与窗口抖动。
 */
export function mountCarousel(slotId, container, items, renderSlide, { intervalMs = 4500, staticMode = false } = {}) {
  if (!container || typeof renderSlide !== "function") return null;
  const list = Array.isArray(items) ? items : [];
  let slot = carouselRegistry.get(slotId);
  if (!slot) {
    slot = { index: 0, lastKey: null, timer: null, hovered: false };
    carouselRegistry.set(slotId, slot);
  }
  if (slot.timer) {
    clearTimeout(slot.timer);
    slot.timer = null;
  }
  if (!list.length) {
    slot.index = 0;
    slot.lastKey = null;
    return null;
  }

  if (slot.lastKey != null) {
    const kept = list.findIndex((it) => (it?.key || it?.provider) === slot.lastKey);
    if (kept >= 0) slot.index = kept;
  }
  slot.index = ((slot.index % list.length) + list.length) % list.length;

  const isStatic = () => staticMode || (typeof document !== "undefined" && document.documentElement?.classList?.contains("static"));
  const isHovered = () => {
    try {
      if (typeof container.matches === "function") return slot.hovered || container.matches(":hover");
    } catch { /* ignore */ }
    return slot.hovered;
  };

  let arm = () => {};
  const paint = (animate) => {
    if (!list.length) return;
    slot.index = ((slot.index % list.length) + list.length) % list.length;
    const item = list[slot.index];
    slot.lastKey = item?.key || item?.provider || null;
    renderSlide(container, item, {
      index: slot.index,
      total: list.length,
      animate: Boolean(animate),
      next: () => {
        if (list.length <= 1) return;
        slot.index = (slot.index + 1) % list.length;
        paint(true);
        arm();
      },
      prev: () => {
        if (list.length <= 1) return;
        slot.index = (slot.index - 1 + list.length) % list.length;
        paint(true);
        arm();
      },
    });
  };

  arm = () => {
    if (slot.timer) {
      clearTimeout(slot.timer);
      slot.timer = null;
    }
    if (list.length <= 1) return;
    slot.timer = setTimeout(() => {
      slot.timer = null;
      if (container.isConnected === false) return;
      const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
      if (!hidden && !isHovered() && !isStatic()) {
        slot.index = (slot.index + 1) % list.length;
        paint(true);
      }
      arm();
    }, intervalMs);
  };

  container.addEventListener("mouseenter", () => {
    slot.hovered = true;
  });
  container.addEventListener("mouseleave", () => {
    slot.hovered = false;
  });
  container.addEventListener("wheel", (ev) => {
    if (list.length <= 1) return;
    const delta = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX;
    if (!delta) return;
    ev.preventDefault();
    ev.stopPropagation();
    slot.index = delta > 0
      ? (slot.index + 1) % list.length
      : (slot.index - 1 + list.length) % list.length;
    paint(true);
    arm();
  }, { passive: false });

  paint(false);
  arm();
  return slot;
}
