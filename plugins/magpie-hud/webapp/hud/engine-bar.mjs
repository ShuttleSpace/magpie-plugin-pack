// 多 Engine 状态聚合与圆形徽标组件：供常规屏悬浮条、竖状侧边屏、刘海屏双翼与互动桌宠共用。
import { attachTooltip, el, equalizer } from "../shared/components.mjs";
import { brandSvg, clientBadgeText, clientMeta } from "../shared/icons.mjs";
import { bindGestures } from "./interaction.mjs";

const STATUS_RANK = { waiting: 0, working: 1, done: 2, online: 3, idle: 4, offline: 5 };
// 真工作优先：默认仅让「待审批 / 真实活跃工作中 / 3分钟内刚完成」自动上屏；
// 仅检测到后台进程存在（online，runningSessions === 0）不再冒充活跃上屏，收纳进抽屉「已打开·空闲」。
const ACTIVE_STATUSES = new Set(["waiting", "working", "done"]);
const NON_AGENT_UTILITIES = new Set(["obsidian"]);
const RECENT_DONE_MS = 3 * 60_000;

function sourceKindLabel(kind, runningProc) {
  if (kind === "events" || kind === "tap") return "事件流";
  if (kind === "transcript") return "转录真值";
  if (kind === "registry") return "心跳签到";
  if (kind === "mtime") return "文件脉冲";
  return runningProc ? "仅进程" : "静态目录";
}

function buildWorkProof(engine, now) {
  const s = engine.latestSession;
  const lastWriteMs = engine.sessionLatestMs || s?.recent?.lastWriteMs || s?.mtimeMs || 0;
  const ageSec = lastWriteMs > 0 ? Math.max(0, Math.round((now - lastWriteMs) / 1000)) : null;
  const rawKind = s?.source?.kind ?? "none";
  const verified = Boolean(s?.source?.verified || engine.waitingCount > 0);
  const act = s?.truth?.activity;
  const actTool = act?.tool || act?.name || s?.pending?.toolName || "";
  const actSummary = act?.summary || act?.command || act?.file || "";
  const folder = s?.folder || (s?.project ? String(s.project).split(/[\\/]/).filter(Boolean).pop() : "");
  const title = s?.title || "";

  let stage = "空闲";
  if (engine.status === "waiting") {
    stage = actTool ? `等审批 · ${actTool}` : "等你审批/回答";
  } else if (engine.status === "working") {
    if (act?.kind === "tool" || actTool) stage = `调工具 · ${actTool || "执行中"}`;
    else if (act?.kind === "thinking") stage = "思考推理中";
    else stage = "活跃生成中";
  } else if (engine.status === "done") {
    stage = "刚完成";
  } else if (engine.status === "online") {
    stage = "进程挂机·无活跃任务";
  }

  const summary = actSummary || title || (folder ? `目录 ${folder}` : "") || (engine.magpieModel ? `模型 ${engine.magpieModel}` : "");
  const ageText = ageSec == null
    ? "无近期写入"
    : ageSec < 60
      ? `${ageSec}s 前写入`
      : ageSec < 3600
        ? `${Math.round(ageSec / 60)}m 前写入`
        : ageSec < 86400
          ? `${Math.round(ageSec / 3600)}h 前写入`
          : `${Math.round(ageSec / 86400)}天前写入`;

  return {
    stage,
    summary: String(summary || "").slice(0, 64),
    folder,
    ageSec,
    ageText,
    sourceKind: rawKind,
    sourceLabel: sourceKindLabel(rawKind, engine.runningProc),
    verified,
  };
}

function normalizeClientId(id) {
  if (id === "deepseek") return "dsh";
  return String(id || "").toLowerCase();
}

/**
 * 汇总本机所有候选 Engine 的实时态势，默认仅显示「运行中 / 刚完成 / 等审批 + 用户钉选常驻」，
 * 未运行的已安装 Engine 收入展开抽屉，保持桌面 HUD 极简清爽。
 */
export function resolveHudEngines({ agents, state, channel, settings } = {}) {
  const agentList = Array.isArray(agents?.agents) ? agents.agents : [];
  const sessions = Array.isArray(state?.sessions) ? state.sessions : [];
  const byClient = state?.byClient && typeof state.byClient === "object" ? state.byClient : {};
  const asks = (channel?.asks ?? []).filter((a) => !a.answered);
  const liveChSessions = Array.isArray(channel?.sessions) ? channel.sessions.filter((s) => s.live) : [];

  const map = new Map();

  const ensure = (rawId, seed = {}) => {
    const id = normalizeClientId(rawId);
    if (!id) return null;
    let cur = map.get(id);
    if (!cur) {
      const meta = clientMeta(id);
      cur = {
        id,
        name: seed.name || meta.name || id,
        short: meta.short || seed.name || id,
        color: meta.color || "#6384ff",
        installed: Boolean(seed.installed),
        runningProc: Boolean(seed.running),
        active: Boolean(seed.active),
        pinned: false,
        magpieModel: seed.magpieModel || "",
        hostSynced: Boolean(seed.hostSynced),
        scanner: Boolean(seed.scanner),
        totalSessions: 0,
        runningSessions: 0,
        waitingCount: 0,
        latestMs: seed.lastActiveMs || 0,
        sessionLatestMs: 0,
        latestSession: null,
        status: "offline",
      };
      map.set(id, cur);
    } else {
      if (seed.name && cur.name === id) cur.name = seed.name;
      if (seed.installed) cur.installed = true;
      if (seed.running) cur.runningProc = true;
      if (seed.active) cur.active = true;
      if (seed.magpieModel) cur.magpieModel = seed.magpieModel;
      if (seed.hostSynced) cur.hostSynced = true;
      if (seed.scanner) cur.scanner = true;
      if ((seed.lastActiveMs || 0) > cur.latestMs) cur.latestMs = seed.lastActiveMs;
    }
    return cur;
  };

  // 1. 先灌入检测到的本机 Agent（跳过纯 WSL/衍生条目以免 HUD 重复，基础 ID 仍保留）
  for (const a of agentList) {
    if (!a?.id || a.id === "magpie") continue;
    if (a.id.includes("@wsl:") || a.id.includes("#")) continue;
    ensure(a.id, a);
  }

  // 2. 合并全量 byClient 统计（突破 80 条会话截断）
  for (const [cid, info] of Object.entries(byClient)) {
    const e = ensure(cid, { installed: true, scanner: true });
    if (!e) continue;
    e.totalSessions = Math.max(e.totalSessions, Number(info.total || 0));
    e.runningSessions = Math.max(e.runningSessions, Number(info.running || 0));
    e.waitingCount = Math.max(e.waitingCount, Number(info.waiting || 0));
    const ms = Number(info.latestMs || 0);
    if (ms > e.sessionLatestMs) e.sessionLatestMs = ms;
    if (ms > e.latestMs) e.latestMs = ms;
  }

  // 3. 关联最新会话对象（供一键跳转/聚焦）
  for (const s of sessions) {
    const e = ensure(s.client, { installed: true });
    if (!e) continue;
    const ms = s.mtimeMs || s.recent?.lastWriteMs || 0;
    if (ms > e.sessionLatestMs) e.sessionLatestMs = ms;
    if (ms > e.latestMs) e.latestMs = ms;
    if (!e.latestSession || ms > (e.latestSession.mtimeMs || 0)) {
      e.latestSession = s;
    }
    if (s.pending) e.waitingCount = Math.max(e.waitingCount, 1);
  }

  // 4. 合并实时审批/提问通道（最高优先级）
  for (const a of asks) {
    const sidClient = String(a.sessionId || "").includes(":") ? a.sessionId.split(":")[0] : "";
    const hostClient = a.host === "magpie-demo" ? (sidClient || "claude") : (sidClient || a.host || "dsh");
    const e = ensure(hostClient, { installed: true });
    if (!e) continue;
    e.waitingCount++;
  }
  for (const ls of liveChSessions) {
    const cid = ls.host === "claude" ? "claude" : "dsh";
    const e = ensure(cid, { installed: true });
    if (e) e.runningProc = true;
  }

  // 5. 计算最终六态状态机：waiting > working > done(仅依据真实会话3分钟内写入) > online(已开·空闲挂机) > idle > offline
  const now = Date.now();
  const pinnedIds = new Set((Array.isArray(settings?.hudPinnedAgents) ? settings.hudPinnedAgents : []).map(normalizeClientId).filter(Boolean));
  for (const e of map.values()) {
    e.pinned = pinnedIds.has(e.id);
    if (e.waitingCount > 0) {
      e.status = "waiting";
    } else if (e.runningSessions > 0) {
      e.status = "working";
    } else if (e.sessionLatestMs && now - e.sessionLatestMs < RECENT_DONE_MS && e.totalSessions > 0) {
      e.status = "done";
    } else if (e.runningProc) {
      e.status = "online";
    } else if (e.totalSessions > 0 || (e.latestMs && now - e.latestMs < 7 * 86_400_000)) {
      e.status = "idle";
    } else {
      e.status = "offline";
    }
    e.proof = buildWorkProof(e, now);
  }

  // 6. 决定哪些 Engine 上屏以及排序
  const userList = Array.isArray(settings?.hudAgents) ? settings.hudAgents.map(normalizeClientId).filter(Boolean) : [];
  const maxEngines = Math.min(12, Math.max(2, Number(settings?.hudMaxEngines ?? 6)));
  const onlyActive = settings?.hudShowOnlyActive !== false;
  const includeBgProcs = settings?.hudShowBackgroundProcs === true;
  const isEligibleActive = (e) => ACTIVE_STATUSES.has(e.status) || (includeBgProcs && e.status === "online");

  const byRank = (a, b) =>
    (STATUS_RANK[a.status] - STATUS_RANK[b.status]) ||
    (Number(b.pinned) - Number(a.pinned)) ||
    (b.sessionLatestMs - a.sessionLatestMs) ||
    (Number(b.runningProc) - Number(a.runningProc)) ||
    (b.totalSessions - a.totalSessions) ||
    a.name.localeCompare(b.name);

  let selected = [];
  if (onlyActive) {
    const chosen = new Map();
    const order = userList.length ? userList : [...map.keys()];
    for (const id of order) {
      const e = map.get(id);
      if (!e) continue;
      if (NON_AGENT_UTILITIES.has(e.id) && !e.pinned && !userList.includes(e.id)) continue;
      if (isEligibleActive(e) || e.pinned) chosen.set(e.id, e);
    }
    for (const e of map.values()) {
      if (NON_AGENT_UTILITIES.has(e.id) && !e.pinned && !userList.includes(e.id)) continue;
      if ((isEligibleActive(e) || e.pinned) && !chosen.has(e.id)) chosen.set(e.id, e);
    }
    selected = [...chosen.values()].sort(byRank);
  } else if (userList.length > 0) {
    for (const id of userList) {
      const hit = ensure(id, { installed: true });
      if (hit) selected.push(hit);
    }
    for (const e of map.values()) {
      if ((e.waitingCount > 0 || e.pinned) && !selected.some((x) => x.id === e.id)) {
        selected.unshift(e);
      }
    }
  } else {
    const candidates = [...map.values()].filter((e) => e.installed || e.totalSessions > 0 || e.waitingCount > 0 || e.runningProc || e.pinned);
    candidates.sort(byRank);
    selected = candidates;
  }

  const shown = selected.slice(0, maxEngines);
  const shownIds = new Set(shown.map((e) => e.id));
  const backgroundProcs = [...map.values()]
    .filter((e) => e.status === "online" && !shownIds.has(e.id) && !NON_AGENT_UTILITIES.has(e.id))
    .sort(byRank);
  const bgIds = new Set(backgroundProcs.map((e) => e.id));
  const inactiveInstalled = [...map.values()]
    .filter((e) => e.installed && !shownIds.has(e.id) && !bgIds.has(e.id) && !NON_AGENT_UTILITIES.has(e.id))
    .sort(byRank)
    .slice(0, 8);

  return {
    all: [...map.values()].sort(byRank),
    shown,
    backgroundProcs,
    inactiveInstalled,
    activeCount: [...map.values()].filter((e) => ACTIVE_STATUSES.has(e.status)).length,
  };
}

export const STATUS_LEGEND = [
  { status: "waiting", label: "待处理", color: "#f59e0b" },
  { status: "working", label: "工作中", color: "#34d399" },
  { status: "done", label: "刚完成", color: "#38bdf8" },
  { status: "online", label: "已开待命", color: "#2dd4bf", hollow: true },
  { status: "idle", label: "空闲", color: "#64748b" },
];

export function statusLabel(status) {
  if (status === "waiting") return "等你处理";
  if (status === "working") return "工作中";
  if (status === "done") return "刚完成";
  if (status === "online") return "已开·待命";
  if (status === "idle") return "空闲";
  return "未启动";
}

export function compactStatusText(engine) {
  if (!engine) return "";
  if (engine.waitingCount > 0) return `待批${engine.waitingCount}`;
  if (engine.status === "working") {
    const stage = engine.proof?.stage || "";
    if (stage.includes("思考")) return "思考";
    if (stage.includes("调工具")) return "工具";
    return engine.runningSessions > 1 ? `跑${engine.runningSessions}` : "运行";
  }
  if (engine.status === "done") return "完成";
  if (engine.status === "online") return "待命";
  if (engine.status === "idle") return "空闲";
  return "";
}

/**
 * 渲染单个多 Engine 芯片（支持单击聚焦 / 双击前置启动 / 长按快捷直发 / 右键专属菜单）。
 * 强平台区分：所有形态均展示专属品牌配色微标 + 清晰平台短名 + 鲜明状态指示。
 */
export function buildEngineChip(engine, {
  selected = false,
  size = 24,
  showLabel = false,
  vertical = false,
  compact = false,
  onSelect,
  onLaunch,
  onHold,
  onContextMenu,
} = {}) {
  const cls = [
    "eng-chip",
    `st-${engine.status}`,
    selected ? "selected" : "",
    showLabel && !vertical ? "labeled" : "",
    vertical ? "vertical" : "",
    compact ? "compact" : "",
    engine.pinned ? "pinned" : "",
  ].filter(Boolean).join(" ");

  const btn = el("button", cls);
  btn.type = "button";
  btn.style.setProperty("--eng-color", engine.color);
  btn.style.setProperty("--eng-size", `${size}px`);
  btn.dataset.engine = engine.id;
  btn.dataset.status = engine.status;

  const avatarWrap = el("span", "eng-avatar-wrap");
  const halo = el("span", "eng-halo");
  const core = el("span", "eng-core");
  const icon = brandSvg(engine.id, Math.round(size * (showLabel || vertical ? 0.6 : 0.58)));
  core.append(icon);
  avatarWrap.append(halo, core);

  // 状态微标：待办数 / 工作律动 / 刚完成蓝点 / 已开待命空心环 / 空闲灰点
  if (engine.waitingCount > 0) {
    avatarWrap.append(el("span", "eng-badge warn", String(engine.waitingCount)));
  } else if (engine.status === "working") {
    const b = el("span", "eng-badge live");
    if (engine.runningSessions > 1) {
      b.append(el("span", "eng-run-cnt", String(engine.runningSessions)));
    } else {
      b.append(equalizer("#05140e"));
    }
    avatarWrap.append(b);
  } else if (engine.status === "done") {
    avatarWrap.append(el("span", "eng-dot done"));
  } else if (engine.status === "online") {
    avatarWrap.append(el("span", "eng-dot online"));
  } else if (engine.status === "idle") {
    avatarWrap.append(el("span", "eng-dot idle"));
  }

  btn.append(avatarWrap);

  const badgeName = clientBadgeText(engine.id, vertical ? 4 : (compact ? 6 : 8));
  if (vertical) {
    btn.append(el("span", "eng-vlbl", badgeName));
  } else if (showLabel) {
    btn.append(el("span", "eng-lbl", badgeName));
    if (!compact) {
      const stTxt = compactStatusText(engine);
      if (stTxt && (engine.status === "waiting" || engine.status === "working" || engine.status === "done")) {
        btn.append(el("span", `eng-st-tag st-${engine.status}`, stTxt));
      }
    }
  }

  bindGestures(btn, {
    stopPropagation: true,
    holdMs: 320,
    onClick: () => onSelect?.(engine),
    onDblClick: () => onLaunch?.(engine),
    onHoldStart: () => onHold?.(engine),
    onContextMenu: () => onContextMenu?.(engine),
  });

  const proof = engine.proof;
  const tip = [
    `${engine.name} · ${proof?.stage || statusLabel(engine.status)}${engine.pinned ? " · 已钉选" : ""}`,
    proof?.summary ? `任务: ${proof.summary}` : null,
    engine.waitingCount > 0 ? `${engine.waitingCount} 项审批/提问等你处理` : null,
    engine.runningSessions > 0 ? `${engine.runningSessions} 个会话进行中` : null,
    proof ? `证据来源: ${proof.sourceLabel} · ${proof.ageText}` : null,
    engine.magpieModel ? `模型: ${engine.magpieModel}` : null,
    "单击聚焦 · 双击切窗口 · 长按快捷指令 · 右键菜单",
  ].filter(Boolean).join("\n");
  btn.title = tip;
  attachTooltip(btn, tip);

  return btn;
}
