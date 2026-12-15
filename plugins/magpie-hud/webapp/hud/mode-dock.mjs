// 形态 3：侧边停靠多 Engine 竖条（Dock Mode）——贴左/贴右边缘的极简多引擎竖列。
import { attachTooltip, el, linearMeter } from "../shared/components.mjs";
import { buildResetCarouselItems, fmtMoney, fmtPct, quotaMetric, shortNum, shortUntil, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, mountCarousel, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip } from "./engine-bar.mjs";
import { buildDrawer } from "./mode-bar.mjs";

export function renderDockMode(root, ctx) {
  const {
    settings, channel, tokens, quotas, providers, engines, budget: ctxBudget, selectedEngine, expanded,
    onToggleExpand, onSelectEngine, onLaunchEngine, onDrag, onSwitchMode,
  } = ctx;
  const budget = ctxBudget ?? computeAdaptiveBudget();

  if (expanded) {
    const shell = el("div", "hud-glass dock-expanded");
    const head = el("div", "dock-exp-head");
    head.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0 || ev.target.closest("button")) return;
      onDrag();
    });
    const title = el("div", "dock-exp-title");
    const grip = el("div", "bar-grip");
    grip.setAttribute("aria-hidden", "true");
    grip.append(el("i"), el("i"), el("i"));
    const workingCount = (engines?.all ?? []).filter((e) => e.status === "working").length;
    const summaryText = workingCount > 0
      ? `${workingCount} 个工作中`
      : tokens?.totals?.total > 0
        ? `24h ${shortNum(tokens.totals.total)}`
        : "实时工作台";
    title.append(grip, el("span", "", summaryText));
    head.append(title);

    const acts = el("div", "hd-foot-acts");
    const orbBtn = el("button", "bar-icon-btn");
    orbBtn.type = "button";
    orbBtn.append(uiIcon("orb", 14));
    orbBtn.addEventListener("click", () => onSwitchMode("orb"));
    attachTooltip(orbBtn, "切换圆形星环");

    const closeBtn = el("button", "bar-icon-btn");
    closeBtn.type = "button";
    closeBtn.append(uiIcon("chevronUp", 14));
    closeBtn.addEventListener("click", () => onToggleExpand(false));
    attachTooltip(closeBtn, "收起为侧边竖条");

    acts.append(orbBtn, closeBtn);
    head.append(acts);
    shell.append(head, buildDrawer({ ...ctx, mode: "dock" }));
    root.replaceChildren(shell);
    return { w: budget.dockExpandedW };
  }

  // 收起态：76–84px 竖向全功能胶囊（与横版 1:1 信息对齐，超多 Agent 时可滚轮上下滚动）
  const shell = el("div", "hud-glass dock-shell");
  const strip = el("div", "dock-strip");
  strip.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ev.target.closest("button, [role='button']")) return;
    onDrag();
  });
  strip.addEventListener("dblclick", (ev) => {
    if (ev.target.closest("button, [role='button']")) return;
    onToggleExpand();
  });

  const grip = el("div", "dock-grip");
  grip.setAttribute("aria-hidden", "true");
  grip.append(el("i"), el("i"), el("i"));
  attachTooltip(grip, "按住拖动侧边停靠，双击展开");
  strip.append(grip);

  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  if (asksCount > 0) {
    const warn = el("button", "bar-pill warn compact", String(asksCount));
    warn.type = "button";
    warn.addEventListener("click", () => onToggleExpand(true));
    attachTooltip(warn, `${asksCount} 项待办，点击处理`);
    strip.append(warn);
  }

  const shown = engines?.shown ?? [];
  const showLabels = shown.length <= 4 && budget.tier !== "compact";
  const upBtn = el("button", "dock-scroll-btn prev", "▲");
  upBtn.type = "button";
  upBtn.hidden = true;
  upBtn.setAttribute("aria-label", "向上滚动 Agent");

  const engScroll = el("div", "dock-eng-scroll");
  if (shown.length) {
    const chipSz = budget.tier === "compact" ? 26 : 30;
    for (const eng of shown) {
      const item = el("div", "dock-eng-item");
      item.append(buildEngineChip(eng, {
        selected: selectedEngine === eng.id,
        size: chipSz,
        onSelect: (e) => onSelectEngine(e.id),
        onLaunch: (e) => onLaunchEngine(e),
      }));
      if (showLabels) {
        const lbl = el("button", `dock-eng-lbl${selectedEngine === eng.id ? " selected" : ""}`, eng.short);
        lbl.type = "button";
        lbl.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectEngine(eng.id);
        });
        lbl.addEventListener("dblclick", (ev) => {
          ev.stopPropagation();
          onLaunchEngine(eng);
        });
        item.append(lbl);
      }
      engScroll.append(item);
    }
  } else {
    const standby = el("button", "bar-pill standby compact", "待命");
    standby.type = "button";
    standby.addEventListener("click", () => onToggleExpand(true));
    engScroll.append(standby);
  }

  const downBtn = el("button", "dock-scroll-btn next", "▼");
  downBtn.type = "button";
  downBtn.hidden = true;
  downBtn.setAttribute("aria-label", "向下滚动 Agent");

  strip.append(upBtn, engScroll, downBtn);
  wireScrollStrip(engScroll, { axis: "y", prevBtn: upBtn, nextBtn: downBtn, step: 84 });

  strip.append(el("span", "dock-sep"));

  // 24h Token + 折算花费 + 缓存命中（与横版 .bar-tok 信息对齐）
  if (tokens?.totals != null) {
    const tokBtn = el("button", "dock-tok");
    tokBtn.type = "button";
    tokBtn.addEventListener("click", () => onToggleExpand(true));
    const tokTop = el("div", "dt-top");
    tokTop.append(
      el("span", "dt-lbl", "24h"),
      el("b", "dt-val tabular privacy-blur", shortNum(tokens.totals.total)),
    );
    const subParts = [];
    if (tokens.cost?.usd > 0) subParts.push(fmtMoney(tokens.cost.usd, settings));
    if (tokens.totals.cacheHitRate != null) subParts.push(`缓${Math.round(tokens.totals.cacheHitRate * 100)}%`);
    const tokSub = el("div", "dt-sub privacy-blur", subParts.join(" · ") || `${shortNum(tokens.totals.in)}↑`);
    tokBtn.append(tokTop, tokSub);
    attachTooltip(tokBtn, [
      `24h Token: ${shortNum(tokens.totals.total)} (入 ${shortNum(tokens.totals.in)} / 出 ${shortNum(tokens.totals.out)})`,
      tokens.totals.cacheHitRate != null ? `缓存命中: ${fmtPct(tokens.totals.cacheHitRate)}` : null,
      tokens.cost?.usd > 0 ? `折算花费: ${fmtMoney(tokens.cost.usd, settings)}` : null,
      "点击展开查看完整计量",
    ].filter(Boolean).join("\n"));
    strip.append(tokBtn);
  } else {
    const fallbackCost = el("div", "dock-stat privacy-blur", fmtMoney(tokens?.cost?.usd, settings));
    attachTooltip(fallbackCost, "24h 折算花费");
    strip.append(fallbackCost);
  }

  // 核心额度 / 重置预告自适应轮播卡（厂商短名 + 剩余% + 迷你进度条 + 倒计时 + 页码）
  const polarity = settings?.quotaPolarity ?? "remaining";
  const activeIntelResets = settings?.intel?.injectHudCarousel !== false ? ctx.intelResets : null;
  const carouselItems = buildResetCarouselItems(providers, quotas, { limit: 12, intelResets: activeIntelResets });
  if (carouselItems.length > 0) {
    const qSlot = el("div", "dock-quota-slot");
    mountCarousel("dock-quota", qSlot, carouselItems, (box, item, { index, total, animate, next }) => {
      const m = item.isOfficialAlert ? null : quotaMetric(item.usedPct, polarity);
      const pMeta = clientMeta(item.provider);
      const clsLevel = item.isOfficialAlert ? "official" : (m?.level || "off");
      const qPill = el("button", `dock-quota ${clsLevel}${animate ? " bq-tick-in" : ""}`);
      qPill.type = "button";
      qPill.addEventListener("click", () => onToggleExpand(true));

      qPill.append(el("span", "dock-q-name", pMeta.short));
      if (item.isOfficialAlert) {
        qPill.append(el("span", "bq-official-tag", item.badge || "公告"));
        qPill.append(el("span", "dock-q-reset is-official", item.windowText || "即将重置"));
      } else {
        const valText = m?.value != null
          ? m.short
          : (item.resetsAt ? shortUntil(item.resetsAt).replace("重置", "") : (item.runsOut || "—"));
        qPill.append(el("span", `dock-q-val ${m?.level || "off"}`, valText));
        if (m?.value != null) qPill.append(linearMeter(m.barPct, m.level));
        const resetTxt = item.resetsAt
          ? `↻ ${shortUntil(item.resetsAt).replace("重置", "")}`
          : (item.runsOut || item.window || "");
        if (resetTxt) qPill.append(el("span", "dock-q-reset", resetTxt));
      }

      if (total > 1) {
        const pager = el("span", "bq-pager", `${index + 1}/${total}`);
        pager.setAttribute("role", "button");
        pager.addEventListener("click", (ev) => {
          ev.stopPropagation();
          next();
        });
        qPill.append(pager);
      }

      const others = total > 1
        ? carouselItems
            .filter((it) => it.key !== item.key)
            .slice(0, 3)
            .map((it) => `${clientMeta(it.provider).short}: ${it.isOfficialAlert ? (it.badge || "公告") : (it.resetsAt ? shortUntil(it.resetsAt) : (it.runsOut || "额度"))}`)
            .join(" · ")
        : "";
      attachTooltip(qPill, [
        item.isOfficialAlert ? `${item.name || pMeta.name} · 全网官方公告（非个人实时额度）` : `${item.name || pMeta.name} · ${item.window}`,
        item.isOfficialAlert ? item.windowText : (m?.value != null ? m.display : null),
        item.isOfficialAlert && item.quote ? item.quote : (!item.isOfficialAlert && item.resetsAt ? `重置: ${until(item.resetsAt)}` : (item.runsOut || null)),
        others ? `轮播队列: ${others}` : null,
        total > 1 ? "悬停暂停 · 滚轮/点序号切换 · 点击展开" : "点击展开详情",
      ].filter(Boolean).join("\n"));
      box.replaceChildren(qPill);
    }, { intervalMs: 4500 });
    strip.append(qSlot);
  } else {
    stopCarousel("dock-quota");
  }

  // 底栏快捷操作组：圆形星环切换 + 朝向屏内侧的展开箭头
  const acts = el("div", "dock-acts");
  const orbBtn = el("button", "bar-icon-btn");
  orbBtn.type = "button";
  orbBtn.append(uiIcon("orb", 13));
  orbBtn.addEventListener("click", () => onSwitchMode("orb"));
  attachTooltip(orbBtn, "切换圆形多 Engine 星环");

  const expIcon = settings?.position === "right"
    ? "chevronLeft"
    : settings?.position === "left"
      ? "chevronRight"
      : "chevronDown";
  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  expBtn.append(uiIcon(expIcon, 13));
  expBtn.addEventListener("click", () => onToggleExpand(true));
  attachTooltip(expBtn, "展开详情");

  acts.append(orbBtn, expBtn);
  strip.append(acts);

  shell.append(strip);
  root.replaceChildren(shell);
  return { w: budget.dockWidth };
}
