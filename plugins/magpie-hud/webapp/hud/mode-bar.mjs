// 形态 1：标准屏灵动药丸（Bar Mode）+ 全局共享高工艺展开抽屉（Bar / Notch / Orb / Dock 复用）。
// 升级亮点：
//   - 收起态直接呈现用户可控的多 Engine 圆形徽标列（带实时工作流光、待办脉冲与一键切入）
//   - 展开抽屉支持单 Engine 聚焦栏、实时权限审批/问答快回、一键前置/启动目标 Agent 应用或恢复 CLI 会话
import { api } from "../shared/api.mjs";
import { agentAvatar, askCard, attachTooltip, el, equalizer, linearMeter } from "../shared/components.mjs";
import { ago, buildResetCarouselItems, fmtMoney, fmtPct, freshnessInfo, phaseText, quotaMetric, shortNum, shortUntil, until, upcomingResets } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, mountCarousel, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip, STATUS_LEGEND, statusLabel } from "./engine-bar.mjs";

export function buildDrawer(ctx) {
  const {
    state, tokens, quotas, channel, settings, recommendations, providers, sessions, engines, intelResets,
    selectedEngine, onSelectEngine, onLaunchEngine, onLaunchSession,
    onSwitchMode, onOpenPanel, onOpenIntel, onOpenSession, onAnswered,
  } = ctx;
  const polarity = settings?.quotaPolarity ?? "remaining";
  const drawer = el("div", "hud-drawer");

  // 诚实状态横幅：服务失联展示缓存数据时明确提示并给一键重连
  if (ctx.offline && state) {
    const stale = el("div", "hd-stale-banner");
    stale.append(el("span", "", "本地服务短暂失联，当前显示最近缓存快照"));
    const retryBtn = el("button", "mh-btn xs", "立即重连");
    retryBtn.type = "button";
    retryBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ctx.onForcePoll?.();
    });
    stale.append(retryBtn);
    drawer.append(stale);
  }

  // 0. 单 Engine 聚焦栏（点击某个 Engine 徽标后展示 + 内联快捷下发指令闭环）
  const activeEng = selectedEngine ? (engines?.all ?? []).find((e) => e.id === selectedEngine) : null;
  if (activeEng) {
    const spotWrap = el("div", "hd-spotlight-wrap");
    const spot = el("div", "hd-spotlight");
    spot.style.setProperty("--eng-color", activeEng.color);
    const left = el("div", "hd-spot-left");
    left.append(agentAvatar(activeEng.id, 26));
    const info = el("div", "hd-spot-info");
    const proof = activeEng.proof;
    info.append(
      el("div", "hd-spot-name", activeEng.name),
      el("div", "hd-spot-sub", [proof?.stage || statusLabel(activeEng.status), proof?.sourceLabel, proof?.ageText].filter(Boolean).join(" · ")),
    );
    if (proof?.summary) {
      info.append(el("div", "hd-proof", proof.summary));
    }
    left.append(info);

    const acts = el("div", "hd-spot-acts");
    const openApp = el("button", "mh-btn primary xs", activeEng.runningProc ? "切到窗口" : "打开应用");
    openApp.type = "button";
    openApp.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onLaunchEngine?.(activeEng);
    });
    const clearBtn = el("button", "mh-btn ghost xs", "全部");
    clearBtn.type = "button";
    clearBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onSelectEngine?.(null);
    });
    acts.append(openApp, clearBtn);
    spot.append(left, acts);
    spotWrap.append(spot);

    // 支持快捷下发指令的客户端直接提供桌面内联输入框，无需切去完整面板
    const promptableClients = new Set(["dsh", "claude", "codex", "opencode", "mimocode", "gemini", "qwen"]);
    if (promptableClients.has(activeEng.id)) {
      const pRow = el("div", "hd-quick-prompt");
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "hd-quick-input";
      inp.placeholder = activeEng.latestSession
        ? `向 ${activeEng.short} 当前会话下发指令… (Enter 发送)`
        : `向 ${activeEng.short} 发起新指令… (Enter 启动)`;
      inp.addEventListener("mousedown", (ev) => ev.stopPropagation());
      const sendBtn = el("button", "mh-btn primary xs", "发送");
      sendBtn.type = "button";
      const statusLine = el("div", "hd-quick-status");
      statusLine.hidden = true;

      const doSend = async () => {
        const text = inp.value.trim();
        if (!text) return;
        inp.disabled = true;
        sendBtn.disabled = true;
        const targetSid = activeEng.latestSession?.id || "";
        const res = targetSid
          ? await api.send({ to: targetSid, text })
          : await api.prompt(`${activeEng.id}:new`, text);
        inp.disabled = false;
        sendBtn.disabled = false;
        if (res?.ok !== false && !res?.error && res?.state !== "refused") {
          inp.value = "";
          statusLine.textContent = `✓ 已投递给 ${activeEng.short}（${res?.state || "queued"}）`;
          statusLine.style.color = "var(--ok)";
          statusLine.hidden = false;
        } else {
          statusLine.textContent = `发送失败：${res?.reason || res?.error || "当前会话不可达"}`;
          statusLine.style.color = "var(--bad)";
          statusLine.hidden = false;
        }
      };

      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && !ev.shiftKey) {
          ev.preventDefault();
          ev.stopPropagation();
          doSend();
        }
      });
      sendBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        doSend();
      });
      pRow.append(inp, sendBtn);
      spotWrap.append(pRow, statusLine);
    }

    drawer.append(spotWrap);
  }

  // 1. 待你处理（最高优先级：实时审批与问答卡片，支持批准/拒绝/快速回复 + 打开目标 Agent）
  const allAsks = (channel?.asks ?? []).filter((a) => !a.answered);
  const asks = activeEng
    ? allAsks.filter((a) => String(a.sessionId || "").startsWith(activeEng.id + ":") || a.host === activeEng.id)
    : allAsks;
  if (asks.length) {
    const sec = el("section", "hd-sec");
    const head = el("div", "hd-head");
    head.append(el("h2", "", "待你处理"), el("span", "", `${asks.length} 项`));
    sec.append(head);
    for (const a of asks) {
      sec.append(askCard(a, {
        sessions: state?.sessions ?? [],
        compact: true,
        onAnswered,
        onOpenSession,
      }));
    }
    drawer.append(sec);
  }

  // 2. 智能防爆 / 429 限流与备用渠道提醒
  const atRisk = recommendations?.atRisk ?? [];
  const limited = recommendations?.rateLimited ?? [];
  if ((limited.length || atRisk.length) && !activeEng) {
    const alert = el("div", "hd-alert");
    alert.append(uiIcon("alert", 14));
    const txt = el("div");
    const msg = el("span");
    if (limited.length) {
      msg.append(el("b", "", `${clientMeta(limited[0].provider).short} 已触发 429 限流/爆额`));
      const alt = recommendations?.alternatives?.[0];
      if (alt) {
        msg.append(document.createTextNode(" · 建议切至 "));
        msg.append(el("span", "hd-alt", `${clientMeta(alt.provider).short}（剩 ${alt.remainingPct}%）`));
      }
    } else {
      const top = atRisk[0];
      const alt = recommendations?.alternatives?.[0];
      const pName = clientMeta(top.provider).short;
      msg.append(el("b", "", `${pName} · ${top.window} 仅剩 ${Math.round(top.remainingPct)}%`));
      if (alt) {
        msg.append(document.createTextNode("，可切至 "));
        msg.append(el("span", "hd-alt", `${clientMeta(alt.provider).short}（剩 ${alt.remainingPct}%）`));
      }
    }
    txt.append(msg);
    alert.append(txt);
    drawer.append(alert);
  }

  // 3. 活跃与最近会话（每行支持一键打开目标 Agent / 跳转会话详情）
  const scoped = activeEng
    ? sessions.filter((s) => (s.client === "deepseek" ? "dsh" : s.client) === activeEng.id)
    : sessions;
  const running = scoped.filter((s) => s.state === "running" || s.pending);
  const shown = (running.length ? running : scoped).slice(0, 6);
  const sSec = el("section", "hd-sec");
  const sHead = el("div", "hd-head");
  sHead.append(
    el("h2", "", activeEng ? `${activeEng.short} 会话` : (running.length ? "活跃会话" : "最近会话")),
    el("span", "", running.length ? `${running.length} 个进行中` : `共 ${activeEng ? scoped.length : (state?.total ?? sessions.length)} 个`),
  );
  sSec.append(sHead);
  const ul = el("ul", "hd-list");
  if (!shown.length) {
    const empty = el("li", "hd-empty-row");
    empty.append(el("span", "hd-ssub", activeEng ? `${activeEng.name} 暂无本地会话记录` : "暂无活跃会话"));
    if (activeEng) {
      const goBtn = el("button", "hd-link", `启动 ${activeEng.short}`);
      goBtn.type = "button";
      goBtn.addEventListener("click", () => onLaunchEngine?.(activeEng));
      empty.append(goBtn);
    }
    ul.append(empty);
  } else {
    for (const s of shown) {
      const li = el("li", "hd-srow");
      li.addEventListener("click", () => onOpenSession(s.id));
      li.append(agentAvatar(s.client, 22));
      const mid = el("div");
      mid.style.minWidth = "0";
      mid.append(el("div", "hd-stitle", s.title || s.id));
      const meta = clientMeta(s.client);
      const srcMap = { events: "事件流", tap: "实时流", transcript: "转录", registry: "签到", mtime: "文件脉冲", none: "静态" };
      const srcTag = srcMap[s.source?.kind] || "本地";
      const subBits = [meta.short, srcTag];
      if (s.folder || s.project) subBits.push(s.folder || s.project);
      mid.append(el("div", "hd-ssub", subBits.join(" · ")));
      li.append(mid);

      const right = el("div", "hd-sright");
      if (s.pending) {
        right.append(el("span", "mh-pill warn", "等你"));
      } else if (s.state === "running") {
        right.append(equalizer("var(--ok)"), el("span", "", "工作中"));
      } else {
        const ts = s.evidence?.mtimeMs || s.recent?.lastWriteMs || s.mtimeMs;
        right.append(el("span", "", ts ? ago(ts) : phaseText(s)));
      }
      // 一键打开/前置目标 Agent 窗口或恢复终端会话
      const jumpBtn = el("button", "hd-jump-btn");
      jumpBtn.type = "button";
      jumpBtn.append(uiIcon("external", 11));
      attachTooltip(jumpBtn, `打开/前置 ${meta.name}`);
      jumpBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onLaunchSession?.(s);
      });
      right.append(jumpBtn);
      li.append(right);
      ul.append(li);
    }
  }
  sSec.append(ul);
  drawer.append(sSec);

  // 3.5 状态颜色图例（一目了然区分 5 种状态点）
  const leg = el("div", "hd-legend");
  for (const item of STATUS_LEGEND) {
    const row = el("span", "hd-leg-item");
    const dot = el("i", `hd-leg-dot${item.hollow ? " hollow" : ""}`);
    dot.style.setProperty("--leg-color", item.color);
    row.append(dot, el("span", "", item.label));
    leg.append(row);
  }
  drawer.append(leg);

  // 4. 24h Token 计量看板（输入 / 输出 / 缓存命中 / 折算花费）
  if (tokens?.totals) {
    const tSec = el("section", "hd-sec");
    const tHead = el("div", "hd-head");
    const scopeLbl = (tokens.scope || settings?.usageScope) === "gateway" ? "网关账簿" : "本地+网关";
    const costTxt = fmtMoney(tokens?.cost?.usd, settings);
    tHead.append(el("h2", "", "Token 计量"), el("span", "privacy-blur", `24h ${scopeLbl} · ${costTxt}`));
    tSec.append(tHead);

    const tGrid = el("div", "hd-tok-grid");
    const cells = [
      ["24h 总计", shortNum(tokens.totals.total)],
      ["输入", shortNum(tokens.totals.in)],
      ["输出", shortNum(tokens.totals.out)],
      ["缓存命中", tokens.totals.cacheHitRate != null ? fmtPct(tokens.totals.cacheHitRate) : shortNum(tokens.totals.cacheRead)],
    ];
    for (const [lbl, val] of cells) {
      const cell = el("div", "hd-tok-cell");
      cell.append(el("span", "hd-tok-lbl", lbl), el("b", "hd-tok-val tabular privacy-blur", val));
      tGrid.append(cell);
    }
    tSec.append(tGrid);
    drawer.append(tSec);
  }

  // 5. 核心额度条（带新鲜度指示与一键强制刷新，陈旧 >30m 灰显标注，绝不误导）
  const scopedProviders = activeEng
    ? providers.filter((p) => p.provider === activeEng.id || p.provider === (activeEng.id === "dsh" ? "deepseek" : activeEng.id))
    : providers;
  const shownProviders = (scopedProviders.length ? scopedProviders : providers).slice(0, 4);
  if (shownProviders.length) {
    const qSec = el("section", "hd-sec");
    const qHead = el("div", "hd-head");
    const qHeadRight = el("div", "hd-head-right");
    const qAge = quotas?.providerAt ? ago(quotas.providerAt) : "";
    qHeadRight.append(el("span", "", `${polarity === "remaining" ? "个人剩余" : "个人已用"}${qAge ? ` · ${qAge}` : ""}`));
    const rfQ = el("button", "hd-link xs", "刷新额度");
    rfQ.type = "button";
    rfQ.addEventListener("click", (ev) => {
      ev.stopPropagation();
      rfQ.textContent = "刷新中…";
      ctx.onForceRefreshQuotas?.();
    });
    qHeadRight.append(rfQ);
    qHead.append(el("h2", "", "个人额度健康"), qHeadRight);
    qSec.append(qHead);
    const grid = el("div", "hd-qgrid");
    for (const p of shownProviders) {
      const m = quotaMetric(p.usedPct, polarity);
      const fr = freshnessInfo(p.freshness, p.readAtMs);
      const row = el("div", `hd-qrow${fr.stale ? " is-stale" : ""}`);
      const top = el("div", "hd-qtop");
      top.append(agentAvatar(p.provider, 18));
      top.append(el("span", "hd-qname", p.name || clientMeta(p.provider).name));
      if (fr.stale) top.append(el("span", "bq-stale-tag", "陈旧"));
      top.append(el("span", "hd-qpct " + (fr.stale ? "off" : m.level), m.display));
      row.append(top, linearMeter(m.barPct, fr.stale ? "off" : m.level));
      const meta = el("div", "hd-qmeta");
      const resetNote = p.runsOut || (p.resetsAt ? `↻ ${until(p.resetsAt)}` : "");
      const readNote = p.readAtMs ? `${fr.label} · ${ago(p.readAtMs)}` : "";
      meta.append(el("span", "", [p.window || "额度", readNote].filter(Boolean).join(" · ")));
      meta.append(el("span", "hd-qreset", resetNote));
      row.append(meta);
      grid.append(row);
    }
    qSec.append(grid);
    drawer.append(qSec);
  }

  // 6. 重置预告（按最近重置时间排序，最多展示 6 项并在列表内滚动，绝不撑乱抽屉）
  const resets = upcomingResets(quotas, 6);
  if (resets.length) {
    const rSec = el("section", "hd-sec");
    const rHead = el("div", "hd-head");
    rHead.append(el("h2", "", "重置预告"), el("span", "", `最近 ${resets.length} 项`));
    rSec.append(rHead);
    const rList = el("div", "hd-reset-list");
    for (const r of resets) {
      const row = el("div", "hd-reset-row");
      const left = el("div", "hd-reset-left");
      left.append(agentAvatar(r.provider, 16));
      left.append(el("span", "hd-reset-name", `${clientMeta(r.provider).short} · ${r.window}`));
      const m = quotaMetric(r.usedPct, polarity);
      const right = el("div", "hd-reset-right");
      if (m.value != null) {
        right.append(el("span", `hd-reset-pct ${m.level}`, m.short));
      }
      const whenText = r.resetsAt ? until(r.resetsAt) : r.runsOut;
      right.append(el("span", "hd-reset-when", whenText));
      row.append(left, right);
      rList.append(row);
    }
    rSec.append(rList);
    drawer.append(rSec);
  }

  // 6.5 多源官方重置公告对比（AIHOT + Si Reset 交叉核验，严格区别于个人周期）
  const intelProviders = intelResets?.providers ?? [];
  if (intelProviders.length && !activeEng) {
    const iSec = el("section", "hd-sec");
    const iHead = el("div", "hd-head");
    const agreeTxt = intelResets.pendingCount > 0
      ? `${intelResets.pendingCount} 项待生效预告`
      : `${intelResets.agreedCount || 0} 家多源一致`;
    const radarLink = el("button", "hd-link xs", "情报雷达 →");
    radarLink.type = "button";
    radarLink.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onOpenIntel?.();
    });
    const headRight = el("div", "hd-head-right");
    headRight.append(el("span", "", agreeTxt), radarLink);
    iHead.append(el("h2", "", "官方重置公告（全网）"), headRight);
    iSec.append(iHead);

    const iGrid = el("div", "hd-intel-grid");
    for (const p of intelProviders) {
      const hasPend = p.pending?.length > 0;
      const chip = el("button", `hd-intel-chip${hasPend ? " is-pending" : ""}`);
      chip.type = "button";
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onOpenIntel?.();
      });
      const consLabel = p.comparison?.consensus === "agreed"
        ? "一致"
        : p.comparison?.consensus === "ahead"
          ? "单源更新"
          : p.comparison?.consensus === "single"
            ? "单源"
            : "暂无";
      const timeTxt = hasPend
        ? `预告: ${p.pending[0].windowText || "待生效"}`
        : p.latest?.confirmTime
          ? `上次 ${p.latest.confirmTime}`
          : "暂无记录";
      const top = el("div", "hd-intel-top");
      top.append(agentAvatar(p.provider, 14), el("span", "hd-intel-name", p.short), el("span", `hd-intel-cons c-${p.comparison?.consensus || "none"}`, consLabel));
      chip.append(top, el("div", "hd-intel-sub", timeTxt));
      attachTooltip(chip, `${p.label}\n${p.comparison?.note || ""}\n${p.latest?.quote || "点击打开情报雷达查看多源对比"}`);
      iGrid.append(chip);
    }
    iSec.append(iGrid);
    drawer.append(iSec);
  }

  // 7. 已打开·空闲（仅后台进程挂机、无活跃会话的客户端，不污染主栏）
  const bgProcs = engines?.backgroundProcs ?? [];
  if (bgProcs.length && !activeEng) {
    const bgSec = el("section", "hd-sec");
    const bgHead = el("div", "hd-head");
    bgHead.append(el("h2", "", "已打开 · 空闲（后台挂机）"), el("span", "", `${bgProcs.length} 个进程`));
    bgSec.append(bgHead);
    const bgRow = el("div", "hd-launch-strip");
    for (const eng of bgProcs.slice(0, 8)) {
      const b = el("button", "hd-launch-chip is-bg");
      b.type = "button";
      b.append(agentAvatar(eng.id, 14), el("span", "", eng.short), el("i", "hd-bg-dot"));
      attachTooltip(b, `${eng.name} · 进程运行中但无活跃任务\n${eng.proof?.ageText || ""}\n单击查看或切到窗口`);
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onLaunchEngine?.(eng);
      });
      bgRow.append(b);
    }
    bgSec.append(bgRow);
    drawer.append(bgSec);
  }

  // 7.5 快捷启动其余已安装但未运行 Engine（收在展开抽屉，不污染收起态桌面 HUD）
  const inactive = engines?.inactiveInstalled ?? [];
  if (inactive.length && !activeEng) {
    const lSec = el("section", "hd-sec");
    const lHead = el("div", "hd-head");
    lHead.append(el("h2", "", "快捷启动其他已安装 Agent"), el("span", "", `${inactive.length} 个未启动`));
    lSec.append(lHead);
    const lRow = el("div", "hd-launch-strip");
    for (const eng of inactive.slice(0, 6)) {
      const b = el("button", "hd-launch-chip");
      b.type = "button";
      b.append(agentAvatar(eng.id, 14), el("span", "", eng.short));
      attachTooltip(b, `启动或前置 ${eng.name}`);
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onLaunchEngine?.(eng);
      });
      lRow.append(b);
    }
    lSec.append(lRow);
    drawer.append(lSec);
  }

  // 7.8 快捷控制条：重扫会话 / 刷新额度 / 小鹊自由飞开关
  const qTools = el("div", "hd-quick-tools");
  const rescanBtn = el("button", "hd-tool-chip", "重扫会话");
  rescanBtn.type = "button";
  rescanBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    rescanBtn.textContent = "扫描中…";
    ctx.onForceRefreshState?.();
  });
  const refreshQBtn = el("button", "hd-tool-chip", "刷新额度");
  refreshQBtn.type = "button";
  refreshQBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    refreshQBtn.textContent = "刷新中…";
    ctx.onForceRefreshQuotas?.();
  });
  const petFlightOn = settings?.pet?.freeFlight !== false;
  const flyBtn = el("button", `hd-tool-chip${petFlightOn ? " on" : ""}`, petFlightOn ? "小鹊自由飞 · 开" : "小鹊自由飞 · 关");
  flyBtn.type = "button";
  flyBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onTogglePetFlight?.(!petFlightOn);
  });
  qTools.append(rescanBtn, refreshQBtn, flyBtn);
  drawer.append(qTools);

  // 4.5 快捷透明度滑条（25%–100%，实时生效并热存）
  const opRow = el("div", "hd-opacity-row");
  const curAlpha = Math.min(1, Math.max(0.25, Number(settings?.opacity ?? 0.94)));
  const opVal = el("span", "hd-opacity-val tabular", `${Math.round(curAlpha * 100)}%`);
  const opSlider = document.createElement("input");
  opSlider.type = "range";
  opSlider.className = "hd-opacity-slider";
  opSlider.min = "0.25";
  opSlider.max = "1";
  opSlider.step = "0.01";
  opSlider.value = String(curAlpha);
  opSlider.setAttribute("aria-label", "HUD 透明度");
  opSlider.addEventListener("mousedown", (ev) => ev.stopPropagation());
  opSlider.addEventListener("input", (ev) => {
    ev.stopPropagation();
    const v = Number(opSlider.value);
    opVal.textContent = `${Math.round(v * 100)}%`;
    ctx.onOpacityInput?.(v);
  });
  opSlider.addEventListener("change", (ev) => {
    ev.stopPropagation();
    ctx.onOpacityCommit?.(Number(opSlider.value));
  });
  opRow.append(el("span", "hd-opacity-label", "透明度"), opSlider, opVal);
  drawer.append(opRow);

  // 5. 底栏：用量 + 形态快切（药丸 / 刘海 / 星环）+ 指挥台
  const foot = el("div", "hd-foot");
  const left = el("span", "privacy-blur");
  const tok = shortNum(tokens?.totals?.total);
  const cost = fmtMoney(tokens?.cost?.usd, settings);
  const hit = tokens?.totals?.cacheHitRate != null ? ` · 缓存 ${fmtPct(tokens.totals.cacheHitRate)}` : "";
  left.textContent = `24h ${tok} · ${cost}${hit}`;
  foot.append(left);

  const acts = el("div", "hd-foot-acts");
  const modeChoices = [
    ["bar", "药丸"],
    ["notch", "刘海"],
    ["orb", "星环"],
  ];
  for (const [mId, lbl] of modeChoices) {
    if (ctx.mode === mId) continue;
    const b = el("button", "hd-link", lbl);
    b.type = "button";
    b.addEventListener("click", (ev) => { ev.stopPropagation(); onSwitchMode(mId); });
    acts.append(b);
  }

  const openBtn = el("button", "hd-link");
  openBtn.type = "button";
  openBtn.append(document.createTextNode("指挥台"), uiIcon("external", 12));
  openBtn.addEventListener("click", (ev) => { ev.stopPropagation(); onOpenPanel(); });
  acts.append(openBtn);
  foot.append(acts);
  drawer.append(foot);

  return drawer;
}

export function renderBarMode(root, ctx) {
  const {
    state, tokens, quotas, channel, settings, providers, engines, budget: ctxBudget,
    selectedEngine, expanded, onToggleExpand, onSelectEngine,
    onLaunchEngine, onDrag, onSwitchMode, offline,
  } = ctx;
  const budget = ctxBudget ?? computeAdaptiveBudget();
  const polarity = settings?.quotaPolarity ?? "remaining";
  const isBottom = String(settings?.position || "").startsWith("bottom");
  const shell = el("div", `hud-glass bar-shell ${expanded ? "is-expanded" : "is-collapsed"}${isBottom ? " dock-bottom" : ""}`);

  const head = el("div", "bar-head");
  head.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ev.target.closest("button, [role='button']")) return;
    onDrag();
  });
  head.addEventListener("dblclick", (ev) => {
    if (ev.target.closest("button, [role='button']")) return;
    onToggleExpand();
  });

  // 极细隐形拖拽抓手（无品牌 Logo 占位；整条顶栏空白处均可拖拽）
  const grip = el("div", "bar-grip");
  grip.setAttribute("aria-hidden", "true");
  grip.append(el("i"), el("i"), el("i"));
  attachTooltip(grip, "按住拖动位置，双击展开/收起");
  head.append(grip);

  if (offline && !state) {
    head.append(el("div", "hud-offline", "正在连接鹊楼服务…"));
    shell.append(head);
    root.replaceChildren(shell);
    return { w: Math.min(budget.barMaxW, 420) };
  }

  // 多 Engine 滚动容器：超多 Agent 时支持滚轮横向滚动 + 快捷左右按钮，严格限制总宽度绝不压住右侧额度条
  const scrollWrap = el("div", "eng-scroll-wrap");
  const prevBtn = el("button", "eng-scroll-btn prev", "‹");
  prevBtn.type = "button";
  prevBtn.hidden = true;
  prevBtn.setAttribute("aria-label", "向左滚动 Agent");

  const engStrip = el("div", "eng-strip");
  const shown = engines?.shown ?? [];
  const showLabels = shown.length <= 4 && budget.tier !== "compact";
  if (shown.length) {
    for (const eng of shown) {
      engStrip.append(buildEngineChip(eng, {
        selected: selectedEngine === eng.id,
        size: showLabels ? 22 : (budget.tier === "compact" ? 26 : 28),
        showLabel: showLabels,
        onSelect: (e) => onSelectEngine(e.id),
        onLaunch: (e) => onLaunchEngine(e),
      }));
    }
  } else {
    const standby = el("button", "bar-pill standby");
    standby.type = "button";
    standby.append(el("i", "standby-dot"), el("span", "", "待命中"));
    attachTooltip(standby, "当前无运行中的 Agent，点击展开快捷启动已安装 Agent");
    standby.addEventListener("click", () => onToggleExpand(true));
    engStrip.append(standby);
  }

  const nextBtn = el("button", "eng-scroll-btn next", "›");
  nextBtn.type = "button";
  nextBtn.hidden = true;
  nextBtn.setAttribute("aria-label", "向右滚动 Agent");

  scrollWrap.append(prevBtn, engStrip, nextBtn);
  head.append(scrollWrap);
  wireScrollStrip(engStrip, { axis: "x", prevBtn, nextBtn, step: 112 });

  // 待批警报胶囊（高优提醒）
  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  if (asksCount > 0) {
    const askPill = el("button", "bar-pill warn");
    askPill.type = "button";
    askPill.append(uiIcon("alert", 12), el("b", "", String(asksCount)), el("span", "", "待办"));
    askPill.addEventListener("click", () => onToggleExpand(true));
    attachTooltip(askPill, `${asksCount} 项审批/提问等你处理`);
    head.append(askPill);
  }

  head.append(el("span", "bar-sep"));

  // 实时遥测簇：24h Token 计量 + 最紧额度 & 重置预告（直接可见，不藏在 tooltip 里）
  const hasTokens = tokens?.totals != null;
  if (hasTokens) {
    const tokBtn = el("button", "bar-tok");
    tokBtn.type = "button";
    tokBtn.addEventListener("click", () => onToggleExpand());
    const tokTop = el("div", "bt-top");
    tokTop.append(
      el("span", "bt-lbl", "24h"),
      el("b", "bt-val tabular privacy-blur", shortNum(tokens.totals.total)),
    );
    const subParts = [];
    if (tokens.cost?.usd > 0) subParts.push(fmtMoney(tokens.cost.usd, settings));
    if (tokens.totals.cacheHitRate != null) subParts.push(`缓存${Math.round(tokens.totals.cacheHitRate * 100)}%`);
    const tokSub = el("div", "bt-sub privacy-blur", subParts.join(" · ") || `${shortNum(tokens.totals.in)}↑`);
    tokBtn.append(tokTop, tokSub);
    attachTooltip(tokBtn, [
      `24h Token: ${shortNum(tokens.totals.total)} (入 ${shortNum(tokens.totals.in)} / 出 ${shortNum(tokens.totals.out)})`,
      tokens.totals.cacheHitRate != null ? `缓存命中: ${fmtPct(tokens.totals.cacheHitRate)}` : null,
      tokens.cost?.usd > 0 ? `折算花费: ${fmtMoney(tokens.cost.usd, settings)}` : null,
      "点击展开查看完整计量",
    ].filter(Boolean).join("\n"));
    head.append(tokBtn);
  }

  const qBox = el("div", "bar-quotas");
  const activeIntelResets = settings?.intel?.injectHudCarousel !== false ? ctx.intelResets : null;
  const carouselItems = buildResetCarouselItems(providers, quotas, { limit: 12, intelResets: activeIntelResets });
  if (carouselItems.length > 0) {
    mountCarousel("bar-quota", qBox, carouselItems, (box, item, { index, total, animate, next }) => {
      const m = item.isOfficialAlert ? null : quotaMetric(item.usedPct, polarity);
      const fr = item.isOfficialAlert ? null : freshnessInfo(item.freshness, item.readAtMs);
      const isStale = Boolean(fr?.stale);
      const itemEl = el("div", `bq-item${item.isOfficialAlert ? " is-official" : ""}${isStale ? " is-stale" : ""}`);
      itemEl.setAttribute("role", "button");
      itemEl.addEventListener("click", () => onToggleExpand());
      const body = el("div", `bq-body${animate ? " bq-tick-in" : ""}`);
      const pMeta = clientMeta(item.provider);
      const top = el("div", "bq-top");

      if (item.isOfficialAlert) {
        top.append(
          el("span", "bq-name", pMeta.short),
          el("span", "bq-official-tag", item.badge || "公告"),
        );
        body.append(top);
        const mid = el("div", "bq-mid");
        mid.append(el("span", "bq-reset is-official", item.windowText || "即将重置"));
        if (total > 1) {
          const pager = el("button", "bq-pager", `${index + 1}/${total}`);
          pager.type = "button";
          pager.addEventListener("click", (ev) => {
            ev.stopPropagation();
            next();
          });
          mid.append(pager);
        }
        body.append(mid);
      } else {
        top.append(
          el("span", "bq-name", pMeta.short),
          isStale ? el("span", "bq-stale-tag", "陈旧") : null,
          el("span", "bq-val " + (isStale ? "off" : m.level), m.value != null ? m.short : (item.resetsAt ? shortUntil(item.resetsAt) : item.runsOut || "—")),
        );
        body.append(top);

        const mid = el("div", "bq-mid");
        if (m.value != null) mid.append(linearMeter(m.barPct, isStale ? "off" : m.level));
        else mid.append(el("span", "bq-reset", item.window || "额度"));
        if (total > 1) {
          const pager = el("button", "bq-pager", `${index + 1}/${total}`);
          pager.type = "button";
          pager.addEventListener("click", (ev) => {
            ev.stopPropagation();
            next();
          });
          mid.append(pager);
        }
        body.append(mid);

        const resetTxt = isStale && item.readAtMs
          ? `读于 ${ago(item.readAtMs)}`
          : item.resetsAt
            ? `↻ ${shortUntil(item.resetsAt)}`
            : (item.runsOut || item.window || "");
        if (resetTxt) body.append(el("div", "bq-reset", resetTxt));
      }
      itemEl.append(body);

      const others = total > 1
        ? carouselItems
            .filter((it) => it.key !== item.key)
            .slice(0, 3)
            .map((it) => `${clientMeta(it.provider).short}: ${it.isOfficialAlert ? it.badge : (it.resetsAt ? shortUntil(it.resetsAt) : (it.runsOut || "额度"))}`)
            .join(" · ")
        : "";
      attachTooltip(itemEl, [
        item.isOfficialAlert ? `${item.name || pMeta.name} · 全网官方公告（非个人实时额度）` : `${item.name || pMeta.name} · 个人额度 · ${item.window}`,
        item.isOfficialAlert ? item.windowText : (m.value != null ? m.display : null),
        !item.isOfficialAlert && item.readAtMs ? `数据状态: ${fr?.label || "未知"}（读于 ${ago(item.readAtMs)}）` : null,
        item.isOfficialAlert && item.quote ? item.quote : (!item.isOfficialAlert && item.resetsAt ? `重置: ${until(item.resetsAt)}` : (item.runsOut || null)),
        others ? `轮播队列: ${others}` : null,
        total > 1 ? "悬停暂停 · 滚轮/点序号切换 · 点击展开全部" : "点击展开详情",
      ].filter(Boolean).join("\n"));
      box.replaceChildren(itemEl);
    }, { intervalMs: 4500 });
  } else {
    stopCarousel("bar-quota");
    qBox.classList.add("is-cost");
    const costText = fmtMoney(tokens?.cost?.usd, settings);
    qBox.append(el("span", "bar-cost privacy-blur", costText));
  }
  head.append(qBox);

  // 快捷切星环
  const orbBtn = el("button", "bar-icon-btn");
  orbBtn.type = "button";
  orbBtn.append(uiIcon("orb", 14));
  orbBtn.addEventListener("click", () => onSwitchMode("orb"));
  attachTooltip(orbBtn, "切换圆形多 Engine 星环");
  head.append(orbBtn);

  // 展开 / 收起
  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  const expIcon = isBottom ? (expanded ? "chevronDown" : "chevronUp") : (expanded ? "chevronUp" : "chevronDown");
  expBtn.append(uiIcon(expIcon, 14));
  expBtn.addEventListener("click", () => onToggleExpand());
  attachTooltip(expBtn, expanded ? "收起" : "展开详情");
  head.append(expBtn);

  if (expanded && isBottom) {
    shell.append(buildDrawer({ ...ctx, mode: "bar" }), head);
  } else {
    shell.append(head);
    if (expanded) shell.append(buildDrawer({ ...ctx, mode: "bar" }));
  }
  root.replaceChildren(shell);
  const perChip = showLabels ? 76 : 32;
  const chipW = shown.length ? shown.length * perChip : 78;
  const telemetryW = (hasTokens ? 88 : 0) + (carouselItems.length ? 112 : 56);
  const dynamicW = Math.min(budget.barMaxW, Math.max(280, 102 + telemetryW + chipW + (asksCount > 0 ? 74 : 0)));
  return { w: expanded ? Math.min(budget.barExpandedW, Math.max(dynamicW, Math.min(540, budget.barExpandedW))) : dynamicW };
}
