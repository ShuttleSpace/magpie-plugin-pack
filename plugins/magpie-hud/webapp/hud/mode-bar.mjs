// 形态 1：常规屏悬浮胶囊（Standard / Bar Mode）+ 双形态共享高工艺展开抽屉（v8）
// 升级亮点：
//   - 彻底移除品牌 Logo、常驻三点抓手与多余星环切换键，整条空白区天然支持六维手势
//   - 右侧收敛为极简「微环遥测胶囊（≤ 90px）」，滚轮切换 额度/Token/花费/重置，释放 60%+ 宽度
//   - 内联毛玻璃右键菜单 + 单 Engine 聚焦指令框 + 双标签页抽屉（工作台 / 额度与重置）
import { api } from "../shared/api.mjs";
import { agentAvatar, askCard, attachTooltip, el, equalizer, linearMeter } from "../shared/components.mjs";
import { ago, fmtMoney, fmtPct, freshnessInfo, phaseText, quotaMetric, shortNum, until, upcomingResets } from "../shared/format.mjs";
import { clientBadgeText, clientMeta, uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip, STATUS_LEGEND, statusLabel } from "./engine-bar.mjs";
import { bindGestures, buildHudContextMenu } from "./interaction.mjs";
import { buildMicroTelemetry } from "./telemetry.mjs";

let drawerTab = "work"; // "work"（工作台） | "quota"（额度与重置）

export function setDrawerTab(next) {
  if (next === "work" || next === "quota") drawerTab = next;
}

export function getDrawerTab() {
  return drawerTab;
}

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

  // 0. 顶部高工艺单行控制栏：严格双形态切换（常规屏 / 刘海屏）+ 精简工具组
  const topCtrl = el("div", "hd-top-ctrl");
  const modeGrp = el("div", "hd-ctrl-seg");
  for (const [mId, lbl] of [["bar", "常规屏"], ["notch", "刘海屏"]]) {
    const isOn = (ctx.mode === "notch" ? "notch" : "bar") === mId;
    const mb = el("button", `hd-seg-btn${isOn ? " on" : ""}`, lbl);
    mb.type = "button";
    mb.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!isOn) onSwitchMode(mId);
    });
    modeGrp.append(mb);
  }
  topCtrl.append(modeGrp);

  const quickActs = el("div", "hd-ctrl-acts");
  const isMinimal = settings?.hudTelemetryStyle === "minimal";
  const topTeleBtn = el("button", `hd-tool-chip${isMinimal ? " on" : ""}`, isMinimal ? "微环:极简" : "微环:紧凑");
  topTeleBtn.type = "button";
  attachTooltip(topTeleBtn, "切换右侧微环遥测密度（极简微环 / 紧凑微环）");
  topTeleBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onPatchSettings?.({ hudTelemetryStyle: isMinimal ? "compact" : "minimal" });
  });

  const privOnNow = Boolean(settings?.privacyMode);
  const topPrivBtn = el("button", `hd-tool-chip${privOnNow ? " on" : ""}`, privOnNow ? "隐私:开" : "隐私");
  topPrivBtn.type = "button";
  attachTooltip(topPrivBtn, "隐私脱敏模式 (P) · 也可长按右侧微环临时开启");
  topPrivBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onPatchSettings?.({ privacyMode: !privOnNow });
  });

  const petFlyOnNow = settings?.pet?.freeFlight !== false;
  const topFlyBtn = el("button", `hd-tool-chip${petFlyOnNow ? " on" : ""}`, petFlyOnNow ? "小鹊飞" : "小鹊静");
  topFlyBtn.type = "button";
  attachTooltip(topFlyBtn, "切换小鹊自由飞翔 / 安静停栖");
  topFlyBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onTogglePetFlight?.(!petFlyOnNow);
  });

  const topRefreshBtn = el("button", "hd-tool-chip", "刷新");
  topRefreshBtn.type = "button";
  attachTooltip(topRefreshBtn, "重扫本地会话并强刷额度 (R)");
  topRefreshBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    topRefreshBtn.textContent = "…";
    ctx.onForceRefreshState?.();
    ctx.onForceRefreshQuotas?.();
  });

  const topCfgBtn = el("button", "hd-tool-chip", "设置");
  topCfgBtn.type = "button";
  topCfgBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onOpenSettings?.();
  });

  quickActs.append(topTeleBtn, topPrivBtn, topFlyBtn, topRefreshBtn, topCfgBtn);
  topCtrl.append(quickActs);
  drawer.append(topCtrl);

  // 0.2 实时操作回执条
  if (ctx.hudNotice?.text) {
    const nb = el("div", `hd-notice ${ctx.hudNotice.kind || "ok"}`, ctx.hudNotice.text);
    drawer.append(nb);
  }

  // 0.3 抽屉双标签页导航（会话与审批 / 额度与重置）
  const allAsksForTab = (channel?.asks ?? []).filter((a) => !a.answered);
  const runningTotal = (sessions ?? []).filter((s) => s.state === "running" || s.pending).length;
  const activeEng = selectedEngine ? (engines?.all ?? []).find((e) => e.id === selectedEngine) : null;
  if (activeEng || allAsksForTab.length > 0) drawerTab = "work";

  const tabBar = el("div", "hd-tabs");
  const workPane = el("div", "hd-pane");
  const quotaPane = el("div", "hd-pane");
  workPane.hidden = drawerTab !== "work";
  quotaPane.hidden = drawerTab !== "quota";

  const workTabBtn = el("button", `hd-tab${drawerTab === "work" ? " on" : ""}`);
  workTabBtn.type = "button";
  workTabBtn.append(el("span", "", "会话与审批"));
  if (allAsksForTab.length > 0) workTabBtn.append(el("b", "hd-tab-badge warn", String(allAsksForTab.length)));
  else if (runningTotal > 0) workTabBtn.append(el("b", "hd-tab-badge ok", String(runningTotal)));

  const quotaTabBtn = el("button", `hd-tab${drawerTab === "quota" ? " on" : ""}`);
  quotaTabBtn.type = "button";
  quotaTabBtn.append(el("span", "", "额度与重置"));
  if ((recommendations?.rateLimited?.length ?? 0) > 0 || (recommendations?.atRisk?.length ?? 0) > 0) {
    quotaTabBtn.append(el("b", "hd-tab-badge warn", "!"));
  } else if (tokens?.totals?.total > 0) {
    quotaTabBtn.append(el("b", "hd-tab-badge tabular privacy-blur", shortNum(tokens.totals.total)));
  }

  const switchDrawerTab = (next) => {
    drawerTab = next;
    workTabBtn.classList.toggle("on", next === "work");
    quotaTabBtn.classList.toggle("on", next === "quota");
    workPane.hidden = next !== "work";
    quotaPane.hidden = next !== "quota";
  };
  workTabBtn.addEventListener("click", (ev) => { ev.stopPropagation(); switchDrawerTab("work"); });
  quotaTabBtn.addEventListener("click", (ev) => { ev.stopPropagation(); switchDrawerTab("quota"); });
  tabBar.append(workTabBtn, quotaTabBtn);
  drawer.append(tabBar, workPane, quotaPane);

  // 0.5 单 Engine 聚焦栏（支持单击聚焦 / 长按直达指令输入框）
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
    const pinBtn = el("button", `mh-btn ghost xs${activeEng.pinned ? " is-pinned" : ""}`, activeEng.pinned ? "已钉选" : "钉选");
    pinBtn.type = "button";
    pinBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ctx.onTogglePinEngine?.(activeEng.id);
    });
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
    acts.append(pinBtn, openApp, clearBtn);
    spot.append(left, acts);
    spotWrap.append(spot);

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

      if (ctx.focusQuickPrompt) {
        requestAnimationFrame(() => inp.focus?.());
      }
    }

    workPane.append(spotWrap);
  }

  // 1. 待你处理（最高优先级：实时审批与问答卡片）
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
    workPane.append(sec);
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
    quotaPane.append(alert);
  }

  // 3. 实时态势摘要条 + 活跃与最近会话
  const allEngines = engines?.all ?? [];
  const waitEngCount = allEngines.filter((e) => e.status === "waiting").length;
  const workEngCount = allEngines.filter((e) => e.status === "working").length;
  const doneEngCount = allEngines.filter((e) => e.status === "done").length;
  const onlineEngCount = allEngines.filter((e) => e.status === "online").length;
  if (!activeEng && (waitEngCount || workEngCount || doneEngCount || onlineEngCount)) {
    const liveBar = el("div", "hd-live-bar");
    if (waitEngCount) liveBar.append(el("span", "hd-live-pill warn", `${waitEngCount} 待审批`));
    if (workEngCount) liveBar.append(el("span", "hd-live-pill ok", `${workEngCount} 运行中`));
    if (doneEngCount) liveBar.append(el("span", "hd-live-pill done", `${doneEngCount} 刚完成`));
    if (onlineEngCount) liveBar.append(el("span", "hd-live-pill online", `${onlineEngCount} 挂机在线`));
    workPane.append(liveBar);
  }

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
      const meta = clientMeta(s.client);
      const li = el("li", `hd-srow${s.pending ? " is-waiting" : s.state === "running" ? " is-running" : ""}`);
      li.style.setProperty("--eng-color", meta.color);
      li.addEventListener("click", () => onOpenSession(s.id));
      li.append(agentAvatar(s.client, 22));
      const mid = el("div");
      mid.style.minWidth = "0";
      const titleRow = el("div", "hd-stitle-row");
      const platTag = el("span", "hd-plat-tag", clientBadgeText(s.client, 8));
      platTag.style.setProperty("--eng-color", meta.color);
      titleRow.append(platTag, el("span", "hd-stitle", s.title || s.id));
      mid.append(titleRow);
      const srcMap = { events: "事件流", tap: "实时流", transcript: "转录", registry: "签到", mtime: "脉冲", none: "静态" };
      const srcTag = srcMap[s.source?.kind] || "本地";
      const subBits = [srcTag];
      if (s.folder || s.project) subBits.push(s.folder || s.project);
      mid.append(el("div", "hd-ssub", subBits.join(" · ")));
      li.append(mid);

      const right = el("div", "hd-sright");
      if (s.pending) {
        right.append(el("span", "hd-state-pill warn", s.pending?.kind === "question" ? "等你回答" : "待审批"));
      } else if (s.state === "running") {
        const act = s.truth?.activity;
        const runLbl = act?.kind === "tool" && act?.tool
          ? `工具·${String(act.tool).slice(0, 10)}`
          : act?.kind === "thinking"
            ? "思考中"
            : "工作中";
        const pill = el("span", "hd-state-pill ok");
        pill.append(equalizer("var(--ok)"), el("span", "", runLbl));
        right.append(pill);
      } else {
        const ts = s.evidence?.mtimeMs || s.recent?.lastWriteMs || s.mtimeMs;
        const isRecentDone = ts && Date.now() - ts < 3 * 60_000;
        if (isRecentDone) {
          right.append(el("span", "hd-state-pill done", "刚完成"));
        } else {
          right.append(el("span", "hd-state-pill idle", ts ? ago(ts) : phaseText(s)));
        }
      }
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
  workPane.append(sSec);

  // 3.5 状态图例
  const leg = el("div", "hd-legend");
  for (const item of STATUS_LEGEND) {
    const row = el("span", "hd-leg-item");
    const dot = el("i", `hd-leg-dot${item.hollow ? " hollow" : ""}`);
    dot.style.setProperty("--leg-color", item.color);
    row.append(dot, el("span", "", item.label));
    leg.append(row);
  }
  workPane.append(leg);

  // 4. 24h Token 计量看板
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
    quotaPane.append(tSec);
  }

  // 5. 核心额度条（带新鲜度指示与一键强制刷新）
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
    quotaPane.append(qSec);
  }

  // 6. 重置预测（最多展示 6 项，列表内滚动）
  const resets = upcomingResets(quotas, 6);
  if (resets.length) {
    const rSec = el("section", "hd-sec");
    const rHead = el("div", "hd-head");
    rHead.append(el("h2", "", "重置预测"), el("span", "", `最近 ${resets.length} 项`));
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
    quotaPane.append(rSec);
  }

  // 6.5 多源官方重置公告对比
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
    quotaPane.append(iSec);
  }

  // 7. 已打开·空闲（后台挂机进程）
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
    workPane.append(bgSec);
  }

  // 7.5 快捷启动其余已安装但未运行 Engine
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
    workPane.append(lSec);
  }

  // 8. 快捷透明度滑条（25%–100%，实时生效并热存）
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

  // 9. 底栏：用量 + 常规/刘海快切 + 设置 + 指挥台
  const foot = el("div", "hd-foot");
  const left = el("span", "privacy-blur");
  const tok = shortNum(tokens?.totals?.total);
  const cost = fmtMoney(tokens?.cost?.usd, settings);
  const hit = tokens?.totals?.cacheHitRate != null ? ` · 缓存 ${fmtPct(tokens.totals.cacheHitRate)}` : "";
  left.textContent = `24h ${tok} · ${cost}${hit}`;
  foot.append(left);

  const acts = el("div", "hd-foot-acts");
  const isNotch = ctx.mode === "notch";
  const swapModeBtn = el("button", "hd-link", isNotch ? "切常规屏" : "切刘海屏");
  swapModeBtn.type = "button";
  swapModeBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    onSwitchMode(isNotch ? "bar" : "notch");
  });
  acts.append(swapModeBtn);

  const cfgBtn = el("button", "hd-link");
  cfgBtn.type = "button";
  cfgBtn.append(uiIcon("settings", 11), document.createTextNode("设置"));
  cfgBtn.addEventListener("click", (ev) => { ev.stopPropagation(); ctx.onOpenSettings?.(); });
  acts.append(cfgBtn);

  const openBtn = el("button", "hd-link");
  openBtn.type = "button";
  openBtn.append(document.createTextNode("指挥台"), uiIcon("external", 12));
  openBtn.addEventListener("click", (ev) => { ev.stopPropagation(); onOpenPanel(); });
  acts.append(openBtn);
  foot.append(acts);
  drawer.append(foot);

  return drawer;
}

export function buildDraftBanner(ctx) {
  const draft = ctx.settingsDraft;
  if (!draft) return null;
  const keys = Array.isArray(draft.changedKeys) ? draft.changedKeys : [];
  const bar = el("div", "hd-draft-bar");
  const label = el("span", "hd-draft-txt", `预览建议（${keys.slice(0, 3).join(", ") || "外观"}）`);
  const acts = el("div", "hd-draft-acts");
  const okBtn = el("button", "hd-draft-btn primary", "采纳");
  okBtn.type = "button";
  okBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onApplySettingsDraft?.();
  });
  const noBtn = el("button", "hd-draft-btn", "还原");
  noBtn.type = "button";
  noBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ctx.onDiscardSettingsDraft?.();
  });
  acts.append(okBtn, noBtn);
  bar.append(label, acts);
  return bar;
}

export function renderBarMode(root, ctx) {
  const {
    state, channel, settings, engines, budget: ctxBudget,
    selectedEngine, expanded, contextMenu, onToggleExpand, onSelectEngine,
    onLaunchEngine, onHoldEngine, onDrag, onSwitchMode, onOpenContextMenu,
    onCloseContextMenu, onOpacityStep, offline,
  } = ctx;
  const budget = ctxBudget ?? computeAdaptiveBudget();
  const isBottom = String(settings?.position || "").startsWith("bottom");
  const shell = el("div", `hud-glass bar-shell ${expanded ? "is-expanded" : "is-collapsed"}${isBottom ? " dock-bottom" : ""}${contextMenu ? " has-ctx-menu" : ""}`);

  stopCarousel("bar-quota");
  stopCarousel("notch-quota");

  const head = el("div", "bar-head");
  // 彻底去 Logo 与常驻抓手：整条顶栏空白区域天然支持六维手势
  bindGestures(head, {
    ignoreClosest: "button, [role='button'], input, textarea",
    dragThresholdPx: 6,
    holdMs: 320,
    onClick: () => onToggleExpand(),
    onDblClick: () => onSwitchMode("notch"),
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

  if (offline && !state) {
    head.append(el("div", "hud-offline", "连接本地服务中…"));
    shell.append(head);
    root.replaceChildren(shell);
    return { w: Math.min(budget.barMaxW, 320) };
  }

  // 多 Engine 横向滚动条
  const scrollWrap = el("div", "eng-scroll-wrap");
  const prevBtn = el("button", "eng-scroll-btn prev", "‹");
  prevBtn.type = "button";
  prevBtn.hidden = true;
  prevBtn.setAttribute("aria-label", "向左滚动 Agent");

  const engStrip = el("div", "eng-strip");
  const shown = engines?.shown ?? [];
  // 所有 Agent 均清晰显示平台名称，超多时平滑横向滚轮切换
  const showLabels = shown.length <= 5;
  const compactChip = shown.length > 3;
  if (shown.length) {
    for (const eng of shown) {
      engStrip.append(buildEngineChip(eng, {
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
  } else {
    const standby = el("button", "bar-pill standby");
    standby.type = "button";
    standby.append(el("i", "standby-dot"), el("span", "", "待命"));
    attachTooltip(standby, "当前无活跃 Agent · 单击展开快捷启动 · 双击空白切刘海屏 · 贴左右边变竖状屏");
    standby.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onToggleExpand(true);
    });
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
    askPill.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onToggleExpand(true);
    });
    attachTooltip(askPill, `${asksCount} 项审批/提问等你处理`);
    head.append(askPill);
  }

  head.append(el("span", "bar-sep"));

  // 右侧极简「微环遥测胶囊」（≤ 90px，彻底消灭臃肿占位）
  const { node: teleNode, width: telemetryW } = buildMicroTelemetry({
    ...ctx,
    onOpenQuotaTab: () => {
      drawerTab = "quota";
      onToggleExpand(true);
    },
  });
  head.append(teleNode);

  // 单一极简展开/收起按钮（双击切换刘海屏、右键弹快捷菜单）
  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  const expIcon = isBottom ? (expanded ? "chevronDown" : "chevronUp") : (expanded ? "chevronUp" : "chevronDown");
  expBtn.append(uiIcon(expIcon, 14));
  bindGestures(expBtn, {
    stopPropagation: true,
    onClick: () => onToggleExpand(),
    onDblClick: () => onSwitchMode("notch"),
    onContextMenu: () => onOpenContextMenu?.({ kind: "surface" }),
  });
  attachTooltip(expBtn, expanded ? "收起 · 双击切刘海屏 · 右键菜单" : "展开详情 · 双击切刘海屏 · 右键菜单");
  head.append(expBtn);

  const menuEl = contextMenu
    ? buildHudContextMenu({
        kind: contextMenu.kind,
        target: contextMenu.target,
        ctx: { ...ctx, mode: "bar" },
        onClose: onCloseContextMenu,
      })
    : null;

  const draftEl = buildDraftBanner(ctx);

  if (expanded && isBottom) {
    shell.append(buildDrawer({ ...ctx, mode: "bar" }));
    if (menuEl) shell.append(menuEl);
    if (draftEl) shell.append(draftEl);
    shell.append(head);
  } else {
    shell.append(head);
    if (draftEl) shell.append(draftEl);
    if (menuEl) shell.append(menuEl);
    if (expanded) shell.append(buildDrawer({ ...ctx, mode: "bar" }));
  }

  root.replaceChildren(shell);
  const perChip = showLabels ? (compactChip ? 64 : 84) : 28;
  const chipW = shown.length ? shown.length * perChip : 58;
  const dynamicW = Math.min(budget.barMaxW, Math.max(176, 56 + telemetryW + chipW + (asksCount > 0 ? 58 : 0)));
  const needW = expanded
    ? Math.min(budget.barExpandedW, Math.max(dynamicW, Math.min(500, budget.barExpandedW)))
    : menuEl || draftEl
      ? Math.max(dynamicW, 276)
      : dynamicW;
  return { w: needW };
}
