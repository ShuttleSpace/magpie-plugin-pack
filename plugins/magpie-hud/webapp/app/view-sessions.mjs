// 视图 2：会话中心（左右分栏 Master-Detail，彻底消灭弹窗嵌套与搜索框抢焦点 Bug）
import { agentAvatar, askCard, attachTooltip, el, equalizer } from "../shared/components.mjs";
import { ago, phaseText, shortNum } from "../shared/format.mjs";
import { clientBadgeText, clientMeta, uiIcon } from "../shared/icons.mjs";
import { api } from "../shared/api.mjs";
import { collabApi } from "./collab-api.mjs";
import { TERMINAL } from "../shared/notify.mjs";

const PAGE_SIZE = 20;
let searchQuery = "";
let filterClient = "all";
let filterState = "all";
let page = 0;

// 持久 DOM 引用：视图未切走时绝不重建搜索框，彻底根治 30s 轮询打断输入的问题
let refs = null;
let loadedDetailId = null;
let loadedDetailData = null;
let showNewSessionForm = false;

function srcBadge(s) {
  const kind = s.source?.kind ?? "none";
  if (kind === "events" || kind === "tap" || kind === "transcript") return null;
  if (kind === "registry") {
    return el("span", "mh-pill " + (s.presence === "online" ? "live" : ""), s.presence === "online" ? "在线" : "签到过期");
  }
  if (kind === "mtime") return el("span", "mh-pill", "近似");
  return el("span", "mh-pill", "无来源");
}

function buildUnifiedComposer(session, channelOnline) {
  const box = el("div", "composer");
  const canPrompt = Boolean(session.capabilities?.canPrompt || session.client === "dsh");
  const canSend = Boolean(session.capabilities?.canSend || session.client === "claude" || session.client === "codex");

  const label = canPrompt
    ? "实时向该 DSH 会话发送一句话"
    : canSend
      ? `向该 ${clientMeta(session.client).short} 会话派发消息`
      : "当前客户端为只读监控";
  box.append(el("div", "kpi-k", label));

  if (!canPrompt && !canSend) {
    box.append(el("div", "muted", "鹊楼目前支持向 DSH（实时通道）与 Claude Code / Codex（消息队列）回话。"));
    return box;
  }

  const ta = el("textarea");
  ta.placeholder = canPrompt ? "输入要追加的指令，它会直接进入当前会话…" : "输入消息，将在会话空闲后送达并显示回复…";
  const foot = el("div", "composer-foot");
  const st = el("span", "muted");
  st.style.fontSize = "11.5px";
  const btn = el("button", "mh-btn primary");
  btn.type = "button";
  btn.append(uiIcon("send", 13), el("span", "", "发送"));
  const answerPre = el("pre", "composer-answer");
  answerPre.hidden = true;

  if (canPrompt && !channelOnline) {
    btn.disabled = true;
    st.textContent = "DSH 通道未在线（可在设置页安装并重启 DSH）";
  }

  btn.addEventListener("click", async () => {
    const text = ta.value.trim();
    if (!text) { st.textContent = "请输入内容后再发送"; return; }
    btn.disabled = true;
    answerPre.hidden = true;

    if (canPrompt) {
      st.textContent = "投递中…";
      const out = await api.prompt(session.id, text);
      if (!out.ok) {
        st.textContent = out.error || "发送失败";
        btn.disabled = false;
        return;
      }
      ta.value = "";
      st.textContent = "已入队，等待会话接收…";
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 600));
        const row = await api.promptStatus(session.id, out.id);
        if (!row) continue;
        if (row.state === "effective") { st.textContent = "已送达，这一轮已开始工作"; break; }
        if (row.state === "delivered") { st.textContent = "已送达（会话里已出现）"; break; }
        if (["timeout", "failed", "refused", "expired"].includes(row.state)) {
          st.textContent = `未送达：${row.reason || row.state}`;
          break;
        }
      }
      btn.disabled = false;
      return;
    }

    // Claude / Codex 统一在同一位置发消息并原地回显回复（不再关窗弹第二个 dialog）
    st.textContent = "正在排队投递…";
    const out = await api.send({ to: session.id, text });
    if (out.requires || out.error || out.state === "refused") {
      st.textContent = out.reason || out.error || "引擎不可用";
      btn.disabled = false;
      return;
    }
    ta.value = "";
    st.textContent = `已排队（${out.id}），等待对方回合结束…`;
    for (let i = 0; i < 180; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const msg = await api.message(out.id);
        if (msg.state === "done") {
          st.textContent = "已收到回复";
          answerPre.hidden = false;
          answerPre.textContent = msg.answer || "(空回复)";
          break;
        }
        if (msg.state === "replied") {
          st.textContent = msg.reason || "对方已通过消息链回复";
          break;
        }
        if (TERMINAL.includes(msg.state)) {
          st.textContent = `结束：${msg.reason || msg.state}`;
          break;
        }
        st.textContent = `状态：${msg.state}…`;
      } catch { /* retry next tick */ }
    }
    btn.disabled = false;
  });

  foot.append(st, btn);
  box.append(ta, foot, answerPre);
  return box;
}

async function paintInspector(id, ctx) {
  if (!refs?.inspector) return;
  const { store, actions } = ctx;
  const channelOnline = !!store.channel?.channel?.online;
  const host = refs.inspector;
  if (!id) {
    host.replaceChildren(el("div", "empty-box", "在左侧选择任意一个会话，即可在此检视它的真值依据、待办审批、Token 时序、跳转原窗口并直接发消息。"));
    return;
  }
  if (loadedDetailId !== id) {
    loadedDetailId = id;
    loadedDetailData = null;
    host.replaceChildren(el("div", "empty-box", "正在加载会话详情…"));
    try {
      loadedDetailData = await api.session(id, 24);
    } catch (error) {
      host.replaceChildren(el("div", "empty-box", "无法读取该会话：" + String(error?.message ?? error)));
      return;
    }
  }
  const data = loadedDetailData;
  if (!data?.session) {
    host.replaceChildren(el("div", "empty-box", "未找到该会话的详情数据。"));
    return;
  }
  const s = data.session;
  const meta = clientMeta(s.client);
  const frag = document.createDocumentFragment();

  const head = el("div", "insp-head");
  head.append(agentAvatar(s.client, 34));
  const hBody = el("div");
  hBody.style.minWidth = "0";
  hBody.append(el("h2", "", s.title || s.id));
  const mRow = el("div", "insp-meta");
  mRow.append(el("span", "", meta.name));
  if (s.folder || s.project) mRow.append(el("span", "privacy-blur", s.folder || s.project));
  mRow.append(el("span", "mh-pill " + (s.pending ? "warn" : s.state === "running" ? "ok" : ""), phaseText(s)));
  hBody.append(mRow);
  const actRow = el("div", "insp-actions");
  const normClient = s.client === "deepseek" ? "dsh" : s.client;
  const openAgentBtn = el("button", "mh-btn primary xs", `跳到 ${meta.short} 会话`);
  openAgentBtn.type = "button";
  openAgentBtn.addEventListener("click", async () => {
    openAgentBtn.disabled = true;
    const res = await api.launchAgent({
      client: normClient,
      sessionId: s.id,
      project: s.project || "",
      mode: "focus",
    });
    actions.toast?.({
      title: res?.ok ? (res.message || `已切到 ${meta.name}`) : `跳转 ${meta.short} 失败`,
      detail: res?.ok ? (res.url || res.command || "") : (res?.error || ""),
      kind: res?.ok ? "ok" : "bad",
    });
    setTimeout(() => { openAgentBtn.disabled = false; }, 700);
  });
  actRow.append(openAgentBtn);

  if (["claude", "codex", "opencode", "mimocode", "gemini", "qwen"].includes(normClient)) {
    const resumeBtn = el("button", "mh-btn ghost xs", "终端续会");
    resumeBtn.type = "button";
    resumeBtn.addEventListener("click", async () => {
      resumeBtn.disabled = true;
      const res = await api.launchAgent({
        client: normClient,
        sessionId: s.id,
        project: s.project || "",
        mode: "resume",
      });
      actions.toast?.({
        title: res?.ok ? (res.message || "已在终端恢复会话") : "终端续会失败",
        detail: res?.ok ? (res.command || "") : (res?.error || ""),
        kind: res?.ok ? "ok" : "bad",
      });
      setTimeout(() => { resumeBtn.disabled = false; }, 900);
    });
    actRow.append(resumeBtn);
  }
  if (s.project) {
    const dirBtn = el("button", "mh-btn ghost xs", "打开目录");
    dirBtn.type = "button";
    dirBtn.addEventListener("click", async () => {
      const res = await api.launchAgent({ client: normClient, project: s.project, mode: "folder" });
      if (!res?.ok) actions.toast?.({ title: "打开目录失败", detail: res?.error || "", kind: "bad" });
    });
    actRow.append(dirBtn);
  }
  const copyBtn = el("button", "mh-btn ghost xs", "复制 ID");
  copyBtn.type = "button";
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(s.id);
      actions.toast?.({ title: "已复制会话 ID", detail: s.id, kind: "ok" });
    } catch {
      actions.toast?.({ title: "会话 ID", detail: s.id, kind: "info" });
    }
  });
  actRow.append(copyBtn);
  const forkBtn = el("button", "mh-btn ghost xs", "分叉 (Fork)");
  forkBtn.type = "button";
  forkBtn.addEventListener("click", async () => {
    forkBtn.disabled = true;
    const res = await collabApi.collabSession({
      action: "fork",
      sourceSessionId: s.id,
      client: normClient,
      folder: s.project || s.folder || "",
      title: `分叉 · ${String(s.title || s.id).slice(0, 20)}`,
    });
    forkBtn.disabled = false;
    await actions.refreshCollab?.();
    actions.toast?.({
      title: res?.ok ? "已创建会话分叉记录" : "分叉失败",
      detail: res?.ok ? `新分支 ID: ${res.session?.id || ""}` : (res?.error || ""),
      kind: res?.ok ? "ok" : "bad",
    });
  });
  const delBtn = el("button", "mh-btn danger xs", "删除/隐藏");
  delBtn.type = "button";
  delBtn.addEventListener("click", async () => {
    const res = await collabApi.collabSession({ action: "delete", sessionId: s.id });
    if (res?.ok) {
      store.selectedSessionId = null;
      loadedDetailId = null;
      await actions.refreshCollab?.();
      actions.toast?.({ title: "已隐藏该会话", detail: "可点击右上角「恢复已隐藏」随时找回。", kind: "info" });
    } else {
      actions.toast?.({ title: "操作失败", detail: res?.error || "", kind: "bad" });
    }
  });
  actRow.append(forkBtn, delBtn);
  hBody.append(actRow);
  head.append(hBody);
  frag.append(head);

  // 该会话的待审批 / 提问卡（直接在会话详情内闭环应答，无需来回切页）
  const matchingAsks = (store.channel?.asks ?? []).filter(
    (a) => !a.answered && (a.sessionId === s.id || String(a.sessionId || "").endsWith(":" + s.id)),
  );
  if (matchingAsks.length) {
    const askSec = el("div", "insp-asks");
    for (const a of matchingAsks) {
      askSec.append(askCard(a, {
        sessions: store.state?.sessions ?? [],
        onAnswered: () => setTimeout(() => actions.refreshChannel?.(), 450),
      }));
    }
    frag.append(askSec);
  }

  // 真值依据（已修复 session-detail.mjs 透传 evidence）
  const ev = s.evidence;
  const src = s.source;
  const evBits = [];
  if (src?.kind) evBits.push("source=" + src.kind);
  if (ev?.rule) evBits.push("rule=" + ev.rule);
  if (Number.isFinite(ev?.seq)) evBits.push("seq=" + ev.seq);
  if (ev?.mode) evBits.push("mode=" + ev.mode);
  if (s.pending?.since) evBits.push("等待 " + ago(s.pending.since));
  if (evBits.length) frag.append(el("div", "insp-evidence", "状态依据 · " + evBits.join(" · ")));

  // 会话 Token 时序
  const tokSec = el("div");
  if (data.tokens?.buckets?.length) {
    const t = data.tokens.totals;
    tokSec.append(el("div", "kpi-k", `近 ${data.tokens.hours}h 用量 · 输入 ${shortNum(t.in)} · 输出 ${shortNum(t.out)} · 缓存读 ${shortNum(t.cacheRead)}`));
    const bars = el("div", "insp-bars");
    const peak = Math.max(1, ...data.tokens.buckets.map((b) => b.in + b.out));
    for (const b of data.tokens.buckets) {
      const c = el("div", "bcol");
      const i = el("i");
      i.style.height = Math.max(4, Math.round(((b.in + b.out) / peak) * 100)) + "%";
      c.append(i);
      attachTooltip(c, `${new Date(b.at).toLocaleString()}\n输入 ${shortNum(b.in)} · 输出 ${shortNum(b.out)}`);
      bars.append(c);
    }
    tokSec.append(bars);
    const axis = el("div", "chart-axis");
    const firstAt = data.tokens.buckets[0]?.at;
    const lastAt = data.tokens.buckets[data.tokens.buckets.length - 1]?.at;
    const fmtT = (ms) => ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    axis.append(
      el("span", "", `${fmtT(firstAt)} · ${data.tokens.buckets.length} 个时段`),
      el("span", "", `峰值 ${shortNum(peak)} · ${fmtT(lastAt)}`),
    );
    tokSec.append(axis);
  } else {
    tokSec.append(el("div", "kpi-k", "近 24h 用量：暂无单会话转录统计"));
  }
  frag.append(tokSec);

  // 消息线程
  const mSec = el("div");
  mSec.append(el("div", "kpi-k", `协作消息（${data.messages?.length ?? 0}）`));
  if (!data.messages?.length) {
    const none = el("div", "muted", "暂无与该会话往来的跨 Agent 消息。");
    none.style.fontSize = "11.5px";
    none.style.marginTop = "4px";
    mSec.append(none);
  } else {
    const ul = el("ul", "thread");
    for (const m of data.messages) {
      const li = el("li");
      li.append(
        el("span", "", m.direction === "out" ? "→" : "←"),
        el("span", "peer", (m.direction === "out" ? "发给 " : "来自 ") + (m.peerTitle || "?")),
        el("span", "mh-pill", m.state),
        el("span", "muted tabular", ago(m.at)),
      );
      ul.append(li);
    }
    mSec.append(ul);
  }
  frag.append(mSec);

  // 统一回话框
  frag.append(buildUnifiedComposer(s, channelOnline));
  host.replaceChildren(frag);
}

export function renderSessionsView(body, actEl, ctx) {
  const { store, viewChanged, sessions } = ctx;
  const channelOnline = !!store.channel?.channel?.online;

  // 只在切换进视图时挂载骨架，搜索框永不因轮询被销毁
  if (viewChanged || !refs || !body.contains(refs.root)) {
    loadedDetailId = null;
    const root = el("div", "sessions-split");
    const left = el("div", "s-pane");
    const toolbar = el("div", "s-toolbar");

    const input = el("input", "s-search");
    input.type = "search";
    input.placeholder = "搜索会话标题、项目目录或客户端…";
    input.value = searchQuery;
    let timer = null;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        searchQuery = input.value;
        page = 0;
        updateList(ctx);
      }, 120);
    });

    const filters = el("div", "s-filters");
    toolbar.append(input, filters);

    const list = el("div", "s-list");
    const pager = el("div", "s-pager");
    left.append(toolbar, list, pager);

    const right = el("div", "s-pane");
    const inspector = el("div", "inspector");
    right.append(inspector);

    root.append(left, right);
    body.replaceChildren(root);
    refs = { root, input, filters, list, pager, inspector };
  }

  const allAgents = store.agents?.agents ?? [];
  const installedCount = allAgents.filter((a) => a.installed).length;
  const agentSummary = allAgents.length ? ` · 已检测 ${installedCount}/${allAgents.length} 个宿主 Agent` : "";
  const hiddenCount = (store.collab?.hiddenSessionIds ?? []).length;
  const newBtn = el("button", "mh-btn primary xs", showNewSessionForm ? "收起新建" : "+ 新建会话");
  newBtn.type = "button";
  newBtn.addEventListener("click", () => { showNewSessionForm = !showNewSessionForm; renderSessionsView(body, actEl, ctx); });
  const actNodes = [el("span", "muted tabular", `可见 ${sessions.length} / 总计 ${store.state?.total ?? sessions.length}${agentSummary}`), newBtn];
  if (hiddenCount > 0) {
    const restoreBtn = el("button", "mh-btn ghost xs", `恢复已隐藏 (${hiddenCount})`);
    restoreBtn.type = "button";
    restoreBtn.addEventListener("click", async () => {
      await collabApi.collabSession({ action: "restore" });
      await ctx.actions.refreshCollab?.();
      ctx.actions.toast?.({ title: "已恢复全部隐藏会话", kind: "ok" });
    });
    actNodes.push(restoreBtn);
  }
  actEl.replaceChildren(...actNodes);

  let formSlot = refs.root.parentElement?.querySelector(".new-session-bar");
  if (showNewSessionForm && !formSlot) {
    formSlot = el("div", "new-session-bar collab-form");
    const cSel = el("select", "collab-input");
    for (const cid of ["claude", "codex", "opencode", "gemini", "qwen", "mimocode"]) {
      const o = el("option", "", clientMeta(cid).name);
      o.value = cid;
      cSel.append(o);
    }
    const fIn = el("input", "collab-input");
    fIn.placeholder = "项目目录绝对路径（可选）";
    const pIn = el("input", "collab-input");
    pIn.placeholder = "首条任务提示词（可选，留空仅登记）";
    const goBtn = el("button", "mh-btn primary xs", "创建并启动");
    goBtn.type = "button";
    goBtn.addEventListener("click", async () => {
      goBtn.disabled = true;
      const out = await collabApi.collabSession({ action: "create", client: cSel.value, folder: fIn.value.trim(), prompt: pIn.value.trim() });
      goBtn.disabled = false;
      if (!out?.ok) { ctx.actions.toast?.({ title: "新建会话失败", detail: out?.error || "", kind: "bad" }); return; }
      showNewSessionForm = false;
      formSlot?.remove();
      await ctx.actions.refreshCollab?.();
      ctx.actions.toast?.({ title: `已新建 ${clientMeta(cSel.value).short} 会话`, detail: out.session?.id || "", kind: "ok" });
    });
    formSlot.append(cSel, fIn, pIn, goBtn);
    body.prepend(formSlot);
  } else if (!showNewSessionForm && formSlot) {
    formSlot.remove();
  }
  updateList(ctx);

  // 自动选中深链会话或首条活跃会话
  if (!store.selectedSessionId && sessions.length) {
    store.selectedSessionId = sessions[0].id;
  }
  paintInspector(store.selectedSessionId, ctx);
}

function updateList(ctx) {
  if (!refs) return;
  const { store, sessions } = ctx;
  const channelOnline = !!store.channel?.channel?.online;

  // 筛选胶囊
  const clients = [...new Set(sessions.map((s) => s.client))];
  refs.filters.replaceChildren();
  const addChip = (label, active, onClick, dotColor = "") => {
    const b = el("button", "chip-btn" + (active ? " on" : ""));
    b.type = "button";
    if (dotColor) {
      const dot = el("i", "chip-dot");
      dot.style.background = dotColor;
      b.append(dot);
    }
    b.append(document.createTextNode(label));
    b.addEventListener("click", onClick);
    refs.filters.append(b);
  };
  addChip("全部", filterClient === "all", () => { filterClient = "all"; page = 0; updateList(ctx); });
  for (const cid of clients) {
    const cm = clientMeta(cid);
    addChip(cm.short, filterClient === cid, () => { filterClient = cid; page = 0; updateList(ctx); }, cm.color);
  }
  addChip("仅在跑", filterState === "running", () => { filterState = filterState === "running" ? "all" : "running"; page = 0; updateList(ctx); });
  addChip("仅等你", filterState === "waiting", () => { filterState = filterState === "waiting" ? "all" : "waiting"; page = 0; updateList(ctx); });

  let rows = sessions;
  if (filterClient !== "all") rows = rows.filter((s) => s.client === filterClient);
  if (filterState === "running") rows = rows.filter((s) => s.state === "running");
  if (filterState === "waiting") rows = rows.filter((s) => !!s.pending);
  const q = searchQuery.trim().toLowerCase();
  if (q) {
    rows = rows.filter((s) =>
      String(s.title ?? "").toLowerCase().includes(q) ||
      String(s.project ?? "").toLowerCase().includes(q) ||
      String(s.folder ?? "").toLowerCase().includes(q) ||
      String(s.client ?? "").toLowerCase().includes(q));
  }

  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (page >= pages) page = pages - 1;
  const slice = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  refs.list.replaceChildren();
  if (!slice.length) {
    refs.list.append(el("div", "empty-box", "没有匹配的会话。试试清空搜索词或切换筛选条件。"));
  } else {
    for (const s of slice) {
      const meta = clientMeta(s.client);
      const stateCls = s.pending ? " is-waiting" : s.state === "running" ? " is-running" : "";
      const row = el("div", `s-row${stateCls}${store.selectedSessionId === s.id ? " selected" : ""}`);
      row.style.setProperty("--eng-color", meta.color);
      row.addEventListener("click", () => {
        store.selectedSessionId = s.id;
        loadedDetailId = null;
        updateList(ctx);
        paintInspector(s.id, ctx);
      });
      row.append(agentAvatar(s.client, 24));
      const mid = el("div");
      mid.style.minWidth = "0";
      const titleLine = el("div", "s-row-title-line");
      const platPill = el("span", "s-plat-pill", clientBadgeText(s.client, 8));
      platPill.style.setProperty("--eng-color", meta.color);
      titleLine.append(platPill, el("div", "s-row-title", s.title || s.id));
      mid.append(titleLine);
      const srcMap = { events: "事件流", tap: "实时流", transcript: "转录", registry: "签到", mtime: "脉冲", none: "静态" };
      const srcLabel = srcMap[s.source?.kind] || "";
      mid.append(el("div", "s-row-sub privacy-blur", [srcLabel, s.folder || s.project].filter(Boolean).join(" · ")));
      row.append(mid);

      const end = el("div", "s-row-end");
      if (s.pending) {
        end.append(el("span", "mh-pill warn", s.pending?.kind === "question" ? "等你回答" : "待审批"));
      } else if (s.state === "running") {
        const act = s.truth?.activity;
        const stageText = act?.kind === "tool" && act?.tool
          ? `工具·${String(act.tool).slice(0, 8)}`
          : act?.kind === "thinking"
            ? "思考中"
            : "工作中";
        end.append(equalizer("var(--ok)"), el("span", "mh-pill ok", stageText));
      } else {
        const ts = s.evidence?.mtimeMs || s.recent?.lastWriteMs || s.mtimeMs;
        const recentDone = ts && Date.now() - ts < 3 * 60_000;
        const pill = el("span", recentDone ? "mh-pill live" : "mh-pill", recentDone ? "刚完成" : phaseText(s));
        if (s.source?.kind === "mtime") pill.title = "基于文件最近活跃时间估算";
        end.append(pill);
        if (s.source?.kind === "registry" && s.presence === "online") {
          const badge = srcBadge(s);
          if (badge) end.append(badge);
        }
      }
      row.append(end);
      refs.list.append(row);
    }
  }

  refs.pager.hidden = pages <= 1;
  refs.pager.replaceChildren();
  if (pages > 1) {
    const prev = el("button", "mh-btn ghost", "‹ 上一页");
    prev.type = "button";
    prev.disabled = page === 0;
    prev.addEventListener("click", () => { page--; updateList(ctx); });
    const next = el("button", "mh-btn ghost", "下一页 ›");
    next.type = "button";
    next.disabled = page >= pages - 1;
    next.addEventListener("click", () => { page++; updateList(ctx); });
    refs.pager.append(prev, el("span", "tabular", `${page + 1} / ${pages}`), next);
  }
}
