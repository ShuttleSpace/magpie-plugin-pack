// 互动桌宠「小鹊（Pip）」独立窗口控制器 v3.0
// 融合 dsh-pet 物理手感与日常伴侣能力 + agent-hud-open 实时多引擎遥测：
//   1. Q 弹物理挤压反馈（点击 / 摸头 / 唤醒 / 勾销待办 / 审批完成，合成层零重排）；
//   2. 阻尼眼神追踪（d / (d + 120) 衰减，指针静止 1.5s 自动休眠零 CPU）；
//   3. 6 档工作状态联动 + 睡觉勿扰模式（S 键 / 浮坞 / 单击唤醒）；
//   4. 桌面常驻待办清单（D 键 / 管家与待办双标签切换 / 优先级 / 实时同步）；
//   5. 零闪烁渲染指纹 + 输入态焦点保护 + ETag 304 秒回。
import { api, pageUrl } from "../shared/api.mjs";
import { agentAvatar, askCard, attachTooltip, el } from "../shared/components.mjs";
import { effectiveTheme, fmtMoney, quotaMetric, shortNum, shortUntil, until, upcomingResets } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { dispatchAlert } from "../shared/notify-center.mjs";
import { playSound } from "../shared/sound.mjs";
import { mountCarousel, stopCarousel } from "../hud/adaptive.mjs";
import { resolveHudEngines, statusLabel } from "../hud/engine-bar.mjs";
import { buildPetSvg, PET_SKIN_META } from "./skins.mjs";

const root = document.getElementById("pet-root");
const params = new URLSearchParams(location.search);

const bridge = (() => {
  try {
    if (typeof window.ipc?.postMessage === "function") {
      return { ok: true, post: (msg) => window.ipc.postMessage(JSON.stringify(msg)) };
    }
  } catch { /* ignore */ }
  return { ok: false, post: () => {} };
})();

let store = {
  state: null,
  quotas: null,
  tokens: null,
  channel: null,
  settings: null,
  agents: null,
  recommendations: null,
  intelResets: null,
  todos: { items: [], openCount: 0, highCount: 0, total: 0 },
  offline: false,
};

let cardOpen = params.get("ring") === "1" || params.get("card") === "1";
let activeTab = "ops"; // "ops"（管家） | "todos"（待办）
let menuOpen = false;
let readySignaled = false;
let sseConnected = false;
let chitchat = "";
let chitchatTimer = null;
let blurTimer = null;
let happyUntil = 0;
let lastActivityAt = Date.now();
let seenAskIds = new Set();
let baselineDone = false;
let seenForecastIds = new Set();
let forecastBaselineDone = false;
let lastRenderSig = "";
let deferredRender = false;
let todoPriority = "normal";

// 阻尼眼动追踪状态（静止 1.5s 自动停止 rAF，空闲 0% CPU）
let gazeTarget = { x: 0, y: 0 };
let gazeCurrent = { x: 0, y: 0 };
let gazeLastMoveAt = 0;
let gazeRaf = null;

function stepGaze() {
  gazeRaf = null;
  const now = performance.now();
  const active = now - gazeLastMoveAt < 1500;
  const tx = active ? gazeTarget.x : 0;
  const ty = active ? gazeTarget.y : 0;
  gazeCurrent.x += (tx - gazeCurrent.x) * 0.22;
  gazeCurrent.y += (ty - gazeCurrent.y) * 0.22;
  const pupils = root.querySelector(".pet-pupils");
  if (pupils) {
    pupils.style.transform = `translate(${gazeCurrent.x.toFixed(2)}px, ${gazeCurrent.y.toFixed(2)}px)`;
  }
  if (active || Math.abs(gazeCurrent.x) > 0.05 || Math.abs(gazeCurrent.y) > 0.05) {
    gazeRaf = requestAnimationFrame(stepGaze);
  }
}

window.addEventListener("pointermove", (ev) => {
  const sprite = root.querySelector(".pet-sprite-wrap");
  if (!sprite) return;
  const rect = sprite.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = ev.clientX - cx;
  const dy = ev.clientY - cy;
  const dist = Math.hypot(dx, dy);
  const factor = dist > 0 ? (dist / (dist + 120)) * 2.6 : 0;
  gazeTarget = {
    x: dist > 0 ? (dx / dist) * factor : 0,
    y: dist > 0 ? (dy / dist) * factor : 0,
  };
  gazeLastMoveAt = performance.now();
  if (!gazeRaf) gazeRaf = requestAnimationFrame(stepGaze);
}, { passive: true });

// Q 弹物理挤压曲线（移植自 dsh-pet squashScale，Web Animations 合成层执行）
function triggerSquash(depth = 0.84) {
  const target = root.querySelector(".pet-sprite-wrap");
  if (!target || typeof target.animate !== "function") return;
  const sx = 1 + (1 - depth) * 0.65;
  target.animate(
    [
      { transform: "scale(1, 1)" },
      { transform: `scale(${sx.toFixed(3)}, ${depth.toFixed(3)})`, offset: 0.36 },
      { transform: "scale(0.95, 1.07)", offset: 0.72 },
      { transform: "scale(1, 1)" },
    ],
    { duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}

const CHITCHAT_LINES = [
  "啾啾！我在盯着所有本地 Agent，审批与限流第一时间叫你～",
  "摸摸头电量 +100%！按 T 打开管家卡，按 D 打开待办清单哦。",
  "点任意 Agent 图标即可一键前置或启动，省去到处切窗口的麻烦～",
  "按 S 可以让我打个盹，右键随时换「星轨灵鹊」等 5 套皮肤哦。",
];

function sizePx(size) {
  if (size === "sm") return 72;
  if (size === "lg") return 104;
  return 88;
}

function resolveMood(engines, asks, petCfg, recommendations) {
  if (petCfg?.sleep && asks.length === 0) return "sleep";
  if (asks.length > 0) return "waiting";
  if (Date.now() < happyUntil) return "happy";
  const hasAlert = (recommendations?.rateLimited?.length ?? 0) > 0 || (recommendations?.atRisk?.length ?? 0) > 0;
  if (hasAlert) return "alert";
  const running = (engines?.all ?? []).some((e) => e.status === "working");
  if (running) return "working";
  if (Date.now() - lastActivityAt > 90_000) return "sleep";
  return "idle";
}

function say(text, ms = 3600) {
  if (store.settings?.pet?.sleep) return;
  chitchat = text;
  clearTimeout(chitchatTimer);
  chitchatTimer = setTimeout(() => {
    chitchat = "";
    render(true);
  }, ms);
  render(true);
}

function syncSize(wantW, wantH) {
  requestAnimationFrame(() => {
    const target = root.firstElementChild || root;
    const rect = target.getBoundingClientRect();
    const finalW = Math.max(106, Math.ceil(wantW ?? (rect.width + 12)));
    const finalH = Math.max(114, Math.ceil(wantH ?? (rect.height + 12)));
    bridge.post({ cmd: "resize_pet", w: finalW, h: finalH });
  });
}

function openDashboard() {
  const url = pageUrl("");
  if (bridge.ok) bridge.post({ cmd: "open", url });
  else window.open(url, "_blank", "noopener");
}

function openSession(id) {
  if (bridge.ok) bridge.post({ cmd: "open", id });
  else window.open(pageUrl("?session=" + encodeURIComponent(id)), "_blank", "noopener");
}

async function toggleSleepMode() {
  const curSleep = Boolean(store.settings?.pet?.sleep);
  const nextSleep = !curSleep;
  store.settings = { ...(store.settings ?? {}), pet: { ...(store.settings?.pet ?? {}), sleep: nextSleep } };
  if (nextSleep) {
    chitchat = "";
    cardOpen = false;
    menuOpen = false;
  } else {
    lastActivityAt = Date.now();
    happyUntil = Date.now() + 2000;
    chitchat = "伸个懒腰，小鹊醒来啦！";
    clearTimeout(chitchatTimer);
    chitchatTimer = setTimeout(() => { chitchat = ""; render(true); }, 2600);
  }
  render(true);
  triggerSquash(nextSleep ? 0.88 : 0.8);
  await api.saveSettings({ pet: { sleep: nextSleep } });
}

function buildTodoBody(settings) {
  const wrap = el("div", "pet-todo-wrap");
  const todos = store.todos ?? { items: [], openCount: 0, total: 0 };
  const items = Array.isArray(todos.items) ? todos.items : [];

  // 快速添加行
  const addRow = el("div", "pet-todo-add");
  const prioBtn = el("button", `pet-prio-btn${todoPriority === "high" ? " on" : ""}`, "!");
  prioBtn.type = "button";
  attachTooltip(prioBtn, todoPriority === "high" ? "高优先级（点击切换普通）" : "标记为高优先级");
  prioBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    todoPriority = todoPriority === "high" ? "normal" : "high";
    render(true);
  });

  const inp = document.createElement("input");
  inp.type = "text";
  inp.className = "pet-todo-input";
  inp.placeholder = "记一条桌面待办… (Enter 添加)";
  inp.addEventListener("mousedown", (ev) => ev.stopPropagation());

  const addBtn = el("button", "mh-btn primary xs", "添加");
  addBtn.type = "button";

  const submitTodo = async () => {
    const text = inp.value.trim();
    if (!text) return;
    inp.disabled = true;
    addBtn.disabled = true;
    const res = await api.addTodo({ text, priority: todoPriority });
    inp.disabled = false;
    addBtn.disabled = false;
    if (res?.ok) {
      inp.value = "";
      todoPriority = "normal";
      store.todos = { items: res.items, openCount: res.openCount, highCount: res.highCount, total: res.total };
      playSound("pet", settings.sound);
      render(true);
      triggerSquash(0.86);
    }
  };

  inp.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      ev.stopPropagation();
      submitTodo();
    }
  });
  addBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    submitTodo();
  });

  addRow.append(prioBtn, inp, addBtn);
  wrap.append(addRow);

  // 列表区
  if (!items.length) {
    wrap.append(el("div", "pet-todo-empty", "暂无待办事项，按 D 随时唤出小鹊记事本～"));
  } else {
    const list = el("div", "pet-todo-list");
    for (const it of items.slice(0, 12)) {
      const row = el("div", `pet-todo-item${it.done ? " is-done" : ""}${it.priority === "high" ? " is-high" : ""}`);
      const chk = el("button", `pet-todo-chk${it.done ? " on" : ""}`, it.done ? "✓" : "");
      chk.type = "button";
      chk.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const res = await api.toggleTodo(it.id);
        if (res?.ok) {
          store.todos = { items: res.items, openCount: res.openCount, highCount: res.highCount, total: res.total };
          if (res.item?.done) {
            happyUntil = Date.now() + 2000;
            playSound("complete", settings.sound);
            triggerSquash(0.82);
          }
          render(true);
        }
      });

      const txt = el("span", "pet-todo-txt", it.text);
      const del = el("button", "pet-todo-del", "×");
      del.type = "button";
      attachTooltip(del, "删除");
      del.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const res = await api.deleteTodo(it.id);
        if (res?.ok) {
          store.todos = { items: res.items, openCount: res.openCount, highCount: res.highCount, total: res.total };
          render(true);
        }
      });

      row.append(chk, txt, del);
      list.append(row);
    }
    wrap.append(list);

    const doneCount = items.filter((i) => i.done).length;
    if (doneCount > 0) {
      const bar = el("div", "pet-todo-bar");
      bar.append(el("span", "muted", `已完成 ${doneCount} 项`));
      const clr = el("button", "hd-link xs", "清理已完成");
      clr.type = "button";
      clr.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const res = await api.clearDoneTodos();
        if (res?.ok) {
          store.todos = { items: res.items, openCount: res.openCount, highCount: res.highCount, total: res.total };
          render(true);
        }
      });
      bar.append(clr);
      wrap.append(bar);
    }
  }

  return wrap;
}

function buildQuickCard({ settings, petCfg, skin, asks, engines, providers, tokens, quotas, mood }) {
  const card = el("div", "hud-glass pet-card");

  const head = el("div", "pet-chead");
  const titleText = asks.length
    ? `待处理 · ${asks.length}`
    : mood === "working"
      ? "小鹊值守"
      : "小鹊管家";
  const titleWrap = el("div", "pet-ctitle-wrap");
  titleWrap.append(el("span", `pet-mood-dot m-${mood}`), el("span", "pet-btitle", titleText));

  // 双标签切换：管家 / 待办
  const tabs = el("div", "pet-tabs");
  const openTodos = store.todos?.openCount ?? 0;
  const opsTab = el("button", `pet-tab${activeTab === "ops" ? " on" : ""}`, "管家");
  opsTab.type = "button";
  opsTab.addEventListener("click", (ev) => {
    ev.stopPropagation();
    activeTab = "ops";
    render(true);
  });
  const todoTab = el("button", `pet-tab${activeTab === "todos" ? " on" : ""}`, openTodos > 0 ? `待办 ${openTodos}` : "待办");
  todoTab.type = "button";
  todoTab.addEventListener("click", (ev) => {
    ev.stopPropagation();
    activeTab = "todos";
    render(true);
  });
  tabs.append(opsTab, todoTab);
  titleWrap.append(tabs);
  head.append(titleWrap);

  const acts = el("div", "pet-bacts");
  const skinBtn = el("button", "bar-icon-btn");
  skinBtn.type = "button";
  skinBtn.append(uiIcon("sparkles", 13));
  attachTooltip(skinBtn, "换一套小鹊皮肤");
  skinBtn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const idx = PET_SKIN_META.findIndex((s) => s.id === skin);
    const nextSkin = PET_SKIN_META[(idx + 1) % PET_SKIN_META.length];
    store.settings = { ...settings, pet: { ...petCfg, skin: nextSkin.id } };
    render(true);
    triggerSquash(0.85);
    await api.saveSettings({ pet: { skin: nextSkin.id } });
    say(`已换装「${nextSkin.name}」`, 2200);
  });

  const panelBtn = el("button", "bar-icon-btn");
  panelBtn.type = "button";
  panelBtn.append(uiIcon("external", 13));
  attachTooltip(panelBtn, "打开完整指挥台");
  panelBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDashboard();
  });

  const closeBtn = el("button", "bar-icon-btn", "×");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    cardOpen = false;
    render(true);
  });

  acts.append(skinBtn, panelBtn, closeBtn);
  head.append(acts);
  card.append(head);

  const body = el("div", "pet-cbody");

  if (activeTab === "todos" && asks.length === 0) {
    body.append(buildTodoBody(settings));
    card.append(body);
    return card;
  }

  // 1. 待审批 / 提问卡（最高优先）
  if (asks.length) {
    const askWrap = el("div", "pet-ask-list");
    for (const a of asks.slice(0, 2)) {
      askWrap.append(askCard(a, {
        sessions: store.state?.sessions ?? [],
        compact: true,
        onAnswered: () => {
          happyUntil = Date.now() + 3200;
          playSound("complete", settings.sound);
          triggerSquash(0.8);
          setTimeout(pollChannel, 450);
        },
        onOpenSession: openSession,
      }));
    }
    body.append(askWrap);
  }

  // 2. 一键直达 Agent 栏（单击即前置或启动目标应用，所见即所得）
  const list = (engines.shown?.length ? engines.shown : engines.all ?? []).slice(0, 6);
  if (list.length) {
    const engSec = el("div", "pet-sec");
    engSec.append(el("div", "pet-sec-lbl", "一键切入 Agent（单击前置/启动）"));
    const grid = el("div", "pet-eng-grid");
    for (const eng of list) {
      const btn = el("button", `pet-eng-btn st-${eng.status}`);
      btn.type = "button";
      btn.style.setProperty("--eng-color", eng.color);
      btn.append(
        agentAvatar(eng.id, 18),
        el("span", "pet-eng-name", eng.short),
        el("span", `pet-eng-st st-${eng.status}`, statusLabel(eng.status)),
      );
      attachTooltip(btn, `${eng.name} · ${statusLabel(eng.status)}\n单击前置或启动`);
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        api.launchAgent({
          client: eng.id,
          sessionId: eng.latestSession?.id || "",
          project: eng.latestSession?.project || "",
          mode: "focus",
        });
        happyUntil = Date.now() + 1800;
        triggerSquash(0.86);
        say(`正在打开 ${eng.name}…`, 2200);
      });
      grid.append(btn);
    }
    engSec.append(grid);
    body.append(engSec);
  }

  // 3. 实时遥测条：24h Token + 最紧额度 + 多 Agent 重置预告轮播
  const topQ = providers[0] ?? null;
  const allResets = upcomingResets(quotas, 10);
  const polarity = settings.quotaPolarity ?? "remaining";
  const m = topQ ? quotaMetric(topQ.usedPct, polarity) : null;

  const statsRow = el("div", "pet-stats");
  const tokStat = el("div", "pet-stat-box");
  tokStat.append(
    el("span", "pet-stat-k", "24h Token"),
    el("b", "pet-stat-v tabular privacy-blur", store.tokens?.totals ? shortNum(store.tokens.totals.total) : "—"),
    el("span", "pet-stat-sub privacy-blur", store.tokens?.cost?.usd > 0 ? fmtMoney(store.tokens.cost.usd, settings) : "本地+网关"),
  );

  const qStat = el("div", "pet-stat-box");
  qStat.append(
    el("span", "pet-stat-k", topQ ? `${clientMeta(topQ.provider).short} 额度` : "额度健康"),
    el("b", `pet-stat-v tabular ${m?.level ?? ""}`, m ? m.short : "—"),
    el("span", "pet-stat-sub", topQ?.window || "暂无限额"),
  );

  const rStat = el("div", "pet-stat-box");
  const officialAlerts = [];
  if (settings?.intel?.injectHudCarousel !== false) {
    for (const p of store.intelResets?.providers ?? []) {
      for (const f of p?.pending ?? []) {
        officialAlerts.push({
          key: `official:${p.provider}:${f.id || f.title}`,
          provider: p.provider,
          name: p.label || p.provider,
          window: f.kind === "reset_card" ? "官方重置卡" : "官方公告预告",
          isOfficialAlert: true,
          windowText: f.windowText || f.title || "即将重置",
          quote: f.quote || "",
        });
      }
    }
  }
  const resetQueue = [...officialAlerts, ...allResets];
  if (resetQueue.length > 0) {
    rStat.classList.add("is-carousel");
    mountCarousel("pet-card-reset", rStat, resetQueue, (box, item, { index, total, next }) => {
      const headRow = el("div", "pet-stat-head");
      headRow.append(el("span", "pet-stat-k", item.isOfficialAlert ? "官方预告" : "最近重置"));
      if (total > 1) {
        const pager = el("button", "pet-stat-pager", `${index + 1}/${total}`);
        pager.type = "button";
        pager.addEventListener("click", (ev) => {
          ev.stopPropagation();
          next();
        });
        headRow.append(pager);
      }
      const pMeta = clientMeta(item.provider);
      const valText = item.isOfficialAlert
        ? `${pMeta.short} 公告`
        : (item.resetsAt ? shortUntil(item.resetsAt) : (item.runsOut || "—"));
      const subText = item.isOfficialAlert
        ? (item.windowText || item.window)
        : `${pMeta.short}${item.window ? ` · ${item.window}` : ""}`;
      box.replaceChildren(
        headRow,
        el("b", `pet-stat-v tabular${item.isOfficialAlert ? " ok" : ""}`, valText),
        el("span", "pet-stat-sub", subText),
      );
      attachTooltip(box, `${item.name || pMeta.name} · ${item.window}\n${item.isOfficialAlert ? (item.quote || item.windowText) : (item.resetsAt ? until(item.resetsAt) : (item.runsOut || ""))}${total > 1 ? "\n悬停暂停 · 滚轮/点序号切换" : ""}`);
    }, { intervalMs: 4500 });
  } else {
    stopCarousel("pet-card-reset");
    rStat.append(
      el("span", "pet-stat-k", "最近重置"),
      el("b", "pet-stat-v tabular", "—"),
      el("span", "pet-stat-sub", "无预告"),
    );
  }

  statsRow.append(tokStat, qStat, rStat);
  body.append(statsRow);

  // 4. 快捷操作底栏：切换 HUD 形态 / 打盹 / 隐藏桌宠
  const foot = el("div", "pet-cfoot");
  const modeWrap = el("div", "pet-modes");
  for (const [mId, lbl] of [["bar", "药丸"], ["notch", "刘海"], ["orb", "星环"]]) {
    const b = el("button", `pet-mode-btn${settings.hudMode === mId ? " on" : ""}`, lbl);
    b.type = "button";
    b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const patch = mId === "notch"
        ? { hudMode: "notch", notch: true, position: "top-center" }
        : { hudMode: mId, ...(mId === "bar" ? { notch: false } : {}) };
      await api.saveSettings(patch);
      say(`顶部 HUD 已切为${lbl}模式`, 2000);
    });
    modeWrap.append(b);
  }
  const rightActs = el("div", "pet-modes");
  const sleepBtn = el("button", "hd-link", "睡觉");
  sleepBtn.type = "button";
  sleepBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleSleepMode();
  });
  const hideBtn = el("button", "hd-link", "收起");
  hideBtn.type = "button";
  hideBtn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await api.saveSettings({ pet: { enabled: false } });
    bridge.post({ cmd: "hide" });
  });
  rightActs.append(sleepBtn, hideBtn);
  foot.append(modeWrap, rightActs);
  body.append(foot);

  card.append(body);
  return card;
}

function buildContextMenu({ settings, petCfg, skin }) {
  const menu = el("div", "hud-glass pet-menu");
  menu.addEventListener("click", (ev) => ev.stopPropagation());

  menu.append(el("div", "pet-menu-title", "切换皮肤"));
  const skinRow = el("div", "pet-menu-row");
  for (const s of PET_SKIN_META) {
    const b = el("button", `pet-chip-opt${skin === s.id ? " on" : ""}`, s.name);
    b.type = "button";
    b.addEventListener("click", async () => {
      store.settings = { ...settings, pet: { ...petCfg, skin: s.id } };
      menuOpen = false;
      render(true);
      triggerSquash(0.86);
      await api.saveSettings({ pet: { skin: s.id } });
    });
    skinRow.append(b);
  }
  menu.append(skinRow);

  menu.append(el("div", "pet-menu-title", "大小与状态"));
  const sizeRow = el("div", "pet-menu-row");
  for (const [sz, lbl] of [["sm", "小"], ["md", "中"], ["lg", "大"]]) {
    const b = el("button", `pet-chip-opt${(petCfg.size || "md") === sz ? " on" : ""}`, lbl);
    b.type = "button";
    b.addEventListener("click", async () => {
      store.settings = { ...settings, pet: { ...petCfg, size: sz } };
      menuOpen = false;
      render(true);
      await api.saveSettings({ pet: { size: sz } });
    });
    sizeRow.append(b);
  }
  const sleepOpt = el("button", `pet-chip-opt${petCfg.sleep ? " on" : ""}`, petCfg.sleep ? "唤醒" : "睡觉");
  sleepOpt.type = "button";
  sleepOpt.addEventListener("click", () => {
    menuOpen = false;
    toggleSleepMode();
  });
  const todoOpt = el("button", "pet-chip-opt", "待办");
  todoOpt.type = "button";
  todoOpt.addEventListener("click", () => {
    menuOpen = false;
    activeTab = "todos";
    cardOpen = true;
    render(true);
  });
  sizeRow.append(sleepOpt, todoOpt);
  menu.append(sizeRow);

  const actRow = el("div", "pet-menu-acts");
  const openBtn = el("button", "mh-btn xs primary", "打开指挥台");
  openBtn.type = "button";
  openBtn.addEventListener("click", () => {
    menuOpen = false;
    openDashboard();
    render(true);
  });
  const hideBtn = el("button", "mh-btn xs danger", "隐藏桌宠");
  hideBtn.type = "button";
  hideBtn.addEventListener("click", async () => {
    menuOpen = false;
    await api.saveSettings({ pet: { enabled: false } });
    bridge.post({ cmd: "hide" });
  });
  actRow.append(openBtn, hideBtn);
  menu.append(actRow);
  return menu;
}

function isUserTypingInPet() {
  const active = document.activeElement;
  if (!active || !root.contains(active)) return false;
  return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable;
}

function render(forceDom = false) {
  if (!forceDom && isUserTypingInPet()) {
    deferredRender = true;
    return;
  }
  deferredRender = false;

  const settings = store.settings ?? {};
  const petCfg = settings.pet ?? {};
  const skin = params.get("skin") || petCfg.skin || "cyber";
  const spriteSize = sizePx(petCfg.size || "md");
  document.documentElement.dataset.theme = effectiveTheme(settings);
  document.documentElement.style.setProperty("--hud-alpha", String(settings.opacity ?? 0.94));

  const asks = (store.channel?.asks ?? []).filter((a) => !a.answered);
  const engines = resolveHudEngines({
    agents: store.agents,
    state: store.state,
    channel: store.channel,
    settings,
  });
  const usedProviders = new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
  const providers = summarizeProvidersSafe(store.quotas, usedProviders, settings);

  const mood = resolveMood(engines, asks, petCfg, store.recommendations);
  root.dataset.mood = mood;

  const autoShowAsk = asks.length > 0 && petCfg.autoBubble !== false;
  const showCard = autoShowAsk || cardOpen;

  const sig = JSON.stringify([
    skin,
    petCfg.size,
    petCfg.sleep,
    mood,
    showCard,
    activeTab,
    menuOpen,
    chitchat,
    asks.map((a) => `${a.id}:${a.answered}`),
    engines.shown.map((e) => `${e.id}:${e.status}`),
    store.tokens?.totals?.total ?? 0,
    providers[0] ? `${providers[0].provider}:${providers[0].usedPct}` : "",
    store.todos?.openCount ?? 0,
    store.todos?.total ?? 0,
    (store.todos?.items ?? []).slice(0, 6).map((i) => `${i.id}:${i.done}:${i.priority}`),
    settings.theme,
    settings.opacity,
    settings.hudMode,
  ]);
  if (!forceDom && sig === lastRenderSig) return;
  lastRenderSig = sig;

  const stage = el("div", "pet-stage");

  // ── 1. 上方弹层：右键菜单 > 快捷指挥卡 > 轻气泡台词 ─────────
  if (!showCard) stopCarousel("pet-card-reset");
  if (menuOpen) {
    stage.append(buildContextMenu({ settings, petCfg, skin }));
  } else if (showCard) {
    stage.append(buildQuickCard({ settings, petCfg, skin, asks, engines, providers, tokens: store.tokens, quotas: store.quotas, mood }));
  } else if (chitchat && !petCfg.sleep) {
    stage.append(el("div", "hud-glass pet-say", chitchat));
  }

  // ── 2. 小鹊本体 + 悬停快捷浮坞 + 底部信息胶囊 ───────────
  const spriteBox = el("div", "pet-sprite-box");

  const spriteBtn = el("div", "pet-sprite-wrap");
  spriteBtn.setAttribute("role", "button");
  spriteBtn.append(buildPetSvg(skin, mood, spriteSize));

  const workingN = engines.all.reduce((n, e) => n + e.runningSessions, 0);
  const openTodos = store.todos?.openCount ?? 0;
  if (asks.length > 0) {
    spriteBtn.append(el("span", "pet-count warn", String(asks.length)));
  } else if (workingN > 0) {
    spriteBtn.append(el("span", "pet-count ok", String(workingN)));
  } else if (openTodos > 0) {
    spriteBtn.append(el("span", "pet-count todo", String(openTodos)));
  }

  let dragStart = null;
  let didDrag = false;
  let suppressClick = false;
  spriteBtn.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0) return;
    lastActivityAt = Date.now();
    dragStart = { x: ev.screenX, y: ev.screenY };
    didDrag = false;
  });
  spriteBtn.addEventListener("mousemove", (ev) => {
    if (!dragStart || didDrag || petCfg.interactive === false) return;
    if (Math.hypot(ev.screenX - dragStart.x, ev.screenY - dragStart.y) > 4) {
      didDrag = true;
      suppressClick = true;
      dragStart = null;
      bridge.post({ cmd: "drag_pet" });
    }
  });
  spriteBtn.addEventListener("mouseup", () => {
    if (dragStart && !didDrag) {
      if (petCfg.sleep) {
        toggleSleepMode();
      } else {
        menuOpen = false;
        cardOpen = !cardOpen;
        playSound("pet", settings.sound);
        render(true);
        triggerSquash(0.84);
      }
    }
    dragStart = null;
    if (suppressClick) setTimeout(() => { suppressClick = false; }, 120);
  });
  spriteBtn.addEventListener("mouseleave", () => { dragStart = null; });
  spriteBtn.addEventListener("dblclick", (ev) => {
    ev.stopPropagation();
    if (suppressClick) return;
    if (petCfg.sleep) {
      toggleSleepMode();
      return;
    }
    cardOpen = false;
    menuOpen = false;
    happyUntil = Date.now() + 2600;
    playSound("pet", settings.sound);
    say(CHITCHAT_LINES[Math.floor(Math.random() * CHITCHAT_LINES.length)], 3200);
    triggerSquash(0.76);
  });
  spriteBtn.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    menuOpen = !menuOpen;
    render(true);
  });

  attachTooltip(spriteBtn, petCfg.sleep
    ? "小鹊正在打盹… 单击或按 S 唤醒"
    : "小鹊 · 单击管家卡 (T) · 待办 (D) · 打盹 (S) · 双击摸头 · 右键换肤");
  spriteBox.append(spriteBtn);

  // 悬停快捷浮坞（不需要记住快捷键或右键）
  const dock = el("div", "pet-hover-dock");
  const dCard = el("button", "pet-dock-btn");
  dCard.type = "button";
  dCard.append(uiIcon("overview", 12));
  attachTooltip(dCard, cardOpen && activeTab === "ops" ? "收起快捷卡 (T)" : "展开管家卡 (T)");
  dCard.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menuOpen = false;
    activeTab = "ops";
    cardOpen = !(cardOpen && activeTab === "ops");
    render(true);
  });

  const dTodo = el("button", "pet-dock-btn");
  dTodo.type = "button";
  dTodo.append(uiIcon("check", 12));
  attachTooltip(dTodo, "桌面待办清单 (D)");
  dTodo.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menuOpen = false;
    if (cardOpen && activeTab === "todos") {
      cardOpen = false;
    } else {
      activeTab = "todos";
      cardOpen = true;
    }
    render(true);
  });

  const dSkin = el("button", "pet-dock-btn");
  dSkin.type = "button";
  dSkin.append(uiIcon("sparkles", 12));
  attachTooltip(dSkin, "切换皮肤");
  dSkin.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const idx = PET_SKIN_META.findIndex((s) => s.id === skin);
    const nextSkin = PET_SKIN_META[(idx + 1) % PET_SKIN_META.length];
    store.settings = { ...settings, pet: { ...petCfg, skin: nextSkin.id } };
    render(true);
    triggerSquash(0.86);
    await api.saveSettings({ pet: { skin: nextSkin.id } });
  });

  const dSleep = el("button", "pet-dock-btn");
  dSleep.type = "button";
  dSleep.append(uiIcon(petCfg.sleep ? "sparkles" : "clock", 12));
  attachTooltip(dSleep, petCfg.sleep ? "唤醒小鹊 (S)" : "让小鹊打盹 (S)");
  dSleep.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleSleepMode();
  });

  const dDash = el("button", "pet-dock-btn");
  dDash.type = "button";
  dDash.append(uiIcon("external", 12));
  attachTooltip(dDash, "打开指挥台");
  dDash.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDashboard();
  });

  dock.append(dCard, dTodo, dSkin, dSleep, dDash);
  spriteBox.append(dock);

  // 地面信息胶囊（6 档工作状态联动 + 待办与重置遥测）
  const soonReset = upcomingResets(store.quotas, 1)[0] ?? null;
  const activeWorker = (engines.all ?? []).find((e) => e.status === "working");
  let pillText = "小鹊 · 待命中";
  let pillCls = "";
  if (petCfg.sleep && asks.length === 0) {
    pillText = "Zzz · 打盹中";
  } else if (asks.length > 0) {
    pillText = `⚠ ${asks.length} 项待批`;
    pillCls = "warn";
  } else if (workingN > 0) {
    pillText = activeWorker ? `● ${activeWorker.short} 工作中` : `● ${workingN} 工作中`;
    pillCls = "ok";
  } else if (openTodos > 0) {
    pillText = `✓ ${openTodos} 项待办`;
  } else if (store.tokens?.totals?.total > 0) {
    const tStr = shortNum(store.tokens.totals.total);
    const rStr = soonReset?.resetsAt ? ` · ↻${shortUntil(soonReset.resetsAt).replace("重置", "")}` : "";
    pillText = `${tStr}${rStr}`;
  }
  const groundPill = el("button", `pet-ground-pill ${pillCls}`, pillText);
  groundPill.type = "button";
  groundPill.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (petCfg.sleep) {
      toggleSleepMode();
      return;
    }
    menuOpen = false;
    if (openTodos > 0 && workingN === 0 && asks.length === 0 && !cardOpen) {
      activeTab = "todos";
    }
    cardOpen = !cardOpen;
    render(true);
  });
  spriteBox.append(groundPill);

  stage.append(spriteBox);
  root.replaceChildren(stage);

  const wantW = showCard ? 336 : menuOpen ? 290 : (chitchat && !petCfg.sleep) ? 248 : Math.max(122, spriteSize + 38);
  syncSize(wantW, null);

  if (!readySignaled && (store.settings || store.state)) {
    readySignaled = true;
    requestAnimationFrame(() => requestAnimationFrame(() => bridge.post({ cmd: "ready" })));
  }
}

root.addEventListener("focusout", () => {
  if (!deferredRender) return;
  setTimeout(() => {
    if (deferredRender && !isUserTypingInPet()) render(true);
  }, 60);
});

// 快捷键支持（非输入框焦点时）：T 管家卡 / D 待办 / S 睡觉唤醒 / Space 摸头 / Escape 收起
window.addEventListener("keydown", (ev) => {
  if (isUserTypingInPet()) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      document.activeElement?.blur?.();
    }
    return;
  }
  const k = ev.key.toLowerCase();
  if (k === "escape") {
    if (menuOpen || cardOpen) {
      ev.preventDefault();
      menuOpen = false;
      cardOpen = false;
      render(true);
    }
  } else if (k === "t") {
    ev.preventDefault();
    menuOpen = false;
    activeTab = "ops";
    cardOpen = !cardOpen;
    render(true);
  } else if (k === "d") {
    ev.preventDefault();
    menuOpen = false;
    if (cardOpen && activeTab === "todos") {
      cardOpen = false;
    } else {
      activeTab = "todos";
      cardOpen = true;
    }
    render(true);
  } else if (k === "s") {
    ev.preventDefault();
    toggleSleepMode();
  } else if (ev.key === " ") {
    ev.preventDefault();
    if (store.settings?.pet?.sleep) {
      toggleSleepMode();
    } else {
      happyUntil = Date.now() + 2400;
      playSound("pet", store.settings?.sound);
      say(CHITCHAT_LINES[Math.floor(Math.random() * CHITCHAT_LINES.length)], 3000);
      triggerSquash(0.76);
    }
  }
});

function summarizeProvidersSafe(quotas, usedProviders, settings) {
  if (!quotas) return [];
  const allAccounts = quotas.providers ?? [];
  const showAll = !!settings?.showAllProviders;
  const filtered = showAll || !usedProviders?.size
    ? allAccounts
    : allAccounts.filter((a) => usedProviders.has(a.provider));
  const byProvider = new Map();
  for (const a of filtered) {
    if (a?.drift) continue;
    const ws = Array.isArray(a.windows) ? a.windows : [];
    const primaries = ws.filter((w) => !w.aside);
    for (const w of (primaries.length ? primaries : ws)) {
      const p = w?.percent ?? w?.usedPercent;
      if (typeof p !== "number" || !Number.isFinite(p)) continue;
      const prev = byProvider.get(a.provider);
      if (!prev || p > prev.usedPct) {
        byProvider.set(a.provider, {
          provider: a.provider,
          name: a.name || a.provider,
          window: w.name || w.shortLabel || "额度",
          usedPct: p,
          resetsAt: w.resetsAt || w.resetAt || null,
          runsOut: w.runsOut || null,
        });
      }
    }
  }
  return [...byProvider.values()].sort((a, b) => b.usedPct - a.usedPct);
}

window.addEventListener("blur", () => {
  const asks = (store.channel?.asks ?? []).filter((a) => !a.answered);
  if (asks.length > 0 || (!cardOpen && !menuOpen)) return;
  clearTimeout(blurTimer);
  blurTimer = setTimeout(() => {
    menuOpen = false;
    cardOpen = false;
    render(true);
  }, 220);
});
window.addEventListener("focus", () => {
  clearTimeout(blurTimer);
});

async function pollChannel() {
  if (document.visibilityState === "hidden") return;
  const ch = await api.channel();
  if (!ch) return;
  store.channel = ch;
  const asks = (ch.asks ?? []).filter((a) => !a.answered);
  if (!baselineDone) {
    for (const a of asks) seenAskIds.add(a.id);
    baselineDone = true;
  } else {
    for (const a of asks) {
      if (seenAskIds.has(a.id)) continue;
      seenAskIds.add(a.id);
      lastActivityAt = Date.now();
      dispatchAlert({
        event: a.kind === "question" ? "question" : "approval",
        title: a.kind === "question" ? "小鹊收到 Agent 提问" : `小鹊急报 · ${a.toolName || "权限审批"}`,
        body: a.displayReason?.zh || a.reason || "点击处理",
        dedupId: `ask:${a.id}`,
        settings: store.settings,
        bridge,
      });
    }
  }
  render();
}

async function refreshTodos() {
  const td = await api.todos();
  if (td?.ok) {
    store.todos = { items: td.items, openCount: td.openCount, highCount: td.highCount, total: td.total };
    render();
  }
}

let inflight = null;
let offlineRetryTimer = null;
async function pollAll(force = false) {
  if (!force && document.visibilityState === "hidden") return;
  if (inflight) return inflight;
  clearTimeout(offlineRetryTimer);
  offlineRetryTimer = null;
  inflight = (async () => {
    try {
      const snap = await api.hudSnapshot("24h", store.settings?.usageScope || "all", { force });
      if (snap?.notModified) {
        if (store.offline) {
          store.offline = false;
          render(true);
        }
        return;
      }
      store = {
        state: snap.state,
        quotas: snap.quotas,
        tokens: snap.tokens,
        channel: snap.channel,
        settings: snap.settings,
        agents: snap.agents || store.agents,
        recommendations: snap.recommendations,
        intelResets: snap.intelResets ?? store.intelResets,
        todos: snap.todos ?? store.todos,
        offline: false,
      };
      const forecasts = [];
      for (const p of store.intelResets?.providers ?? []) {
        for (const f of p?.pending ?? []) {
          forecasts.push({
            id: `${p.provider}:${f.id || f.title}`,
            short: p.short || p.label || p.provider,
            windowText: f.windowText || f.title || "即将重置",
          });
        }
      }
      if (!forecastBaselineDone) {
        if (store.intelResets?.providers?.length) {
          for (const f of forecasts) seenForecastIds.add(f.id);
          forecastBaselineDone = true;
        }
      } else {
        for (const f of forecasts) {
          if (seenForecastIds.has(f.id)) continue;
          seenForecastIds.add(f.id);
          dispatchAlert({
            event: "reset_forecast",
            title: `小鹊预告 · ${f.short} 官方将重置额度`,
            body: f.windowText,
            dedupId: `forecast:${f.id}`,
            dedupTtlMs: 6 * 3600_000,
            settings: store.settings,
            bridge,
          });
        }
      }
      render();
    } catch {
      store.offline = true;
      clearTimeout(offlineRetryTimer);
      offlineRetryTimer = setTimeout(() => {
        offlineRetryTimer = null;
        pollAll(true);
      }, 2500);
    } finally { inflight = null; }
  })();
  return inflight;
}

pollAll(true);
api.subscribeEvents((type) => {
  if (type === "hello") {
    sseConnected = true;
    if (store.offline) pollAll(true);
  } else if (type === "disconnect") {
    sseConnected = false;
  } else if (type === "channel") {
    sseConnected = true;
    pollChannel();
  } else if (type === "todos") {
    sseConnected = true;
    refreshTodos();
  } else if (type === "settings" || type === "snapshot") {
    sseConnected = true;
    pollAll(true);
  }
});
setInterval(() => { if (!sseConnected) pollChannel(); }, 4000);
setInterval(() => pollAll(false), 9000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") pollAll(true);
});
