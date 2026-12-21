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
import { buildPetSvg, getAllPetSkins, PET_SKIN_META, setCustomPetPacks } from "./skins.mjs";
import { createVoiceController, isSttSupported, speakPetText, stopPetSpeech, VOICE_MODE_META } from "./voice.mjs";
import {
  DEFAULT_PHYSICS,
  balancedWidth,
  landingSquash,
  renderNoteMarkdown,
  resolveDirectorCue,
  squashScale,
  throwStep,
} from "./physics.mjs";

const root = document.getElementById("pet-root");
const params = new URLSearchParams(location.search);
const animDisabled = params.get("anim") === "0";
if (animDisabled) {
  document.documentElement.classList.add("anim-off");
}
function prefersReducedMotion() {
  if (animDisabled) return true;
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

let sleepStage = "awake"; // "awake" | "sleep-enter" (600ms) | "sleep-loop" (4.2s) | "sleep-wake" (450ms)
let sleepStageTimer = null;
function setSleepStageTransition(enteringSleep) {
  clearTimeout(sleepStageTimer);
  sleepStageTimer = null;
  if (prefersReducedMotion()) {
    sleepStage = enteringSleep ? "sleep-loop" : "awake";
    return;
  }
  if (enteringSleep) {
    if (sleepStage === "sleep-loop" || sleepStage === "sleep-enter") return;
    sleepStage = "sleep-enter";
    sleepStageTimer = setTimeout(() => {
      sleepStageTimer = null;
      if (sleepStage === "sleep-enter") {
        sleepStage = "sleep-loop";
        render(true);
      }
    }, 600);
  } else {
    if (sleepStage === "awake" || sleepStage === "sleep-wake") return;
    sleepStage = "sleep-wake";
    sleepStageTimer = setTimeout(() => {
      sleepStageTimer = null;
      if (sleepStage === "sleep-wake") {
        sleepStage = "awake";
        render(true);
      }
    }, 450);
  }
}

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
let activeTab = "ops"; // "ops"（管家） | "chat"（聊天） | "todos"（待办） | "notes"（便签）
let menuOpen = false;
let readySignaled = false;
let sseConnected = false;
let chitchat = "";
let chitchatAction = null; // { label, onClick } 可点击语义气泡（直达会话/窗口）
let chitchatTimer = null;
let chitchatWaitVoice = false;
let blurTimer = null;
let happyUntil = 0;
let lastActivityAt = Date.now();
let seenAskIds = new Set();
let baselineDone = false;
let seenForecastIds = new Set();
let forecastBaselineDone = false;
let prevWorkingMap = new Map(); // client -> { sessionId, title, project }
let workBaselineDone = false;
let lastDirectorKey = "";
let lastRenderSig = "";
let deferredRender = false;
let todoPriority = "normal";

// ── Markdown 便签状态（600ms 自动保存，借鉴 dsh-pet notes） ──
let notesLoaded = false;
let notesItems = [];
let noteSelectedId = null;
let noteEditing = false;
let noteSearch = "";
let noteDraft = null; // { id, title, category, todoId, body, dirty }
let noteSaveTimer = null;

// ── 番茄专注伴侣状态 ─────────────────────────────────────────
let focusState = { active: false, totalSec: 1500, remainingSec: 0, timer: null };
let wheelScaleTimer = null;

// ── 对话与语音状态（TTS 张喙动画 + AudioWorklet/SAPI/API 全链路 STT + 实时电平 + 长语音） ──
let chatMessages = [];
let chatLoaded = false;
let chatSending = false;
let chatInterim = "";
let voiceListening = false;
let voiceState = "idle"; // off | idle | ptt | continuous | transcribing
let voiceLevelNorm = 0;
let voiceSpeaking = false;
let voiceErrTimer = null;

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
let physicsAnim = null; // { raf, state }
let autoBehaviorTimer = null;
let treatFxTimer = null;
let showTreatFx = false;
let rubState = { lastX: 0, flips: 0, lastDir: 0, since: 0 };

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function startFocus(minutes) {
  stopFocus(false, { silent: true });
  const mins = Math.min(90, Math.max(5, Number(minutes) || Number(store.settings?.pet?.focusMinutes) || 25));
  focusState.active = true;
  focusState.totalSec = mins * 60;
  focusState.remainingSec = mins * 60;
  focusState.timer = setInterval(() => {
    if (!focusState.active) return;
    focusState.remainingSec = Math.max(0, focusState.remainingSec - 1);
    const pill = root.querySelector(".pet-ground-pill");
    if (pill && focusState.active && !voiceListening) {
      const txtEl = pill.querySelector(".pgp-txt");
      const label = `专注 ${fmtClock(focusState.remainingSec)}`;
      if (txtEl) txtEl.textContent = label;
      else pill.textContent = label;
      const pct = focusState.totalSec > 0 ? Math.max(0, Math.min(100, (focusState.remainingSec / focusState.totalSec) * 100)) : 0;
      pill.style.setProperty("--focus-pct", `${pct.toFixed(1)}%`);
    }
    const cd = root.querySelector(".pet-focus-cd");
    if (cd) cd.textContent = fmtClock(focusState.remainingSec);
    if (focusState.remainingSec <= 0) {
      stopFocus(true);
    }
  }, 1000);
  happyUntil = Date.now() + 1800;
  triggerSquash(0.84);
  say(`已开启 ${mins} 分钟专注计时，结束时自动提醒`, 3200);
  render(true);
}

function stopFocus(completed = false, { silent = false } = {}) {
  if (focusState.timer) {
    clearInterval(focusState.timer);
    focusState.timer = null;
  }
  const wasActive = focusState.active;
  focusState.active = false;
  focusState.remainingSec = 0;
  if (!wasActive || silent) return;
  if (completed) {
    const nextExp = addAffinity(5);
    const lv = affinityLevel(nextExp);
    happyUntil = Date.now() + 4000;
    petPose = "celebrate";
    playSound("complete", store.settings?.sound);
    triggerSquash(0.74);
    say(`专注计时已完成，亲密度 +5（Lv.${lv.lv}）`, 5200, null, { speak: true });
    setTimeout(() => { if (!flightAnim && !physicsAnim) { petPose = "perch"; render(true); } }, 3400);
  } else {
    say("已提前结束本次番茄专注，随时可以再开启～", 2400);
  }
  render(true);
}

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

function resolveDockSide() {
  const work = petEnv.work || { x: 0, y: 0, w: 1920, h: 1040 };
  if (!petEnv.pet) return "left";
  const petCenterX = petEnv.pet.x + (petEnv.pet.w || 124) / 2;
  const workMidX = work.x + work.w * 0.5;
  return petCenterX > workMidX ? "left" : "right";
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
  const box = root.querySelector(".pet-sprite-box");
  if (box) {
    const side = resolveDockSide();
    box.classList.toggle("dock-left", side === "left");
    box.classList.toggle("dock-right", side === "right");
  }
};

function stopFlight() {
  if (flightAnim?.raf) cancelAnimationFrame(flightAnim.raf);
  flightAnim = null;
  if (physicsAnim?.raf) cancelAnimationFrame(physicsAnim.raf);
  physicsAnim = null;
  petTiltDeg = 0;
}

/**
 * 真实物理甩抛/重力下落 + 四边与 HUD 顶边反弹 + 冲击速度映射 Q 弹挤压（移植自 dsh-pet）。
 */
function launchPhysicsThrow({ vx = 520, vy = -680 } = {}) {
  const petCfg = store.settings?.pet ?? {};
  if (petCfg.sleep || petCfg.physicsThrow === false || cardOpen || menuOpen) return;
  stopFlight();
  const work = petEnv.work || { x: 0, y: 0, w: 1920, h: 1040 };
  const pw = petEnv.pet?.w || 124;
  const ph = petEnv.pet?.h || 132;
  const sx = petEnv.pet?.x ?? (work.x + work.w - pw - 24);
  const sy = petEnv.pet?.y ?? (work.y + work.h - ph - 18);
  const bounds = {
    minX: work.x + 6,
    minY: work.y + 6,
    maxX: Math.max(work.x + 6, work.x + work.w - pw - 6),
    maxY: Math.max(work.y + 6, work.y + work.h - ph - 8),
  };
  const ledge = petCfg.perchOnHud !== false && petEnv.hud
    ? {
        left: petEnv.hud.x - pw * 0.4,
        right: petEnv.hud.x + petEnv.hud.w - pw * 0.6,
        y: petEnv.hud.y > work.y + ph + 16 ? petEnv.hud.y - ph + 10 : petEnv.hud.y + petEnv.hud.h + 4,
      }
    : null;

  let cur = { x: sx, y: sy, vx, vy };
  let lastT = performance.now();
  petFacing = vx >= 0 ? "right" : "left";
  petPose = "fly";
  render(true);

  const step = (now) => {
    const dt = Math.min(0.05, Math.max(0.004, (now - lastT) / 1000));
    lastT = now;
    const next = throwStep(cur, dt, bounds, DEFAULT_PHYSICS, ledge);
    cur = { x: next.x, y: next.y, vx: next.vx, vy: next.vy };
    if (Math.abs(cur.vx) > 20) petFacing = cur.vx >= 0 ? "right" : "left";
    petTiltDeg = Math.max(-24, Math.min(24, (cur.vy / (Math.abs(cur.vx) + 260)) * 28));
    const wantPose = cur.vy > 140 ? "glide" : "fly";
    if (wantPose !== petPose) {
      petPose = wantPose;
      render(true);
    } else {
      setSpriteTransformLive();
    }

    petEnv.pet = { ...(petEnv.pet || { w: pw, h: ph }), x: cur.x, y: cur.y };
    if (bridge.ok) bridge.post({ cmd: "move_pet", x: Math.round(cur.x), y: Math.round(cur.y) });

    if (next.hit && next.hit.speed > 180) {
      const sq = landingSquash(next.hit.speed, DEFAULT_PHYSICS);
      triggerSquash(sq);
      if (next.hit.speed > 420) playSound("pet", store.settings?.sound);
    }

    if (next.atRest) {
      physicsAnim = null;
      petPose = "perch";
      petTiltDeg = 0;
      if (bridge.ok) bridge.post({ cmd: "save_pet_pos", x: Math.round(cur.x), y: Math.round(cur.y) });
      render(true);
      return;
    }
    physicsAnim = { raf: requestAnimationFrame(step), state: cur };
  };
  physicsAnim = { raf: requestAnimationFrame(step), state: cur };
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
    ["蓝莓", "蓝莓浆果", "已投喂蓝莓浆果，亲密度 +3"],
    ["松子", "香烤松子", "已投喂香烤松子，亲密度 +3"],
    ["樱桃", "林间樱桃", "已投喂林间樱桃，亲密度 +3"],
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

  // 打盹模式偶尔冒一句说梦话（受 dreamChatter 开关控制，借鉴 dsh-pet：仅气泡不发声）
  if (petCfg.sleep) {
    if (Math.random() < 0.25 && petCfg.dreamChatter !== false && petCfg.workChatter !== false) {
      const dreams = ["Zzz… Token 永远用不完…", "Zzz… 0 个 bug 一次通过…", "Zzz… 好多松子…"];
      chitchat = dreams[Math.floor(Math.random() * dreams.length)];
      chitchatAction = null;
      render(true);
      clearTimeout(chitchatTimer);
      chitchatTimer = setTimeout(() => { chitchat = ""; render(true); }, 2800);
    }
    return;
  }

  // 番茄专注模式下静音非紧急飞行巡航，安安静静陪伴
  if (focusState.active) {
    petPose = "perch";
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

// Q 弹物理挤压曲线（移植自 dsh-pet squashScale + easeOutBack，Web Animations 合成层执行）
function triggerSquash(depth = 0.84) {
  const target = root.querySelector(".pet-sprite-wrap");
  if (!target || typeof target.animate !== "function") return;
  const steps = [0, 0.22, 0.45, 0.72, 0.88, 1];
  const keyframes = steps.map((u) => {
    const sy = squashScale(u, depth);
    const sx = 1 + (1 - sy) * 0.65;
    return { transform: `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, offset: u };
  });
  target.animate(keyframes, { duration: 360, easing: "linear" });
}

const CHITCHAT_LINES = [
  "啾啾！林间喜鹊已就位，审批与限流第一时间飞来叫你～",
  "摸摸头亲密度 +1！按 C 唤我飞到光标旁，按 T 开管家，按 D 记待办，按 N 记便签。",
  "滚轮滑过我可以无级缩放大小，长按我直接按住语音对话哦～",
  "开启「自由飞翔」与物理弹跳后我会在屏幕边缘和 HUD 上方巡航停栖哦～",
];

function sizePx(petCfg) {
  const s = Number(petCfg?.scale);
  if (Number.isFinite(s) && s >= 64 && s <= 140) return Math.round(s);
  const sz = petCfg?.size;
  if (sz === "sm") return 76;
  if (sz === "lg") return 112;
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

function setSpeakingVisual(on) {
  voiceSpeaking = Boolean(on);
  root.dataset.speaking = voiceSpeaking ? "1" : "0";
}

function speakLine(text, { force = false, onDone = null } = {}) {
  const petCfg = store.settings?.pet ?? {};
  if (petCfg.voiceMode === "off" && !force) {
    onDone?.(false);
    return;
  }
  if (petCfg.voiceEnabled === false) {
    onDone?.(false);
    return;
  }
  if (!force && !petCfg.voiceAutoSpeak) {
    onDone?.(false);
    return;
  }
  speakPetText(text, {
    enabled: true,
    rate: petCfg.voiceRate ?? 1.08,
    volume: petCfg.voiceVolume ?? 0.9,
    onStart: () => setSpeakingVisual(true),
    onEnd: () => {
      setSpeakingVisual(false);
      onDone?.(true);
    },
  })
    .then((r) => {
      if (!r?.ok) onDone?.(false);
    })
    .catch(() => {
      setSpeakingVisual(false);
      onDone?.(false);
    });
}

async function ensureNotesLoaded() {
  if (notesLoaded) return;
  notesLoaded = true;
  await refreshNotes();
}

async function refreshNotes() {
  const res = await api.notes({ query: noteSearch });
  if (res?.ok && Array.isArray(res.items)) {
    notesItems = res.items;
    if (activeTab === "notes" && cardOpen) render(true);
  }
}

async function flushNoteDraft() {
  clearTimeout(noteSaveTimer);
  noteSaveTimer = null;
  if (!noteDraft || !noteDraft.dirty) return;
  const d = noteDraft;
  d.dirty = false;
  if (d.id) {
    const res = await api.updateNote(d.id, {
      title: d.title,
      body: d.body,
      category: d.category,
      todoId: d.todoId || null,
    });
    if (res?.ok && Array.isArray(res.items)) {
      notesItems = res.items;
    }
  } else if (d.title.trim() || d.body.trim()) {
    const res = await api.addNote({
      title: d.title,
      body: d.body,
      category: d.category,
      todoId: d.todoId || null,
    });
    if (res?.ok && res.item) {
      d.id = res.item.id;
      noteSelectedId = res.item.id;
      notesItems = res.items || notesItems;
    }
  }
}

function scheduleNoteAutoSave() {
  if (!noteDraft) return;
  noteDraft.dirty = true;
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(() => {
    void flushNoteDraft();
  }, 600);
}

async function ensureChatHistory() {
  if (chatLoaded) return;
  chatLoaded = true;
  const res = await api.petChatHistory();
  if (Array.isArray(res?.messages)) {
    chatMessages = res.messages;
    if (activeTab === "chat" && cardOpen) render(true);
  }
}

function performPetAction(action) {
  if (!action) return;
  const petCfg = store.settings?.pet ?? {};
  if (action === "fly") {
    const work = petEnv.work || { x: 0, y: 0, w: 1920, h: 1040 };
    const pw = petEnv.pet?.w || 124;
    const ph = petEnv.pet?.h || 132;
    const tx = work.x + 28 + Math.random() * Math.max(120, work.w - pw - 56);
    const ty = work.y + 80 + Math.random() * Math.max(120, work.h - ph - 160);
    flyTo(tx, ty, { durationMs: 1100 });
  } else if (action === "come") {
    summonToCursor();
  } else if (action === "feed") {
    feedPet();
  } else if (action === "sleep") {
    if (!petCfg.sleep) toggleSleepMode();
  } else if (action === "wake") {
    if (petCfg.sleep) toggleSleepMode();
  } else if (action === "skin") {
    const cur = petCfg.skin || "real";
    const idx = PET_SKIN_META.findIndex((s) => s.id === cur);
    const nextSkin = PET_SKIN_META[(idx + 1) % PET_SKIN_META.length];
    store.settings = { ...(store.settings ?? {}), pet: { ...petCfg, skin: nextSkin.id } };
    api.saveSettings({ pet: { skin: nextSkin.id } }).catch(() => {});
    triggerSquash(0.84);
    render(true);
  } else if (action === "throw") {
    const dir = Math.random() < 0.5 ? -1 : 1;
    launchPhysicsThrow({ vx: dir * (460 + Math.random() * 260), vy: -640 - Math.random() * 220 });
  } else if (action === "focus-stop") {
    stopFocus(false);
  } else if (typeof action === "string" && action.startsWith("focus:")) {
    startFocus(Number(action.slice(6)) || 25);
  } else if (action === "hop" || action === "tilt" || action === "preen" || action === "celebrate") {
    petPose = action;
    if (action === "celebrate") happyUntil = Date.now() + 2600;
    triggerSquash(action === "celebrate" ? 0.78 : 0.85);
    render(true);
    setTimeout(() => {
      if (!flightAnim && petPose === action) {
        petPose = "perch";
        render(true);
      }
    }, 2200);
  }
}

async function sendPetChatMessage(rawText) {
  const clean = String(rawText || "").trim();
  if (!clean || chatSending) return;
  chatSending = true;
  chatInterim = "";
  lastActivityAt = Date.now();
  chatMessages = [...chatMessages, { id: "tmp_" + Date.now(), role: "user", content: clean, ts: Date.now() }].slice(-40);
  render(true);

  const res = await api.petChatSend(clean);
  chatSending = false;
  if (res?.ok) {
    if (Array.isArray(res.messages)) chatMessages = res.messages;
    if (res.mutated?.includes("todos")) refreshTodos();
    if (res.mutated?.includes("notes")) refreshNotes();
    if (res.mutated?.includes("channel")) pollChannel();
    if (res.action) performPetAction(res.action);
    else triggerSquash(0.86);
    if (res.reply) {
      const petCfg = store.settings?.pet ?? {};
      if (petCfg.voiceEnabled !== false && (petCfg.voiceAutoSpeak || voiceListening)) {
        speakLine(res.reply, { force: true });
      }
    }
  } else {
    chatMessages = [
      ...chatMessages,
      { id: "err_" + Date.now(), role: "assistant", content: `消息发送失败：${res?.error || "本地服务暂不可达"}`, ts: Date.now() },
    ].slice(-40);
  }
  render(true);
  requestAnimationFrame(() => {
    const log = root.querySelector(".pet-chat-log");
    if (log) log.scrollTop = log.scrollHeight;
  });
}

const voiceCtrl = createVoiceController({
  getSettings: () => store.settings,
  onState: ({ state }) => {
    voiceState = state;
    voiceListening = state === "ptt" || state === "continuous";
    root.dataset.listening = voiceListening ? state : "0";
    if (voiceListening && !flightAnim) petPose = "tilt";
    else if (!voiceListening && petPose === "tilt" && !flightAnim) petPose = "perch";
    render(true);
  },
  onLevel: (_db, norm) => {
    voiceLevelNorm = norm;
    const fill = root.querySelector(".pet-voice-level-fill");
    if (fill) fill.style.transform = `scaleX(${Math.max(0.04, norm).toFixed(3)})`;
  },
  onPartial: (txt) => {
    chatInterim = txt ? `识别中：${txt}` : "";
    const box = root.querySelector(".pet-chat-interim");
    if (box && chatInterim) box.textContent = chatInterim;
    else render(true);
  },
  onUtterance: (finalText) => {
    if (!finalText) return;
    chatInterim = "";
    activeTab = "chat";
    cardOpen = true;
    ensureChatHistory();
    sendPetChatMessage(finalText);
  },
  onError: (msg) => {
    if (!msg) return;
    chatInterim = msg;
    render(true);
    clearTimeout(voiceErrTimer);
    voiceErrTimer = setTimeout(() => {
      if (chatInterim === msg) {
        chatInterim = "";
        render(true);
      }
    }, 4200);
  },
});

async function setVoiceMode(nextMode) {
  const petCfg = store.settings?.pet ?? {};
  const mode = VOICE_MODE_META.some((m) => m.id === nextMode) ? nextMode : "ptt";
  store.settings = { ...(store.settings ?? {}), pet: { ...petCfg, voiceMode: mode } };
  if (mode === "off") {
    await voiceCtrl.disableAll();
    setSpeakingVisual(false);
    say("语音模式已彻底关闭（麦克风与识别进程均已释放）", 2600);
  } else if (mode === "continuous") {
    await voiceCtrl.startContinuous();
    say("长语音模式已开启，可直接连续对话～", 2600);
  } else {
    if (voiceCtrl.active) await voiceCtrl.stop({ hard: false, flush: true });
    const meta = VOICE_MODE_META.find((m) => m.id === mode);
    say(`语音模式已切换为「${meta?.label || mode}」`, 2200);
  }
  render(true);
  await api.saveSettings({ pet: { voiceMode: mode } });
}

async function toggleVoiceInput() {
  const mode = store.settings?.pet?.voiceMode || "ptt";
  if (mode === "off") {
    await setVoiceMode("ptt");
    await voiceCtrl.startPtt();
    return;
  }
  if (voiceCtrl.state === "continuous") {
    await voiceCtrl.stop({ hard: false, flush: true });
    return;
  }
  if (voiceCtrl.state === "ptt") {
    await voiceCtrl.stopPtt();
    return;
  }
  if (mode === "continuous") {
    await voiceCtrl.startContinuous();
  } else {
    await voiceCtrl.startPtt();
  }
}

function triggerEmergencyStop() {
  if (voiceCtrl.active) {
    void voiceCtrl.disableAll();
  }
  stopPetSpeech();
  setSpeakingVisual(false);
  stopFlight();
  petPose = "perch";
  say("已急停 · 静音闭麦并归位", 2000);
}

let lastPetLeaseAt = 0;
let petLeaseHeld = false;
function setPetMouseLease(hold) {
  if (!bridge.ok || store.settings?.pet?.clickThrough) return;
  const now = Date.now();
  if (hold) {
    if (petLeaseHeld && now - lastPetLeaseAt < 600) return;
    petLeaseHeld = true;
    lastPetLeaseAt = now;
    bridge.post({ cmd: "pet_mouse_lease", hold: true, ttlMs: 1500 });
  } else if (petLeaseHeld && !cardOpen && !menuOpen) {
    petLeaseHeld = false;
    lastPetLeaseAt = 0;
    bridge.post({ cmd: "pet_mouse_lease", hold: false });
  }
}

window.__magpieHotkey = (ev) => {
  if (!ev || typeof ev !== "object") return;
  if (ev.action === "emergency_stop") {
    triggerEmergencyStop();
  } else if (ev.action === "summon_pet") {
    summonToCursor();
  } else if (ev.action === "voice") {
    if ((store.settings?.pet?.voiceMode || "ptt") === "off") return;
    if (ev.kind === "hold_start" || ev.kind === "tap") {
      if (store.settings?.pet?.sleep) toggleSleepMode();
      activeTab = "chat";
      cardOpen = true;
      ensureChatHistory();
    }
    void voiceCtrl.handleHotkey(ev.kind);
  }
};

// 系统休眠恢复看门狗广播：刷新环境坐标并抑制休眠后的动画跳变
window.__magpieSystemResume = () => {
  stopFlight();
  petPose = "perch";
  if (bridge.ok) bridge.post({ cmd: "get_pet_env" });
  render(true);
};

function say(text, ms = 3600, action = null, { speak = false } = {}) {
  const petCfg = store.settings?.pet ?? {};
  if (petCfg.sleep) return;
  chitchat = text;
  chitchatAction = action;
  clearTimeout(chitchatTimer);
  const armDismiss = (delayMs) => {
    clearTimeout(chitchatTimer);
    chitchatTimer = setTimeout(() => {
      chitchat = "";
      chitchatAction = null;
      chitchatWaitVoice = false;
      render(true);
    }, delayMs);
  };
  const willWaitVoice = Boolean(
    speak &&
    petCfg.bubbleWaitVoice !== false &&
    petCfg.voiceEnabled !== false &&
    petCfg.voiceMode !== "off" &&
    petCfg.voiceAutoSpeak,
  );
  if (willWaitVoice) {
    chitchatWaitVoice = true;
    // 最长兜底 16s，防止极端情况下 TTS 回调丢失导致气泡常驻
    armDismiss(16_000);
    speakLine(text, {
      onDone: () => {
        if (chitchat === text) armDismiss(1200);
      },
    });
  } else {
    chitchatWaitVoice = false;
    armDismiss(ms);
    if (speak) speakLine(text);
  }
  render(true);
}

function syncSize(wantW, wantH) {
  requestAnimationFrame(() => {
    const target = root.firstElementChild || root;
    const rect = target.getBoundingClientRect();
    const finalW = Math.max(122, Math.ceil(wantW ?? (rect.width + 12)));
    const finalH = Math.max(126, Math.ceil(wantH ?? (rect.height + 12)));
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
    setSleepStageTransition(true);
  } else {
    lastActivityAt = Date.now();
    happyUntil = Date.now() + 2000;
    setSleepStageTransition(false);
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
      const chk = el("button", `pet-todo-chk${it.done ? " on" : ""}`);
      if (it.done) chk.append(uiIcon("check", 11));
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

function buildChatBody(settings) {
  ensureChatHistory();
  const petCfg = settings.pet ?? {};
  const wrap = el("div", "pet-chat-wrap");

  // 快捷语音/指令芯片
  const chips = el("div", "pet-chat-chips");
  for (const [lbl, cmd] of [["谁在干活", "谁在干活"], ["查额度", "查额度"], ["待办", "待办"], ["飞一下", "飞一下"]]) {
    const b = el("button", "pet-chat-chip", lbl);
    b.type = "button";
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      sendPetChatMessage(cmd);
    });
    chips.append(b);
  }
  wrap.append(chips);

  // 对话消息流
  const log = el("div", "pet-chat-log");
  if (!chatMessages.length) {
    log.append(el("div", "pet-chat-empty", "可以直接和我文字或语音聊天！试试问「谁在干活」「查额度」「记待办 明天发版」「打开 Codex」或「飞一下」～"));
  } else {
    for (const msg of chatMessages.slice(-14)) {
      const isUser = msg.role === "user";
      const item = el("div", `pet-chat-msg ${isUser ? "is-user" : "is-bot"}`);
      item.append(el("div", "", msg.content || ""));
      if (!isUser) {
        const meta = el("div", "pet-chat-meta");
        if (petCfg.voiceEnabled !== false) {
          const spk = el("button", "pet-chat-mini-btn", "朗读");
          spk.type = "button";
          spk.addEventListener("click", (ev) => {
            ev.stopPropagation();
            speakLine(msg.content, { force: true });
          });
          meta.append(spk);
        }
        if (msg.quickAction?.client) {
          const qa = el("button", "pet-chat-mini-btn primary", msg.quickAction.label || `打开 ${msg.quickAction.client}`);
          qa.type = "button";
          qa.addEventListener("click", (ev) => {
            ev.stopPropagation();
            api.launchAgent({
              client: msg.quickAction.client,
              sessionId: msg.quickAction.sessionId || "",
              project: msg.quickAction.project || "",
              mode: "focus",
            });
          });
          meta.append(qa);
        }
        if (meta.childNodes.length) item.append(meta);
        const rec = msg.receipt;
        const recalledList = Array.isArray(rec?.recalled) ? rec.recalled : [];
        const committedList = Array.isArray(rec?.committed) ? rec.committed : [];
        if (recalledList.length || committedList.length) {
          const det = document.createElement("details");
          det.className = "pet-chat-receipt";
          const parts = [];
          if (recalledList.length) parts.push(`参考了 ${recalledList.length} 条记忆`);
          if (committedList.length) parts.push(`已写入 ${committedList.length} 条`);
          const sum = document.createElement("summary");
          sum.textContent = `记忆回执：本轮${parts.join(" · ")}`;
          sum.addEventListener("click", (ev) => ev.stopPropagation());
          det.append(sum);
          const rlist = el("div", "pet-receipt-list");
          const kindTag = { note: "便签", todo: "待办", chat: "对话", session: "会话", ask: "审批" };
          for (const entry of [
            ...committedList.map((c) => ({ ...c, _dir: "写入" })),
            ...recalledList.map((r) => ({ ...r, _dir: "参考" })),
          ]) {
            const btn = el("button", "pet-receipt-item", `${entry._dir}·${kindTag[entry.kind] || entry.kind}: ${(entry.title || entry.id || "").slice(0, 26)}`);
            btn.type = "button";
            btn.addEventListener("click", (ev) => {
              ev.stopPropagation();
              if (entry.kind === "note") {
                activeTab = "notes";
                noteSelectedId = entry.id || null;
                noteEditing = false;
                void ensureNotesLoaded();
                render(true);
              } else if (entry.kind === "todo") {
                activeTab = "todos";
                void refreshTodos();
                render(true);
              } else if (entry.kind === "session" || entry.kind === "ask") {
                activeTab = "hud";
                render(true);
              }
            });
            rlist.append(btn);
          }
          det.append(rlist);
          item.append(det);
        }
      }
      log.append(item);
    }
  }
  wrap.append(log);
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });

  if (chatInterim) {
    wrap.append(el("div", "pet-chat-interim", chatInterim));
  }

  // 实时音量电平条（录音 / 长语音聆听时显示）
  if (voiceListening) {
    const meter = el("div", "pet-voice-level");
    const fill = el("div", "pet-voice-level-fill");
    fill.style.transform = `scaleX(${Math.max(0.04, voiceLevelNorm).toFixed(3)})`;
    meter.append(fill);
    wrap.append(meter);
  }

  // 底部输入条：麦克风 STT（按住说 / 长语音 / 一键闭麦）+ 文字输入框 + 发送
  const curVoiceMode = petCfg.voiceMode || "ptt";
  const isVoiceOff = curVoiceMode === "off";
  const bar = el("div", "pet-chat-bar");
  const micBtn = el(
    "button",
    `pet-mic-btn${voiceListening ? " is-rec" : ""}${voiceState === "continuous" ? " is-cont" : ""}${isVoiceOff ? " is-off" : ""}`,
  );
  micBtn.append(uiIcon(isVoiceOff ? "micOff" : (voiceListening ? "stop" : "mic"), 13));
  micBtn.type = "button";
  const hkHint = settings.hotkeys?.voice || "RightAlt";
  attachTooltip(
    micBtn,
    isVoiceOff
      ? "语音模式已关闭 · 点击重新开启并录音"
      : voiceListening
        ? (voiceState === "continuous" ? "长语音聆听中 · 点击闭麦" : "正在录音 · 点击结束并识别")
        : `单击开始 / 长按说话（全局热键 ${hkHint}）· 右键切换语音模式`,
  );
  let micHoldTimer = null;
  let micDidHold = false;
  micBtn.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || isVoiceOff) return;
    ev.stopPropagation();
    micDidHold = false;
    if (curVoiceMode === "ptt" || curVoiceMode === "hybrid") {
      clearTimeout(micHoldTimer);
      micHoldTimer = setTimeout(() => {
        micHoldTimer = null;
        micDidHold = true;
        void voiceCtrl.startPtt();
      }, 240);
    }
  });
  const endMicHold = () => {
    clearTimeout(micHoldTimer);
    micHoldTimer = null;
    if (micDidHold) {
      micDidHold = false;
      void voiceCtrl.stopPtt();
    }
  };
  micBtn.addEventListener("mouseup", endMicHold);
  micBtn.addEventListener("mouseleave", endMicHold);
  micBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (micDidHold) return;
    void toggleVoiceInput();
  });
  micBtn.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const idx = VOICE_MODE_META.findIndex((m) => m.id === curVoiceMode);
    const next = VOICE_MODE_META[(idx + 1) % VOICE_MODE_META.length];
    void setVoiceMode(next.id);
  });

  const inp = document.createElement("input");
  inp.type = "text";
  inp.className = "pet-chat-input";
  inp.placeholder = chatSending ? "小鹊思考中…" : "和小鹊聊天或下指令… (Enter)";
  inp.disabled = chatSending;
  inp.addEventListener("mousedown", (ev) => ev.stopPropagation());

  const sendBtn = el("button", "mh-btn primary xs", chatSending ? "…" : "发送");
  sendBtn.type = "button";
  sendBtn.disabled = chatSending;

  const doSubmit = () => {
    const v = inp.value.trim();
    if (!v) return;
    inp.value = "";
    sendPetChatMessage(v);
  };
  inp.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      ev.stopPropagation();
      doSubmit();
    }
  });
  sendBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    doSubmit();
  });
  bar.append(micBtn, inp, sendBtn);
  wrap.append(bar);

  // 语音模式四档快切条（彻底关闭 / 按住说 / 长语音 / 智能混合）
  const modeBar = el("div", "pet-voice-modes");
  for (const m of VOICE_MODE_META) {
    const b = el("button", `pet-vm-btn${curVoiceMode === m.id ? " on" : ""}${m.id === "off" ? " is-off-opt" : ""}`, m.label);
    b.type = "button";
    attachTooltip(b, m.desc);
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      void setVoiceMode(m.id);
    });
    modeBar.append(b);
  }
  wrap.append(modeBar);

  const foot = el("div", "pet-chat-foot");
  const spkToggle = el("button", "hd-link xs", petCfg.voiceAutoSpeak ? "自动朗读:开" : "自动朗读:关");
  spkToggle.type = "button";
  spkToggle.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const next = !petCfg.voiceAutoSpeak;
    store.settings = { ...settings, pet: { ...petCfg, voiceAutoSpeak: next } };
    if (!next) {
      stopPetSpeech();
      setSpeakingVisual(false);
    }
    render(true);
    await api.saveSettings({ pet: { voiceAutoSpeak: next } });
  });
  const clrBtn = el("button", "hd-link xs", "清空对话");
  clrBtn.type = "button";
  clrBtn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await api.petChatClear();
    chatMessages = [];
    render(true);
  });
  foot.append(spkToggle, clrBtn);
  wrap.append(foot);
  return wrap;
}

function buildNotesBody(settings) {
  ensureNotesLoaded();
  const wrap = el("div", "pet-notes-wrap");

  // 编辑态：单列编辑（标题 / 分类 / 关联待办 / 正文，600ms 自动保存，无保存按钮）
  if (noteEditing && noteDraft) {
    const top = el("div", "pet-notes-top");
    const backBtn = el("button", "hd-link xs", "← 返回列表");
    backBtn.type = "button";
    backBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      await flushNoteDraft();
      noteEditing = false;
      render(true);
    });
    const saveBadge = el("span", "pet-note-autosave", noteDraft.dirty ? "保存中…" : "已自动保存");
    top.append(backBtn, saveBadge);
    wrap.append(top);

    const titleInp = document.createElement("input");
    titleInp.type = "text";
    titleInp.className = "pet-todo-input";
    titleInp.placeholder = "便签标题…";
    titleInp.value = noteDraft.title || "";
    titleInp.addEventListener("mousedown", (ev) => ev.stopPropagation());
    titleInp.addEventListener("input", () => {
      noteDraft.title = titleInp.value;
      saveBadge.textContent = "编辑中…";
      scheduleNoteAutoSave();
    });
    titleInp.addEventListener("blur", () => { void flushNoteDraft(); });

    const metaRow = el("div", "pet-note-meta-row");
    const catInp = document.createElement("input");
    catInp.type = "text";
    catInp.className = "pet-todo-input sm";
    catInp.placeholder = "分类标签（如 灵感/发版）";
    catInp.value = noteDraft.category || "";
    catInp.addEventListener("mousedown", (ev) => ev.stopPropagation());
    catInp.addEventListener("input", () => {
      noteDraft.category = catInp.value;
      scheduleNoteAutoSave();
    });

    const todoSel = document.createElement("select");
    todoSel.className = "pet-note-select";
    const optNone = document.createElement("option");
    optNone.value = "";
    optNone.textContent = "不关联待办";
    todoSel.append(optNone);
    for (const td of (store.todos?.items ?? []).slice(0, 15)) {
      const o = document.createElement("option");
      o.value = td.id;
      o.textContent = `待办: ${td.text.slice(0, 14)}`;
      if (noteDraft.todoId === td.id) o.selected = true;
      todoSel.append(o);
    }
    todoSel.addEventListener("mousedown", (ev) => ev.stopPropagation());
    todoSel.addEventListener("change", () => {
      noteDraft.todoId = todoSel.value || null;
      scheduleNoteAutoSave();
    });
    metaRow.append(catInp, todoSel);

    const bodyArea = document.createElement("textarea");
    bodyArea.className = "pet-note-textarea";
    bodyArea.placeholder = "支持 Markdown：# 标题、- 列表、**加粗**、`代码`、> 引用（停顿 600ms 自动落盘）";
    bodyArea.value = noteDraft.body || "";
    bodyArea.addEventListener("mousedown", (ev) => ev.stopPropagation());
    bodyArea.addEventListener("input", () => {
      noteDraft.body = bodyArea.value;
      saveBadge.textContent = "编辑中…";
      scheduleNoteAutoSave();
    });
    bodyArea.addEventListener("blur", () => { void flushNoteDraft(); });

    wrap.append(titleInp, metaRow, bodyArea);
    return wrap;
  }

  // 详情预览态（先看渲染后的 Markdown，点编辑再进编辑态，防止误改）
  const activeNote = noteSelectedId ? notesItems.find((n) => n.id === noteSelectedId) : null;
  if (activeNote) {
    const top = el("div", "pet-notes-top");
    const backBtn = el("button", "hd-link xs", "← 全部便签");
    backBtn.type = "button";
    backBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      noteSelectedId = null;
      render(true);
    });
    const acts = el("div", "pet-modes");
    const pinBtn = el("button", "hd-link xs", activeNote.pinned ? "取消置顶" : "置顶");
    pinBtn.type = "button";
    pinBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const res = await api.togglePinNote(activeNote.id);
      if (res?.ok) {
        notesItems = res.items || notesItems;
        render(true);
      }
    });
    const editBtn = el("button", "mh-btn primary xs", "编辑");
    editBtn.type = "button";
    editBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      noteDraft = {
        id: activeNote.id,
        title: activeNote.title,
        category: activeNote.category || "",
        todoId: activeNote.todoId || null,
        body: activeNote.body || "",
        dirty: false,
      };
      noteEditing = true;
      render(true);
    });
    const delBtn = el("button", "hd-link xs", "删除");
    delBtn.type = "button";
    delBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const res = await api.deleteNote(activeNote.id);
      if (res?.ok) {
        notesItems = res.items || [];
        noteSelectedId = null;
        render(true);
      }
    });
    acts.append(pinBtn, editBtn, delBtn);
    top.append(backBtn, acts);
    wrap.append(top);

    const headRow = el("div", "pet-note-detail-head");
    headRow.append(el("b", "", `${activeNote.pinned ? "[置顶] " : ""}${activeNote.title}`));
    if (activeNote.category) headRow.append(el("span", "pet-note-cat", activeNote.category));
    wrap.append(headRow);

    if (activeNote.todoId) {
      const linked = (store.todos?.items ?? []).find((t) => t.id === activeNote.todoId);
      if (linked) {
        const linkBtn = el("button", "pet-note-link", `关联待办：${linked.text.slice(0, 22)}`);
        linkBtn.type = "button";
        linkBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          activeTab = "todos";
          render(true);
        });
        wrap.append(linkBtn);
      }
    }

    const mdView = el("div", "pet-note-md");
    mdView.innerHTML = renderNoteMarkdown(activeNote.body || "");
    wrap.append(mdView);
    return wrap;
  }

  // 列表态：搜索 + 新建便签 + 置顶优先列表
  const bar = el("div", "pet-todo-add");
  const searchInp = document.createElement("input");
  searchInp.type = "text";
  searchInp.className = "pet-todo-input";
  searchInp.placeholder = "搜索便签标题或正文…";
  searchInp.value = noteSearch;
  searchInp.addEventListener("mousedown", (ev) => ev.stopPropagation());
  searchInp.addEventListener("input", () => {
    noteSearch = searchInp.value;
    void refreshNotes();
  });

  const newBtn = el("button", "mh-btn primary xs", "+ 新建");
  newBtn.type = "button";
  newBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    noteDraft = { id: null, title: "", category: "", todoId: null, body: "", dirty: false };
    noteEditing = true;
    render(true);
  });
  bar.append(searchInp, newBtn);
  wrap.append(bar);

  if (!notesItems.length) {
    wrap.append(el("div", "pet-todo-empty", "暂无便签，按 N 随时唤出随手记，或对小鹊说「记便签 xxx」～"));
  } else {
    const list = el("div", "pet-todo-list");
    for (const n of notesItems.slice(0, 12)) {
      const row = el("button", `pet-note-row${n.pinned ? " is-pinned" : ""}`);
      row.type = "button";
      const topLine = el("div", "pet-note-row-top");
      topLine.append(el("span", "pet-note-row-title", `${n.pinned ? "[置顶] " : ""}${n.title}`));
      if (n.category) topLine.append(el("span", "pet-note-cat", n.category));
      const previewText = String(n.body || "").replace(/\s+/g, " ").trim().slice(0, 38) || "（无正文）";
      row.append(topLine, el("div", "pet-note-row-sub", previewText));
      row.addEventListener("click", (ev) => {
        ev.stopPropagation();
        noteSelectedId = n.id;
        noteEditing = false;
        render(true);
      });
      list.append(row);
    }
    wrap.append(list);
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

  // 四标签切换：管家 / 聊天 / 待办 / 便签
  const tabs = el("div", "pet-tabs");
  const openTodos = store.todos?.openCount ?? 0;
  const opsTab = el("button", `pet-tab${activeTab === "ops" ? " on" : ""}`, "管家");
  opsTab.type = "button";
  opsTab.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await flushNoteDraft();
    activeTab = "ops";
    render(true);
  });
  const chatTab = el("button", `pet-tab${activeTab === "chat" ? " on" : ""}`, "聊天");
  chatTab.type = "button";
  chatTab.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await flushNoteDraft();
    activeTab = "chat";
    ensureChatHistory();
    render(true);
  });
  const todoTab = el("button", `pet-tab${activeTab === "todos" ? " on" : ""}`, openTodos > 0 ? `待办 ${openTodos}` : "待办");
  todoTab.type = "button";
  todoTab.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await flushNoteDraft();
    activeTab = "todos";
    render(true);
  });
  const noteTab = el("button", `pet-tab${activeTab === "notes" ? " on" : ""}`, "便签");
  noteTab.type = "button";
  noteTab.addEventListener("click", (ev) => {
    ev.stopPropagation();
    activeTab = "notes";
    void ensureNotesLoaded();
    render(true);
  });
  tabs.append(opsTab, chatTab, todoTab, noteTab);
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

  if (activeTab === "chat") {
    body.append(buildChatBody(settings));
    card.append(body);
    return card;
  }

  if (activeTab === "todos" && asks.length === 0) {
    body.append(buildTodoBody(settings));
    card.append(body);
    return card;
  }

  if (activeTab === "notes" && asks.length === 0) {
    body.append(buildNotesBody(settings));
    card.append(body);
    return card;
  }

  // 番茄专注状态条（开启时置顶显示剩余时间与一键结束）
  if (focusState.active) {
    const fBar = el("div", "pet-focus-bar");
    fBar.append(
      el("span", "", "专注计时中"),
      el("b", "pet-focus-cd tabular", fmtClock(focusState.remainingSec)),
    );
    const stopFBtn = el("button", "hd-link xs", "结束");
    stopFBtn.type = "button";
    stopFBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      stopFocus(false);
    });
    fBar.append(stopFBtn);
    body.append(fBar);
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

  // 4. 快捷操作底栏：切换 HUD 双形态（常规屏 / 刘海屏）/ 打盹 / 隐藏桌宠
  const foot = el("div", "pet-cfoot");
  const modeWrap = el("div", "pet-modes");
  const curHudMode = settings.hudMode === "notch" || settings.notch === true ? "notch" : "bar";
  for (const [mId, lbl] of [["bar", "常规屏"], ["notch", "刘海屏"]]) {
    const b = el("button", `pet-mode-btn${curHudMode === mId ? " on" : ""}`, lbl);
    b.type = "button";
    b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const patch = mId === "notch"
        ? { hudMode: "notch", notch: true, position: "top-center" }
        : { hudMode: "bar", notch: false };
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
  const allowed = new Set(Array.isArray(petCfg.menuItems) && petCfg.menuItems.length ? petCfg.menuItems : [
    "chat", "todos", "notes", "focus", "feed", "fly", "summon", "voice", "skin", "sleep", "clickThrough",
  ]);

  if (allowed.has("skin")) {
    menu.append(el("div", "pet-menu-title", "切换皮肤"));
    const skinRow = el("div", "pet-menu-row");
    for (const s of getAllPetSkins()) {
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
  }

  menu.append(el("div", "pet-menu-title", "工坊与陪伴"));
  const sizeRow = el("div", "pet-menu-row");
  if (allowed.has("chat")) {
    const chatOpt = el("button", "pet-chip-opt", "聊天 (M)");
    chatOpt.type = "button";
    chatOpt.addEventListener("click", () => {
      menuOpen = false;
      activeTab = "chat";
      cardOpen = true;
      ensureChatHistory();
      render(true);
    });
    sizeRow.append(chatOpt);
  }
  if (allowed.has("todos")) {
    const todoOpt = el("button", "pet-chip-opt", "待办 (D)");
    todoOpt.type = "button";
    todoOpt.addEventListener("click", () => {
      menuOpen = false;
      activeTab = "todos";
      cardOpen = true;
      render(true);
    });
    sizeRow.append(todoOpt);
  }
  if (allowed.has("notes")) {
    const noteOpt = el("button", "pet-chip-opt", "便签 (N)");
    noteOpt.type = "button";
    noteOpt.addEventListener("click", () => {
      menuOpen = false;
      activeTab = "notes";
      cardOpen = true;
      void ensureNotesLoaded();
      render(true);
    });
    sizeRow.append(noteOpt);
  }
  if (allowed.has("focus")) {
    const focusOpt = el("button", `pet-chip-opt${focusState.active ? " on" : ""}`, focusState.active ? "结束专注" : `专注 ${petCfg.focusMinutes || 25}m`);
    focusOpt.type = "button";
    focusOpt.addEventListener("click", () => {
      menuOpen = false;
      if (focusState.active) stopFocus(false);
      else startFocus(petCfg.focusMinutes || 25);
    });
    sizeRow.append(focusOpt);
  }
  if (allowed.has("sleep")) {
    const sleepOpt = el("button", `pet-chip-opt${petCfg.sleep ? " on" : ""}`, petCfg.sleep ? "唤醒" : "睡觉 (S)");
    sleepOpt.type = "button";
    sleepOpt.addEventListener("click", () => {
      menuOpen = false;
      toggleSleepMode();
    });
    sizeRow.append(sleepOpt);
  }
  if (sizeRow.childNodes.length) menu.append(sizeRow);

  menu.append(el("div", "pet-menu-title", "物理互动与飞行"));
  const flyRow = el("div", "pet-menu-row");
  if (allowed.has("fly")) {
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
    flyRow.append(flyOpt);
  }
  if (allowed.has("summon")) {
    const callOpt = el("button", "pet-chip-opt", "唤到光标 (C)");
    callOpt.type = "button";
    callOpt.addEventListener("click", () => {
      menuOpen = false;
      render(true);
      summonToCursor();
    });
    flyRow.append(callOpt);
  }
  if (allowed.has("feed")) {
    const feedOpt = el("button", "pet-chip-opt", "投喂浆果");
    feedOpt.type = "button";
    feedOpt.addEventListener("click", () => {
      menuOpen = false;
      feedPet();
    });
    flyRow.append(feedOpt);
  }
  if (petCfg.physicsThrow !== false) {
    const throwOpt = el("button", "pet-chip-opt", "弹跳抛起");
    throwOpt.type = "button";
    throwOpt.addEventListener("click", () => {
      menuOpen = false;
      render(true);
      launchPhysicsThrow({ vx: (Math.random() < 0.5 ? -1 : 1) * 560, vy: -760 });
    });
    flyRow.append(throwOpt);
  }
  if (allowed.has("clickThrough")) {
    const ctOpt = el("button", `pet-chip-opt${petCfg.clickThrough ? " on" : ""}`, petCfg.clickThrough ? "穿透 · 开" : "鼠标穿透 (X)");
    ctOpt.type = "button";
    ctOpt.addEventListener("click", () => {
      menuOpen = false;
      toggleClickThrough();
    });
    flyRow.append(ctOpt);
  }
  if (flyRow.childNodes.length) menu.append(flyRow);

  if (allowed.has("voice")) {
    menu.append(el("div", "pet-menu-title", `语音模式（热键 ${settings.hotkeys?.voice || "RightAlt"}）`));
    const voiceRow = el("div", "pet-menu-row");
    const curVm = petCfg.voiceMode || "ptt";
    for (const vm of VOICE_MODE_META) {
      const b = el("button", `pet-chip-opt${curVm === vm.id ? " on" : ""}`, vm.label);
      b.type = "button";
      b.addEventListener("click", () => {
        menuOpen = false;
        void setVoiceMode(vm.id);
      });
      voiceRow.append(b);
    }
    menu.append(voiceRow);
  }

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
  const spriteSize = sizePx(petCfg);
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
  if (mood === "sleep" && sleepStage === "awake") {
    setSleepStageTransition(true);
  } else if (mood !== "sleep" && (sleepStage === "sleep-enter" || sleepStage === "sleep-loop")) {
    setSleepStageTransition(false);
  }
  const effectivePose = mood === "sleep" ? "sleep" : petPose;
  root.dataset.mood = mood;
  root.dataset.pose = effectivePose;
  root.dataset.sleepStage = sleepStage;

  const autoShowAsk = asks.length > 0 && petCfg.autoBubble !== false;
  const showCard = autoShowAsk || cardOpen;

  const sig = JSON.stringify([
    skin,
    petCfg.size,
    petCfg.scale,
    petCfg.sleep,
    petCfg.freeFlight,
    petCfg.physicsThrow,
    petCfg.clickThrough,
    petCfg.affinity ?? 0,
    focusState.active,
    notesItems.length,
    noteSelectedId,
    noteEditing,
    mood,
    sleepStage,
    effectivePose,
    petFacing,
    showTreatFx,
    showCard,
    activeTab,
    menuOpen,
    chitchat,
    chatMessages.length,
    chatMessages[chatMessages.length - 1]?.id ?? "",
    chatSending,
    chatInterim,
    voiceListening,
    voiceState,
    petCfg.voiceMode,
    petCfg.voiceAutoSpeak,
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
    const bubble = el("div", `hud-glass pet-say${chitchatAction ? " is-action" : ""}`);
    bubble.append(el("span", "", chitchat));
    if (petCfg.voiceEnabled !== false) {
      const spkBtn = el("button", "pet-say-spk");
      spkBtn.append(uiIcon("volume", 12));
      spkBtn.type = "button";
      attachTooltip(spkBtn, "让小鹊读出这句话");
      spkBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        speakLine(chitchat, { force: true });
      });
      bubble.append(spkBtn);
    }
    if (chitchatAction?.onClick) {
      bubble.addEventListener("click", (ev) => {
        ev.stopPropagation();
        chitchatAction.onClick();
      });
    }
    stage.append(bubble);
    // 二分查找最平衡宽度，消除孤字与右侧大片空白（借鉴 Coopanion balancedWidth）
    requestAnimationFrame(() => balancedWidth(bubble, { minW: 84, maxW: 246 }));
  }

  // ── 2. 小鹊本体 + 自适应象限悬停浮坞 + 底部信息胶囊 ───────────
  const dockSide = resolveDockSide();
  const spriteBox = el("div", `pet-sprite-box dock-${dockSide}`);

  const spriteBtn = el("div", `pet-sprite-wrap facing-${petFacing}`);
  spriteBtn.style.setProperty("--pet-tilt", `${petTiltDeg.toFixed(1)}deg`);
  spriteBtn.setAttribute("role", "button");
  const spriteInner = el("div", "pet-sprite-inner");
  spriteInner.append(buildPetSvg(skin, mood, spriteSize, effectivePose, sleepStage));
  if (voiceSpeaking) {
    const wave = el("span", "pet-voice-wave");
    wave.setAttribute("aria-hidden", "true");
    wave.append(el("i"), el("i"), el("i"));
    spriteInner.append(wave);
  }
  if (showTreatFx) {
    const fx = el("span", "pet-treat-fx");
    fx.append(uiIcon("berry", 14));
    spriteInner.append(fx);
  }
  spriteBtn.append(spriteInner);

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
  let didHoldVoice = false;
  let spriteHoldTimer = null;
  let suppressClick = false;
  spriteBtn.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0) return;
    lastActivityAt = Date.now();
    dragStart = { x: ev.screenX, y: ev.screenY };
    didDrag = false;
    didHoldVoice = false;
    // 长按小鹊本体 ≥320ms 直接按住语音说话（voiceMode !== "off" 且未睡觉）
    if (!petCfg.sleep && (petCfg.voiceMode || "ptt") !== "off") {
      clearTimeout(spriteHoldTimer);
      spriteHoldTimer = setTimeout(() => {
        spriteHoldTimer = null;
        if (!dragStart || didDrag) return;
        didHoldVoice = true;
        suppressClick = true;
        activeTab = "chat";
        cardOpen = true;
        ensureChatHistory();
        void voiceCtrl.startPtt();
      }, 320);
    }
  });
  spriteBtn.addEventListener("mousemove", (ev) => {
    // 1. 拖拽拎起检测
    if (dragStart && !didDrag && !didHoldVoice && petCfg.interactive !== false) {
      if (Math.hypot(ev.screenX - dragStart.x, ev.screenY - dragStart.y) > 5) {
        clearTimeout(spriteHoldTimer);
        spriteHoldTimer = null;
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
    clearTimeout(spriteHoldTimer);
    spriteHoldTimer = null;
    if (didHoldVoice) {
      didHoldVoice = false;
      dragStart = null;
      void voiceCtrl.stopPtt();
      setTimeout(() => { suppressClick = false; }, 160);
      return;
    }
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
  spriteBtn.addEventListener("mouseleave", () => {
    clearTimeout(spriteHoldTimer);
    spriteHoldTimer = null;
    if (didHoldVoice) {
      didHoldVoice = false;
      void voiceCtrl.stopPtt();
    }
    dragStart = null;
  });
  spriteBtn.addEventListener("dblclick", (ev) => {
    ev.stopPropagation();
    if (suppressClick) return;
    if (petCfg.sleep) {
      toggleSleepMode();
      return;
    }
    const dblAction = petCfg.dblClickAction || "pet";
    if (dblAction === "chat") {
      menuOpen = false;
      activeTab = "chat";
      cardOpen = true;
      ensureChatHistory();
      render(true);
      return;
    }
    if (dblAction === "continuous") {
      if ((petCfg.voiceMode || "ptt") === "off") void setVoiceMode("continuous");
      else void voiceCtrl.toggleContinuous();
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
  // 滚轮滑过小鹊本体：无级缩放尺寸（64px–140px）+ Q 弹回馈 + 节流保存
  spriteBtn.addEventListener("wheel", (ev) => {
    if (cardOpen || menuOpen) return;
    ev.preventDefault();
    ev.stopPropagation();
    const cur = sizePx(petCfg);
    const next = Math.min(140, Math.max(64, cur + (ev.deltaY < 0 ? 6 : -6)));
    if (next === cur) return;
    store.settings = { ...settings, pet: { ...petCfg, scale: next } };
    render(true);
    triggerSquash(ev.deltaY < 0 ? 0.9 : 0.86);
    clearTimeout(wheelScaleTimer);
    wheelScaleTimer = setTimeout(() => {
      api.saveSettings({ pet: { scale: next } }).catch(() => {});
    }, 320);
  }, { passive: false });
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

  const dChat = el("button", "pet-dock-btn");
  dChat.type = "button";
  dChat.append(uiIcon("chat", 13));
  attachTooltip(dChat, "和小鹊文字/语音聊天 (M)");
  dChat.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menuOpen = false;
    if (cardOpen && activeTab === "chat") {
      cardOpen = false;
    } else {
      activeTab = "chat";
      cardOpen = true;
      ensureChatHistory();
    }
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
    const allSkins = getAllPetSkins();
    const idx = allSkins.findIndex((s) => s.id === skin);
    const nextSkin = allSkins[(idx + 1) % allSkins.length];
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
  dFeed.append(uiIcon("berry", 13));
  attachTooltip(dFeed, "投喂浆果（亲密度 +3）");
  dFeed.addEventListener("click", (ev) => {
    ev.stopPropagation();
    feedPet();
  });

  const dFly = el("button", "pet-dock-btn");
  dFly.type = "button";
  dFly.append(uiIcon("feather", 13));
  attachTooltip(dFly, "唤小鹊飞到光标旁 (C)");
  dFly.addEventListener("click", (ev) => {
    ev.stopPropagation();
    summonToCursor();
  });

  const dNote = el("button", "pet-dock-btn");
  dNote.type = "button";
  dNote.append(uiIcon("news", 13));
  attachTooltip(dNote, "Markdown 随手便签 (N)");
  dNote.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menuOpen = false;
    if (cardOpen && activeTab === "notes") {
      void flushNoteDraft();
      cardOpen = false;
    } else {
      activeTab = "notes";
      cardOpen = true;
      void ensureNotesLoaded();
    }
    render(true);
  });

  const dFocus = el("button", "pet-dock-btn");
  dFocus.type = "button";
  dFocus.append(uiIcon("clock", 13));
  attachTooltip(dFocus, focusState.active ? "结束番茄专注 (P)" : `开启 ${petCfg.focusMinutes || 25} 分钟专注 (P)`);
  dFocus.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (focusState.active) stopFocus(false);
    else startFocus(petCfg.focusMinutes || 25);
  });

  const dDash = el("button", "pet-dock-btn");
  dDash.type = "button";
  dDash.append(uiIcon("external", 12));
  attachTooltip(dDash, "打开指挥台");
  dDash.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDashboard();
  });

  dock.append(dCard, dChat, dTodo, dNote, dFocus, dFeed, dFly, dSkin, dSleep, dDash);
  spriteBox.append(dock);

  // 地面信息胶囊（实时语音状态 > 番茄专注 > 待批 > 工作中 > 待办 > 遥测；双击开关长语音，右键快切语音模式）
  const soonReset = upcomingResets(store.quotas, 1)[0] ?? null;
  const activeWorker = (engines.all ?? []).find((e) => e.status === "working");
  let pillText = "小鹊 · 待命中";
  let pillCls = "";
  if (voiceState === "continuous") {
    pillText = "长语音聆听中";
    pillCls = "rec";
  } else if (voiceState === "ptt") {
    pillText = "正在录音…";
    pillCls = "rec";
  } else if (voiceState === "transcribing") {
    pillText = "语音转写中…";
    pillCls = "ok";
  } else if (focusState.active && asks.length === 0) {
    pillText = `专注 ${fmtClock(focusState.remainingSec)}`;
    pillCls = "focus";
  } else if (petCfg.sleep && asks.length === 0) {
    pillText = "Zzz · 打盹中";
  } else if (asks.length > 0) {
    pillText = `${asks.length} 项待批`;
    pillCls = "warn";
  } else if (workingN > 0) {
    pillText = activeWorker ? `${activeWorker.short} 工作中` : `${workingN} 工作中`;
    pillCls = "ok";
  } else if (openTodos > 0) {
    pillText = `${openTodos} 项待办`;
  } else if (store.tokens?.totals?.total > 0) {
    const tStr = shortNum(store.tokens.totals.total);
    const rStr = soonReset?.resetsAt ? ` · ↻${shortUntil(soonReset.resetsAt).replace("重置", "")}` : "";
    pillText = `${tStr}${rStr}`;
  }
  const groundPill = el("button", `pet-ground-pill ${pillCls}`.trim());
  groundPill.type = "button";
  if (pillCls === "rec" || pillCls === "warn" || pillCls === "ok" || pillCls === "focus") {
    const dot = el("i", `pgp-dot ${pillCls}`);
    dot.setAttribute("aria-hidden", "true");
    groundPill.append(dot);
  }
  groundPill.append(el("span", "pgp-txt", pillText));
  if (pillCls === "focus") {
    const pct = focusState.totalSec > 0 ? Math.max(0, Math.min(100, (focusState.remainingSec / focusState.totalSec) * 100)) : 0;
    groundPill.style.setProperty("--focus-pct", `${pct.toFixed(1)}%`);
  }
  attachTooltip(groundPill, "单击展开卡片 · 双击开/关长语音 · 右键切换语音模式");
  groundPill.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (voiceState === "continuous") {
      void voiceCtrl.stop({ hard: false, flush: true });
      return;
    }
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
  groundPill.addEventListener("dblclick", (ev) => {
    ev.stopPropagation();
    if ((petCfg.voiceMode || "ptt") === "off") {
      void setVoiceMode("continuous");
    } else {
      void voiceCtrl.toggleContinuous();
    }
  });
  groundPill.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const curVm = petCfg.voiceMode || "ptt";
    const idx = VOICE_MODE_META.findIndex((m) => m.id === curVm);
    void setVoiceMode(VOICE_MODE_META[(idx + 1) % VOICE_MODE_META.length].id);
  });
  spriteBox.append(groundPill);

  stage.append(spriteBox);
  root.replaceChildren(stage);

  const safeSpriteW = Math.max(188, spriteSize + 114);
  const wantW = showCard ? 336 : menuOpen ? 290 : (chitchat && !petCfg.sleep) ? Math.max(256, safeSpriteW) : safeSpriteW;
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

// 鼠标穿透有限租约续租：仅当指针停留在桌宠/面板/菜单/气泡等交互区时向 Rust 申请 1500ms 租约
root.addEventListener("pointermove", (ev) => {
  const hit = ev.target?.closest?.(".pet-sprite-box, .pet-card, .pet-menu, .pet-bubble, .pet-dock");
  setPetMouseLease(Boolean(hit));
});
root.addEventListener("pointerleave", () => {
  setPetMouseLease(false);
});

// 快捷键支持（非输入框焦点时）：T 管家卡 / D 待办 / S 睡觉唤醒 / Space 摸头 / Escape 收起 / Esc×2 急停
let lastEscTapAt = 0;
window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    const now = Date.now();
    if (now - lastEscTapAt <= 400) {
      lastEscTapAt = 0;
      ev.preventDefault();
      triggerEmergencyStop();
      return;
    }
    lastEscTapAt = now;
  }
  if (isUserTypingInPet()) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      document.activeElement?.blur?.();
    }
    return;
  }
  const k = ev.key.toLowerCase();
  if (k === "escape") {
    if (voiceCtrl.active) {
      ev.preventDefault();
      void voiceCtrl.stop({ hard: false, flush: true });
      return;
    }
    if (menuOpen || cardOpen) {
      ev.preventDefault();
      menuOpen = false;
      cardOpen = false;
      render(true);
    }
  } else if (k === "v") {
    ev.preventDefault();
    void toggleVoiceInput();
  } else if (k === "t") {
    ev.preventDefault();
    menuOpen = false;
    activeTab = "ops";
    cardOpen = !cardOpen;
    render(true);
  } else if (k === "m") {
    ev.preventDefault();
    menuOpen = false;
    if (cardOpen && activeTab === "chat") {
      cardOpen = false;
    } else {
      activeTab = "chat";
      cardOpen = true;
      ensureChatHistory();
    }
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
  } else if (k === "n") {
    ev.preventDefault();
    menuOpen = false;
    if (cardOpen && activeTab === "notes") {
      void flushNoteDraft();
      cardOpen = false;
    } else {
      activeTab = "notes";
      cardOpen = true;
      void ensureNotesLoaded();
    }
    render(true);
  } else if (k === "p") {
    ev.preventDefault();
    if (focusState.active) stopFocus(false);
    else startFocus(store.settings?.pet?.focusMinutes || 25);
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
        agentId: a.client || a.agent || "",
        dedupId: `ask:${a.id}`,
        settings: store.settings,
        bridge,
      });
      speakLine(a.kind === "question" ? "有 Agent 正在等你回答问题" : `收到新的权限审批，工具是 ${a.toolName || "工具调用"}`);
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
      } else if (store.settings?.pet?.workChatter !== false && !store.settings?.pet?.sleep && !focusState.active) {
        // 8 态工具级导演（借鉴 agent-hud-open wants.rs + dsh-pet：精确播报改文件/跑长命令/翻代码/压缩上下文）
        const activeAsks = (store.channel?.asks ?? []).filter((a) => !a.answered);
        const cue = resolveDirectorCue({
          engines: enginesNow,
          asks: activeAsks,
          focus: focusState,
          sleep: Boolean(store.settings?.pet?.sleep),
          recommendations: store.recommendations,
        });
        const cueKey = `${cue.state}:${cue.client || ""}:${cue.line}`;
        if (cue.line && cueKey !== lastDirectorKey && cue.state !== "idle" && cue.state !== "sleep" && cue.state !== "focus") {
          lastDirectorKey = cueKey;
          lastActivityAt = Date.now();
          if (!flightAnim && !physicsAnim && cue.pose) petPose = cue.pose;
          say(cue.line, 4400, cue.sessionId ? { onClick: () => openSession(cue.sessionId) } : null);
        }
        // 刚完成的 Agent：衔枝报喜 + 可点击直达
        for (const [cid, prev] of prevWorkingMap.entries()) {
          if (!curWorking.has(cid)) {
            lastActivityAt = Date.now();
            happyUntil = Date.now() + 3400;
            petPose = "celebrate";
            playSound("complete", store.settings?.sound);
            say(`${prev.short} 已完成：${prev.summary.slice(0, 24)}（点击直达）`, 5200, prev.sessionId ? { onClick: () => openSession(prev.sessionId) } : null, { speak: true });
            setTimeout(() => { if (!flightAnim && !physicsAnim) { petPose = "perch"; render(true); } }, 3200);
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

api.petPacks().then((res) => {
  if (res?.ok && Array.isArray(res.packs) && res.packs.length) {
    setCustomPetPacks(res.packs);
    render(true);
  }
}).catch(() => {});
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
  } else if (type === "notes") {
    sseConnected = true;
    void refreshNotes();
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
