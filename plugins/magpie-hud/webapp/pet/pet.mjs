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
let chitchatAction = null; // { label, onClick } 可点击语义气泡（直达会话/窗口）
let chitchatTimer = null;
let blurTimer = null;
let happyUntil = 0;
let lastActivityAt = Date.now();
let seenAskIds = new Set();
let baselineDone = false;
let seenForecastIds = new Set();
let forecastBaselineDone = false;
let prevWorkingMap = new Map(); // client -> { sessionId, title, project }
let workBaselineDone = false;
let lastRenderSig = "";
let deferredRender = false;
let todoPriority = "normal";

// ── 自由飞行、拟真姿态与深度互动状态 ──────────────────────────
let petPose = "perch"; // perch | tilt | hop | fly | glide | preen | picked | sleep | celebrate
let petFacing = "left"; // left | right
let petTiltDeg = 0;
let petEnv = {
  work: { x: 0, y: 0, w: 1920, h: 1040 },
  pet: null,
  hud: null,
  cursor: null,
  clickThrough: false,
};
let flightAnim = null; // { raf, x, y, tx, ty, startAt, dur }
let autoBehaviorTimer = null;
let treatFxTimer = null;
let showTreatFx = false;
let rubState = { lastX: 0, flips: 0, lastDir: 0, since: 0 };

function affinityLevel(exp = 0) {
  const n = Math.max(0, Number(exp) || 0);
  if (n >= 120) return { lv: 5, title: "灵魂挚友", next: null };
  if (n >= 60) return { lv: 4, title: "默契搭档", next: 120 };
  if (n >= 25) return { lv: 3, title: "亲密伙伴", next: 60 };
  if (n >= 8) return { lv: 2, title: "熟络小鹊", next: 25 };
  return { lv: 1, title: "初遇林鹊", next: 8 };
}

function addAffinity(delta = 1) {
  const petCfg = store.settings?.pet ?? {};
  const next = Math.min(100000, (Number(petCfg.affinity) || 0) + delta);
  store.settings = { ...(store.settings ?? {}), pet: { ...petCfg, affinity: next } };
  api.saveSettings({ pet: { affinity: next } }).catch(() => {});
  return next;
}

window.__magpiePetEnv = (env) => {
  if (!env || typeof env !== "object") return;
  petEnv = {
    work: env.work || petEnv.work,
    pet: env.pet || petEnv.pet,
    hud: env.hud || petEnv.hud,
    cursor: env.cursor || petEnv.cursor,
    clickThrough: Boolean(env.clickThrough),
  };
};

function stopFlight() {
  if (flightAnim?.raf) cancelAnimationFrame(flightAnim.raf);
  flightAnim = null;
  petTiltDeg = 0;
}

function setSpriteTransformLive() {
  const wrap = root.querySelector(".pet-sprite-wrap");
  if (!wrap) return;
  wrap.classList.toggle("facing-right", petFacing === "right");
  wrap.classList.toggle("facing-left", petFacing !== "right");
  wrap.style.setProperty("--pet-tilt", `${petTiltDeg.toFixed(1)}deg`);
}

function flyTo(tx, ty, { durationMs = 1150, hopOnly = false, onArrive = null } = {}) {
  if (store.settings?.pet?.sleep || cardOpen || menuOpen) return;
  stopFlight();
  const work = petEnv.work || { x: 0, y: 0, w: 1920, h: 1040 };
  const pw = petEnv.pet?.w || 124;
  const ph = petEnv.pet?.h || 132;
  const sx = petEnv.pet?.x ?? (work.x + work.w - pw - 24);
  const sy = petEnv.pet?.y ?? (work.y + work.h - ph - 18);
  const clampedTx = Math.min(work.x + work.w - pw - 8, Math.max(work.x + 8, tx));
  const clampedTy = Math.min(work.y + work.h - ph - 8, Math.max(work.y + 8, ty));
  const dx = clampedTx - sx;
  const dy = clampedTy - sy;
  if (Math.hypot(dx, dy) < 12) {
    onArrive?.();
    return;
  }

  petFacing = dx >= 0 ? "right" : "left";
  const arch = hopOnly ? Math.min(34, Math.abs(dx) * 0.25 + 14) : Math.min(140, Math.hypot(dx, dy) * 0.28 + 40);
  const cx = (sx + clampedTx) / 2;
  const cy = Math.max(work.y + 8, Math.min(sy, clampedTy) - arch);
  const startAt = performance.now();
  petPose = hopOnly ? "hop" : "fly";
  render(true);

  const step = (now) => {
    const t = Math.min(1, (now - startAt) / durationMs);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const inv = 1 - ease;
    const x = inv * inv * sx + 2 * inv * ease * cx + ease * ease * clampedTx;
    const y = inv * inv * sy + 2 * inv * ease * cy + ease * ease * clampedTy;

    // 抛物线切线计算俯仰倾角与前半段振翅、后半段滑翔切换
    const vx = 2 * inv * (cx - sx) + 2 * ease * (clampedTx - cx);
    const vy = 2 * inv * (cy - sy) + 2 * ease * (clampedTy - cy);
    petTiltDeg = Math.max(-18, Math.min(18, (vy / (Math.abs(vx) + 120)) * 24));
    const wantPose = hopOnly ? "hop" : (t > 0.56 && t < 0.92 ? "glide" : "fly");
    if (wantPose !== petPose) {
      petPose = wantPose;
      render(true);
    } else {
      setSpriteTransformLive();
    }

    petEnv.pet = { ...(petEnv.pet || { w: pw, h: ph }), x, y };
    if (bridge.ok) {
      bridge.post({ cmd: "move_pet", x: Math.round(x), y: Math.round(y) });
    }

    if (t < 1) {
      flightAnim = { raf: requestAnimationFrame(step), x, y, tx: clampedTx, ty: clampedTy, startAt, dur: durationMs };
    } else {
      flightAnim = null;
      petPose = "perch";
      petTiltDeg = 0;
      if (bridge.ok) bridge.post({ cmd: "save_pet_pos", x: Math.round(clampedTx), y: Math.round(clampedTy) });
      render(true);
      triggerSquash(0.86);
      onArrive?.();
    }
  };
  flightAnim = { raf: requestAnimationFrame(step), x: sx, y: sy, tx: clampedTx, ty: clampedTy, startAt, dur: durationMs };
}

function summonToCursor() {
  bridge.post({ cmd: "get_pet_env" });
  setTimeout(() => {
    const work = petEnv.work || { x: 0, y: 0, w: 1920, h: 1040 };
    const cur = petEnv.cursor;
    const tx = cur ? cur.x + 28 : work.x + work.w * 0.55;
    const ty = cur ? cur.y - 46 : work.y + work.h * 0.5;
    playSound("pet", store.settings?.sound);
    flyTo(tx, ty, {
      durationMs: 850,
      onArrive: () => {
        happyUntil = Date.now() + 2400;
        say("啾！飞到你身边啦，有什么吩咐？", 2800);
      },
    });
  }, 60);
}

function feedPet() {
  const treats = [
    ["🫐", "蓝莓浆果", "酸甜爆汁！亲密度 +3 ♥"],
    ["🌰", "香烤松子", "咔哧咔哧太香啦！亲密度 +3 ♥"],
    ["🍒", "林间樱桃", "谢谢投喂，干活更有劲啦！亲密度 +3 ♥"],
  ];
  const [, name, line] = treats[Math.floor(Math.random() * treats.length)];
  const nextExp = addAffinity(3);
  const lv = affinityLevel(nextExp);
  happyUntil = Date.now() + 3000;
  showTreatFx = true;
  clearTimeout(treatFxTimer);
  treatFxTimer = setTimeout(() => { showTreatFx = false; render(true); }, 950);
  playSound("complete", store.settings?.sound);
  triggerSquash(0.76);
  say(`投喂${name} · ${line}（Lv.${lv.lv} ${lv.title}）`, 3200);
}

function toggleClickThrough() {
  const cur = Boolean(store.settings?.pet?.clickThrough);
  const next = !cur;
  store.settings = { ...(store.settings ?? {}), pet: { ...(store.settings?.pet ?? {}), clickThrough: next } };
  bridge.post({ cmd: "set_pet_click_through", enabled: next });
  api.saveSettings({ pet: { clickThrough: next } }).catch(() => {});
  if (next) {
    say("已开启鼠标穿透 · 按住 Alt+Shift 可随时点我", 3400);
  } else {
    say("已关闭鼠标穿透，可以正常摸头互动啦～", 2400);
  }
}

function scheduleAutoBehavior() {
  clearTimeout(autoBehaviorTimer);
  const petCfg = store.settings?.pet ?? {};
  const mode = petCfg.flightMode || "calm";
  const baseDelay = mode === "lively" ? 9_000 : 20_000;
  const jitter = mode === "lively" ? 7_000 : 14_000;
  autoBehaviorTimer = setTimeout(() => {
    runAutoBehaviorTick();
    scheduleAutoBehavior();
  }, baseDelay + Math.random() * jitter);
}

function runAutoBehaviorTick() {
  const petCfg = store.settings?.pet ?? {};
  if (document.visibilityState === "hidden") return;
  if (cardOpen || menuOpen || flightAnim) return;

  // 打盹模式偶尔冒一句说梦话（借鉴 dsh-pet）
  if (petCfg.sleep) {
    if (Math.random() < 0.25 && petCfg.workChatter !== false) {
      const dreams = ["Zzz… Token 永远用不完…", "Zzz… 0 个 bug 一次通过…", "Zzz… 好多松子…"];
      chitchat = dreams[Math.floor(Math.random() * dreams.length)];
      chitchatAction = null;
      render(true);
      clearTimeout(chitchatTimer);
      chitchatTimer = setTimeout(() => { chitchat = ""; render(true); }, 2800);
    }
    return;
  }

  if (petCfg.freeFlight === false || petCfg.flightMode === "off") {
    // 静止模式只做原地歪头或理羽微动作
    petPose = Math.random() < 0.5 ? "tilt" : "preen";
    render(true);
    setTimeout(() => { if (!flightAnim) { petPose = "perch"; render(true); } }, 2200);
    return;
  }

  bridge.post({ cmd: "get_pet_env" });
  const work = petEnv.work || { x: 0, y: 0, w: 1920, h: 1040 };
  const pw = petEnv.pet?.w || 124;
  const ph = petEnv.pet?.h || 132;
  const roll = Math.random();

  if (roll < 0.22) {
    // 原地歪头凝视或理羽抖毛
    petPose = Math.random() < 0.55 ? "tilt" : "preen";
    render(true);
    setTimeout(() => { if (!flightAnim) { petPose = "perch"; render(true); } }, 2400);
  } else if (roll < 0.45 && petEnv.pet) {
    // 沿当前高度轻巧蹦跳一小段
    const stepX = (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 140);
    flyTo(petEnv.pet.x + stepX, petEnv.pet.y, { durationMs: 650, hopOnly: true });
  } else if (roll < 0.68 && petCfg.perchOnHud !== false && petEnv.hud) {
    // 飞到 HUD 栏上方/边缘停栖！
    const hx = petEnv.hud.x + Math.random() * Math.max(20, petEnv.hud.w - pw);
    const hy = petEnv.hud.y > work.y + ph + 16 ? petEnv.hud.y - ph + 12 : petEnv.hud.y + petEnv.hud.h + 4;
    flyTo(hx, hy, { durationMs: 1200 });
  } else {
    // 全屏安全区自由巡航停靠（底部/左右边缘为主，不遮挡屏幕正中代码区）
    const edge = Math.random();
    let tx;
    let ty;
    if (edge < 0.5) {
      // 停靠底部边缘
      tx = work.x + 24 + Math.random() * Math.max(100, work.w - pw - 48);
      ty = work.y + work.h - ph - 14;
    } else if (edge < 0.75) {
      // 停靠右侧边缘
      tx = work.x + work.w - pw - 16;
      ty = work.y + 80 + Math.random() * Math.max(100, work.h - ph - 140);
    } else {
      // 停靠左侧边缘
      tx = work.x + 16;
      ty = work.y + 80 + Math.random() * Math.max(100, work.h - ph - 140);
    }
    flyTo(tx, ty, { durationMs: 1350 });
  }
}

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
  "啾啾！林间喜鹊已就位，审批与限流第一时间飞来叫你～",
  "摸摸头亲密度 +1！按 C 唤我飞到光标旁，按 T 开管家，按 D 记待办。",
  "开启「自由飞翔」后我会在屏幕边缘和 HUD 上方巡航停栖哦～",
  "按 X 可开启鼠标穿透（按住 Alt+Shift 随时临时恢复点击）。",
];

function sizePx(size) {
  if (size === "sm") return 76;
  if (size === "lg") return 112;
  return 94;
}

function resolveMood(engines, asks, petCfg, recommendations) {
  if (petCfg?.sleep && asks.length === 0) return "sleep";
  if (asks.length > 0) return "waiting";
  if (Date.now() < happyUntil) return "happy";
  const hasAlert = (recommendations?.rateLimited?.length ?? 0) > 0 || (recommendations?.atRisk?.length ?? 0) > 0;
  if (hasAlert) return "alert";
  const running = (engines?.all ?? []).some((e) => e.status === "working");
  if (running) return "working";
  if (Date.now() - lastActivityAt > 180_000) return "sleep";
  return "idle";
}

function say(text, ms = 3600, action = null) {
  if (store.settings?.pet?.sleep) return;
  chitchat = text;
  chitchatAction = action;
  clearTimeout(chitchatTimer);
  chitchatTimer = setTimeout(() => {
    chitchat = "";
    chitchatAction = null;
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
  const lv = affinityLevel(petCfg.affinity);
  const titleWrap = el("div", "pet-ctitle-wrap");
  titleWrap.append(
    el("span", `pet-mood-dot m-${mood}`),
    el("span", "pet-btitle", titleText),
    el("span", "pet-affinity-tag", `Lv.${lv.lv}`),
  );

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

  menu.append(el("div", "pet-menu-title", "自由飞行与互动"));
  const flyRow = el("div", "pet-menu-row");
  const freeOn = petCfg.freeFlight !== false;
  const flyOpt = el("button", `pet-chip-opt${freeOn ? " on" : ""}`, freeOn ? "自由飞 · 开" : "自由飞 · 关");
  flyOpt.type = "button";
  flyOpt.addEventListener("click", async () => {
    const next = !freeOn;
    store.settings = { ...settings, pet: { ...petCfg, freeFlight: next } };
    if (!next) stopFlight();
    menuOpen = false;
    render(true);
    await api.saveSettings({ pet: { freeFlight: next } });
    say(next ? "自由飞翔已开启，准备巡航啦！" : "已切换为安静停栖模式", 2400);
  });
  const callOpt = el("button", "pet-chip-opt", "唤到光标 (C)");
  callOpt.type = "button";
  callOpt.addEventListener("click", () => {
    menuOpen = false;
    render(true);
    summonToCursor();
  });
  const feedOpt = el("button", "pet-chip-opt", "投喂浆果");
  feedOpt.type = "button";
  feedOpt.addEventListener("click", () => {
    menuOpen = false;
    feedPet();
  });
  const ctOpt = el("button", `pet-chip-opt${petCfg.clickThrough ? " on" : ""}`, petCfg.clickThrough ? "穿透 · 开" : "鼠标穿透 (X)");
  ctOpt.type = "button";
  ctOpt.addEventListener("click", () => {
    menuOpen = false;
    toggleClickThrough();
  });
  flyRow.append(flyOpt, callOpt, feedOpt, ctOpt);
  menu.append(flyRow);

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
  const skin = params.get("skin") || petCfg.skin || "real";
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
  const effectivePose = mood === "sleep" ? "sleep" : petPose;
  root.dataset.mood = mood;
  root.dataset.pose = effectivePose;

  const autoShowAsk = asks.length > 0 && petCfg.autoBubble !== false;
  const showCard = autoShowAsk || cardOpen;

  const sig = JSON.stringify([
    skin,
    petCfg.size,
    petCfg.sleep,
    petCfg.freeFlight,
    petCfg.clickThrough,
    petCfg.affinity ?? 0,
    mood,
    effectivePose,
    petFacing,
    showTreatFx,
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

  // ── 1. 上方弹层：右键菜单 > 快捷指挥卡 > 轻气泡/语义直达气泡 ──
  if (!showCard) stopCarousel("pet-card-reset");
  if (menuOpen) {
    stage.append(buildContextMenu({ settings, petCfg, skin }));
  } else if (showCard) {
    stage.append(buildQuickCard({ settings, petCfg, skin, asks, engines, providers, tokens: store.tokens, quotas: store.quotas, mood }));
  } else if (chitchat) {
    const bubble = el("div", `hud-glass pet-say${chitchatAction ? " is-action" : ""}`, chitchat);
    if (chitchatAction?.onClick) {
      bubble.addEventListener("click", (ev) => {
        ev.stopPropagation();
        chitchatAction.onClick();
      });
    }
    stage.append(bubble);
  }

  // ── 2. 小鹊本体 + 悬停快捷浮坞 + 底部信息胶囊 ───────────
  const spriteBox = el("div", "pet-sprite-box");

  const spriteBtn = el("div", `pet-sprite-wrap facing-${petFacing}`);
  spriteBtn.style.setProperty("--pet-tilt", `${petTiltDeg.toFixed(1)}deg`);
  spriteBtn.setAttribute("role", "button");
  spriteBtn.append(buildPetSvg(skin, mood, spriteSize, effectivePose));
  if (showTreatFx) {
    spriteBtn.append(el("span", "pet-treat-fx", "🫐"));
  }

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
    // 1. 拖拽拎起检测
    if (dragStart && !didDrag && petCfg.interactive !== false) {
      if (Math.hypot(ev.screenX - dragStart.x, ev.screenY - dragStart.y) > 4) {
        didDrag = true;
        suppressClick = true;
        dragStart = null;
        stopFlight();
        petPose = "picked";
        render(true);
        bridge.post({ cmd: "drag_pet" });
        setTimeout(() => {
          if (petPose === "picked") {
            petPose = "glide";
            render(true);
            setTimeout(() => {
              if (!flightAnim) {
                petPose = "perch";
                render(true);
                triggerSquash(0.84);
              }
            }, 420);
          }
        }, 650);
        return;
      }
    }
    // 2. 抚摸头顶识别（借鉴 Coopanion：在头部上方来回轻拂触发蹭蹭与亲密度 +1）
    if (!dragStart && !petCfg.sleep && petCfg.interactive !== false) {
      const rect = spriteBtn.getBoundingClientRect();
      const relY = ev.clientY - rect.top;
      if (relY >= 0 && relY <= rect.height * 0.48) {
        const now = Date.now();
        if (now - rubState.since > 1400) rubState = { lastX: ev.clientX, flips: 0, lastDir: 0, since: now };
        const dx = ev.clientX - rubState.lastX;
        if (Math.abs(dx) > 9) {
          const dir = dx > 0 ? 1 : -1;
          if (rubState.lastDir && dir !== rubState.lastDir) {
            rubState.flips++;
            if (rubState.flips >= 3) {
              rubState = { lastX: ev.clientX, flips: 0, lastDir: 0, since: 0 };
              const nextExp = addAffinity(1);
              const lv = affinityLevel(nextExp);
              happyUntil = Date.now() + 2600;
              petPose = "tilt";
              playSound("pet", settings.sound);
              triggerSquash(0.78);
              say(`啾啾～好舒服！(亲密度 Lv.${lv.lv} · ${nextExp})`, 2800);
              setTimeout(() => { if (!flightAnim) { petPose = "perch"; render(true); } }, 1800);
            }
          }
          rubState.lastDir = dir;
          rubState.lastX = ev.clientX;
        }
      }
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
    const nextExp = addAffinity(1);
    const lv = affinityLevel(nextExp);
    happyUntil = Date.now() + 2600;
    playSound("pet", settings.sound);
    say(`${CHITCHAT_LINES[Math.floor(Math.random() * CHITCHAT_LINES.length)]}（Lv.${lv.lv}）`, 3200);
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

  const dFeed = el("button", "pet-dock-btn");
  dFeed.type = "button";
  dFeed.textContent = "🫐";
  dFeed.style.fontSize = "11px";
  attachTooltip(dFeed, "投喂浆果（亲密度 +3）");
  dFeed.addEventListener("click", (ev) => {
    ev.stopPropagation();
    feedPet();
  });

  const dFly = el("button", "pet-dock-btn");
  dFly.type = "button";
  dFly.textContent = "🕊";
  dFly.style.fontSize = "11px";
  attachTooltip(dFly, "唤小鹊飞到光标旁 (C)");
  dFly.addEventListener("click", (ev) => {
    ev.stopPropagation();
    summonToCursor();
  });

  const dDash = el("button", "pet-dock-btn");
  dDash.type = "button";
  dDash.append(uiIcon("external", 12));
  attachTooltip(dDash, "打开指挥台");
  dDash.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDashboard();
  });

  dock.append(dCard, dTodo, dFeed, dFly, dSkin, dSleep, dDash);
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
  } else if (k === "c") {
    ev.preventDefault();
    summonToCursor();
  } else if (k === "f") {
    ev.preventDefault();
    feedPet();
  } else if (k === "x") {
    ev.preventDefault();
    toggleClickThrough();
  } else if (ev.key === " ") {
    ev.preventDefault();
    if (store.settings?.pet?.sleep) {
      toggleSleepMode();
    } else {
      addAffinity(1);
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
      // 真实 Agent 语义伴随播报（借鉴 dsh-pet：工作起飞报信 + 完成衔枝报喜 + 点击直达会话）
      const enginesNow = resolveHudEngines({
        agents: store.agents,
        state: store.state,
        channel: store.channel,
        settings: store.settings,
      });
      const curWorking = new Map();
      for (const e of enginesNow.all) {
        if (e.status === "working") {
          curWorking.set(e.id, {
            id: e.id,
            short: e.short,
            sessionId: e.latestSession?.id || "",
            summary: e.proof?.summary || e.latestSession?.title || e.proof?.stage || "处理任务",
          });
        }
      }
      if (!workBaselineDone) {
        prevWorkingMap = curWorking;
        workBaselineDone = true;
      } else if (store.settings?.pet?.workChatter !== false && !store.settings?.pet?.sleep) {
        // 新开始工作的 Agent：弹出语义气泡
        for (const [cid, info] of curWorking.entries()) {
          if (!prevWorkingMap.has(cid)) {
            lastActivityAt = Date.now();
            say(`⚡ ${info.short} 正在忙：${info.summary.slice(0, 26)}`, 4200, info.sessionId ? { onClick: () => openSession(info.sessionId) } : null);
            break;
          }
        }
        // 刚完成的 Agent：衔枝报喜 + 可点击直达
        for (const [cid, prev] of prevWorkingMap.entries()) {
          if (!curWorking.has(cid)) {
            lastActivityAt = Date.now();
            happyUntil = Date.now() + 3400;
            petPose = "celebrate";
            playSound("complete", store.settings?.sound);
            say(`🎉 ${prev.short} 跑完啦：${prev.summary.slice(0, 24)}（点我直达）`, 5200, prev.sessionId ? { onClick: () => openSession(prev.sessionId) } : null);
            setTimeout(() => { if (!flightAnim) { petPose = "perch"; render(true); } }, 3200);
            break;
          }
        }
        prevWorkingMap = curWorking;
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
scheduleAutoBehavior();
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
