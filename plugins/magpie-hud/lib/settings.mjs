// 鹊楼的设置：桌面 HUD 的位置、尺寸、透明度、刘海模式、显示哪些分区。
//
// 谁读它：
//   - 桌面桥（desktop/main.go）读 /api/settings 决定窗口贴哪、多大；
//   - 页面（webapp/app.js）读同一份决定透明度、刘海圆角、显示哪些分区。
// 一份设置两个消费者，避免「窗口在左边、页面以为自己在顶部」这类错位。
//
// 位置取值：
//   top-center / top-left / top-right  贴屏幕顶部（刘海模式再贴紧 0）
//   left / right                       贴屏幕左/右缘，垂直居中
//   custom                             用户拖过，用 x/y
//
// 落盘在 <home>/.magpie-agents/hud-settings.json，原子整写（照 journal）。
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";

export const POSITIONS = [
  "top-center",
  "top-left",
  "top-right",
  "bottom-center",
  "bottom-left",
  "bottom-right",
  "left",
  "right",
  "custom",
];
export const HUD_MODES = ["bar", "notch", "orb", "dock"];
export const POLARITIES = ["remaining", "used"];
export const CURRENCIES = ["USD", "CNY"];
export const SOUND_PRESETS = ["magpie", "chime", "wood", "cyber", "mute"];
export const PET_SKINS = ["real", "cyber", "ink", "pixel", "spirit", "mecha"];
export const PET_SIZES = ["sm", "md", "lg"];
export const PET_FLIGHT_MODES = ["off", "calm", "lively"];
export const USAGE_SCOPES = ["all", "gateway"];
export const RECEIPT_THEMES = ["thermal", "cyber"];
export const INTEL_PROVIDER_IDS = ["aihot", "si-reset", "vendor-status", "openrouter", "hn", "hf"];
export const UPDATE_MODES = ["notify", "auto"];
export const UPDATE_MIRRORS = ["auto", "cn", "official"];
export const UPDATE_INTERVALS = [0, 6, 12, 24];
export const NETWORK_PROFILE_MODES = ["auto", "cn-direct", "global-direct", "proxy", "offline"];

export const DEFAULTS = {
  enabled: true,          // 是否拉起桌面桥
  hudMode: "bar",         // bar（灵动药丸） | notch（刘海双翼） | orb（圆形星环） | dock（侧边竖条）
  position: "top-center",
  screen: "",             // "" = 主屏；否则是显示器 ID（桥上报的）
  x: 0,
  y: 0,
  // autoShape 为真时尺寸由吸附边决定（顶部宽扁、侧边窄高），width/height 只作参考
  autoShape: true,
  theme: "auto",          // auto（跟 magpie 的 theme） | dark | light
  quotaPolarity: "remaining", // remaining（默认看剩余） | used（看已用）
  currency: "USD",        // USD | CNY
  cnyRate: 7.25,          // USD → CNY 换算汇率
  usageScope: "all",      // all（全本机总计） | gateway（严格对齐 Magpie 网关口径）
  receiptTheme: "thermal", // thermal（复古热敏纸） | cyber（暗夜赛博）
  privacyMode: false,     // 隐私脱敏模式（录屏/截图时模糊账号与金额）
  orbProviders: [],       // 悬浮球左右半环优先展示的 2 个 provider（空 = 自动取最紧/最活跃前 2）
  planBudgets: {},        // 各 provider 月订阅费（美元），用于计算回本倍率
  width: 560,
  height: 160,
  opacity: 0.94,          // 0.25 – 1
  notch: false,           // 刘海屏：贴顶、上方直角下方圆角、双翼避让刘海
  notchWidth: 180,        // 物理刘海安全区宽度（px，用于刘海双翼避让）
  edgeAutoHide: false,    // 标准屏吸边半隐藏（鼠标移入自动滑出）
  edgeSnap: true,         // 拖拽靠近或超出屏幕边缘时自动吸附到对应边缘
  edgeSnapThreshold: 28,  // 吸附触发距离阈值（逻辑 px，8..96）
  edgeAutoOrient: true,   // 吸附左右自动切竖条(dock)、吸附上下自动切横条(bar)、拖回中央恢复横条
  edgeSnapEdges: {
    left: true,
    right: true,
    top: true,
    bottom: true,
  },
  alwaysOnTop: true,
  sections: { quotas: true, tokens: true, sessions: true, journal: true },
  agents: [],             // 只显示这些客户端（空 = 全部）；值是 client id，如 "dsh"
  hudAgents: [],          // 桌面 HUD 里显示并排序的 Engine 列表（空 = 自动精选活跃/已装 Engine）
  hudPinnedAgents: [],    // 用户钉选常驻在 HUD 上的 Engine（即使空闲也保持显示）
  hudShowOnlyActive: true, // 默认仅展示运行中/活跃 Engine + 钉选常驻，零冗余图标
  hudShowBackgroundProcs: false, // 默认把仅后台进程挂机（无活跃会话）的客户端收纳进抽屉「已打开·空闲」
  hudMaxEngines: 6,       // HUD 最多展示的 Engine 数量（2..12）
  onlyActive: false,      // 只看活跃（在跑 / 等你 / 最近 2 小时有动静）
  showAllProviders: false, // 额度区是否显示「没在用」的 provider（默认只显示在用的）
  autoConnectChannels: true, // 自动静默接入本机已装可挂钩 Agent（DSH / Claude Code / OpenCode）
  notifications: {
    enabled: true,
    onApproval: true,
    onQuestion: true,
    onComplete: true,
    onQuota: true,
    onResetForecast: true,
    dndStart: "",         // 如 "23:00"
    dndEnd: "",           // 如 "08:00"
  },
  intel: {
    enabled: true,        // 多源重置公告与 AI 情报雷达总开关
    notifyResets: true,   // 捕获新官方重置预告时弹系统通知
    injectHudCarousel: true, // 将活跃官方重置预告插入 HUD/桌宠轮播
    providers: {
      aihot: true,
      "si-reset": true,
      "vendor-status": true,
      openrouter: true,
      hn: true,
      hf: true,
    },
  },
  sound: {
    enabled: true,
    preset: "magpie",     // magpie | chime | wood | cyber | mute
    volume: 0.72,         // 0..1
  },
  pet: {
    enabled: true,        // 互动桌宠「小鹊」独立窗口（可与顶部 HUD 并存）
    skin: "real",         // real（林间喜鹊）| cyber（赛博灵鹊）| ink（水墨团鹊）| pixel（像素机甲鹊）| spirit（极简星灵）| mecha（星轨灵鹊）
    size: "md",           // sm | md | lg
    x: -1,                // -1 = 自动右下角
    y: -1,
    autoBubble: true,     // 审批/提问/完成时自动在桌宠头顶弹气泡
    showRing: true,       // 点击/悬停可展开圆形 Engine 快捷环
    interactive: true,    // 允许摸头互动、投喂与自由拖拽
    sleep: false,         // 睡觉勿扰模式（点击或按 S 唤醒）
    workChatter: true,    // 跟随工作状态播报动态台词
    freeFlight: true,     // 允许小鹊在桌面上展翅自由飞行、蹦跳散步与停栖
    flightMode: "calm",   // off（静止）| calm（舒缓巡游）| lively（活泼高频）
    perchOnHud: true,     // 允许飞到顶部/底部 HUD 边缘停栖互动
    clickThrough: false,  // 鼠标穿透（需要操作底层窗口时开启）
    affinity: 0,          // 亲密度经验值（摸头 / 投喂 / 协作累积）
  },
  network: {
    profile: "auto",      // auto | cn-direct | global-direct | proxy | offline
    offlineMode: false,   // 强制纯本地离线模式（零外网请求）
  },
  updates: {
    autoCheck: true,          // 自动检查新版本
    mode: "notify",           // notify（仅检查并提醒） | auto（托管安装时自动静默更新）
    checkIntervalHours: 6,    // 0（仅手动） | 6 | 12 | 24
    useMirror: "auto",        // auto（跟随 Magpie chinaMirror） | cn（npmmirror） | official（npmjs）
    ignoredVersion: "",       // 忽略提醒的版本号
  },
};

function settingsPath() {
  return process.env.MAGPIE_HUD_SETTINGS || join(agentsRoot(), "hud-settings.json");
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const int = (v, def, lo, hi) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : def);

function cleanIds(arr, max = 24) {
  return Array.isArray(arr)
    ? [...new Set(arr.filter((v) => typeof v === "string" && /^[a-z][a-z0-9_-]{0,31}$/i.test(v)))].slice(0, max)
    : [];
}

function cleanBudgets(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 32) break;
    if (!/^[a-z0-9_-]{1,32}$/i.test(k)) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0 && n <= 10000) {
      out[k] = Math.round(n * 100) / 100;
      count++;
    }
  }
  return out;
}

function cleanTime(v) {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : "";
}

function cleanVersionTag(v) {
  if (typeof v !== "string") return "";
  const trimmed = v.trim().slice(0, 32);
  return /^v?\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.]+)?$/.test(trimmed) ? trimmed.replace(/^v/, "") : "";
}

// 把任意输入收敛成合法设置：坏值一律回默认，不让一个手改的 JSON 把 HUD 搞崩。
export function sanitize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const sections = r.sections && typeof r.sections === "object" ? r.sections : {};
  const notif = r.notifications && typeof r.notifications === "object" ? r.notifications : {};
  const snd = r.sound && typeof r.sound === "object" ? r.sound : {};
  const pet = r.pet && typeof r.pet === "object" ? r.pet : {};
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULTS.enabled,
    hudMode: HUD_MODES.includes(r.hudMode) ? r.hudMode : DEFAULTS.hudMode,
    position: POSITIONS.includes(r.position) ? r.position : DEFAULTS.position,
    screen: typeof r.screen === "string" ? r.screen.slice(0, 128) : DEFAULTS.screen,
    x: int(r.x, DEFAULTS.x, -10000, 10000),
    y: int(r.y, DEFAULTS.y, -10000, 10000),
    width: int(r.width, DEFAULTS.width, 240, 900),
    height: int(r.height, DEFAULTS.height, 120, 900),
    opacity: typeof r.opacity === "number" && Number.isFinite(r.opacity) ? clamp(r.opacity, 0.25, 1) : DEFAULTS.opacity,
    notch: typeof r.notch === "boolean" ? r.notch : DEFAULTS.notch,
    notchWidth: int(r.notchWidth, DEFAULTS.notchWidth, 120, 360),
    edgeAutoHide: typeof r.edgeAutoHide === "boolean" ? r.edgeAutoHide : DEFAULTS.edgeAutoHide,
    edgeSnap: typeof r.edgeSnap === "boolean" ? r.edgeSnap : DEFAULTS.edgeSnap,
    edgeSnapThreshold: int(r.edgeSnapThreshold, DEFAULTS.edgeSnapThreshold, 8, 96),
    edgeAutoOrient: typeof r.edgeAutoOrient === "boolean" ? r.edgeAutoOrient : DEFAULTS.edgeAutoOrient,
    edgeSnapEdges: (() => {
      const e = r.edgeSnapEdges && typeof r.edgeSnapEdges === "object" ? r.edgeSnapEdges : {};
      return {
        left: typeof e.left === "boolean" ? e.left : DEFAULTS.edgeSnapEdges.left,
        right: typeof e.right === "boolean" ? e.right : DEFAULTS.edgeSnapEdges.right,
        top: typeof e.top === "boolean" ? e.top : DEFAULTS.edgeSnapEdges.top,
        bottom: typeof e.bottom === "boolean" ? e.bottom : DEFAULTS.edgeSnapEdges.bottom,
      };
    })(),
    alwaysOnTop: typeof r.alwaysOnTop === "boolean" ? r.alwaysOnTop : DEFAULTS.alwaysOnTop,
    quotaPolarity: POLARITIES.includes(r.quotaPolarity) ? r.quotaPolarity : DEFAULTS.quotaPolarity,
    currency: CURRENCIES.includes(r.currency) ? r.currency : DEFAULTS.currency,
    cnyRate: typeof r.cnyRate === "number" && Number.isFinite(r.cnyRate) ? clamp(Math.round(r.cnyRate * 100) / 100, 1, 20) : DEFAULTS.cnyRate,
    usageScope: USAGE_SCOPES.includes(r.usageScope) ? r.usageScope : DEFAULTS.usageScope,
    receiptTheme: RECEIPT_THEMES.includes(r.receiptTheme) ? r.receiptTheme : DEFAULTS.receiptTheme,
    privacyMode: typeof r.privacyMode === "boolean" ? r.privacyMode : DEFAULTS.privacyMode,
    orbProviders: cleanIds(r.orbProviders, 2),
    planBudgets: cleanBudgets(r.planBudgets),
    sections: {
      quotas: typeof sections.quotas === "boolean" ? sections.quotas : DEFAULTS.sections.quotas,
      tokens: typeof sections.tokens === "boolean" ? sections.tokens : DEFAULTS.sections.tokens,
      sessions: typeof sections.sessions === "boolean" ? sections.sessions : DEFAULTS.sections.sessions,
      journal: typeof sections.journal === "boolean" ? sections.journal : DEFAULTS.sections.journal,
    },
    onlyActive: typeof r.onlyActive === "boolean" ? r.onlyActive : DEFAULTS.onlyActive,
    showAllProviders: typeof r.showAllProviders === "boolean" ? r.showAllProviders : DEFAULTS.showAllProviders,
    autoConnectChannels: typeof r.autoConnectChannels === "boolean" ? r.autoConnectChannels : DEFAULTS.autoConnectChannels,
    autoShape: typeof r.autoShape === "boolean" ? r.autoShape : DEFAULTS.autoShape,
    theme: ["auto", "dark", "light"].includes(r.theme) ? r.theme : DEFAULTS.theme,
    hudAgents: cleanIds(r.hudAgents, 24),
    hudPinnedAgents: [...new Set(cleanIds(r.hudPinnedAgents, 12).map((v) => v.toLowerCase()))],
    hudShowOnlyActive: typeof r.hudShowOnlyActive === "boolean" ? r.hudShowOnlyActive : DEFAULTS.hudShowOnlyActive,
    hudShowBackgroundProcs: typeof r.hudShowBackgroundProcs === "boolean" ? r.hudShowBackgroundProcs : DEFAULTS.hudShowBackgroundProcs,
    hudMaxEngines: int(r.hudMaxEngines, DEFAULTS.hudMaxEngines, 2, 12),
    agents: cleanIds(r.agents, 24),
    notifications: {
      enabled: typeof notif.enabled === "boolean" ? notif.enabled : DEFAULTS.notifications.enabled,
      onApproval: typeof notif.onApproval === "boolean" ? notif.onApproval : DEFAULTS.notifications.onApproval,
      onQuestion: typeof notif.onQuestion === "boolean" ? notif.onQuestion : DEFAULTS.notifications.onQuestion,
      onComplete: typeof notif.onComplete === "boolean" ? notif.onComplete : DEFAULTS.notifications.onComplete,
      onQuota: typeof notif.onQuota === "boolean" ? notif.onQuota : DEFAULTS.notifications.onQuota,
      onResetForecast: typeof notif.onResetForecast === "boolean" ? notif.onResetForecast : DEFAULTS.notifications.onResetForecast,
      dndStart: cleanTime(notif.dndStart),
      dndEnd: cleanTime(notif.dndEnd),
    },
    intel: (() => {
      const intelRaw = r.intel && typeof r.intel === "object" ? r.intel : {};
      const provRaw = intelRaw.providers && typeof intelRaw.providers === "object" ? intelRaw.providers : {};
      const providers = {};
      for (const id of INTEL_PROVIDER_IDS) {
        providers[id] = typeof provRaw[id] === "boolean" ? provRaw[id] : DEFAULTS.intel.providers[id];
      }
      return {
        enabled: typeof intelRaw.enabled === "boolean" ? intelRaw.enabled : DEFAULTS.intel.enabled,
        notifyResets: typeof intelRaw.notifyResets === "boolean" ? intelRaw.notifyResets : DEFAULTS.intel.notifyResets,
        injectHudCarousel: typeof intelRaw.injectHudCarousel === "boolean" ? intelRaw.injectHudCarousel : DEFAULTS.intel.injectHudCarousel,
        providers,
      };
    })(),
    sound: {
      enabled: typeof snd.enabled === "boolean" ? snd.enabled : DEFAULTS.sound.enabled,
      preset: SOUND_PRESETS.includes(snd.preset) ? snd.preset : DEFAULTS.sound.preset,
      volume: typeof snd.volume === "number" && Number.isFinite(snd.volume) ? clamp(Math.round(snd.volume * 100) / 100, 0, 1) : DEFAULTS.sound.volume,
    },
    pet: {
      enabled: typeof pet.enabled === "boolean" ? pet.enabled : DEFAULTS.pet.enabled,
      skin: PET_SKINS.includes(pet.skin) ? pet.skin : DEFAULTS.pet.skin,
      size: PET_SIZES.includes(pet.size) ? pet.size : DEFAULTS.pet.size,
      x: int(pet.x, DEFAULTS.pet.x, -10000, 10000),
      y: int(pet.y, DEFAULTS.pet.y, -10000, 10000),
      autoBubble: typeof pet.autoBubble === "boolean" ? pet.autoBubble : DEFAULTS.pet.autoBubble,
      showRing: typeof pet.showRing === "boolean" ? pet.showRing : DEFAULTS.pet.showRing,
      interactive: typeof pet.interactive === "boolean" ? pet.interactive : DEFAULTS.pet.interactive,
      sleep: typeof pet.sleep === "boolean" ? pet.sleep : DEFAULTS.pet.sleep,
      workChatter: typeof pet.workChatter === "boolean" ? pet.workChatter : DEFAULTS.pet.workChatter,
      freeFlight: typeof pet.freeFlight === "boolean" ? pet.freeFlight : DEFAULTS.pet.freeFlight,
      flightMode: PET_FLIGHT_MODES.includes(pet.flightMode) ? pet.flightMode : DEFAULTS.pet.flightMode,
      perchOnHud: typeof pet.perchOnHud === "boolean" ? pet.perchOnHud : DEFAULTS.pet.perchOnHud,
      clickThrough: typeof pet.clickThrough === "boolean" ? pet.clickThrough : DEFAULTS.pet.clickThrough,
      affinity: int(pet.affinity, DEFAULTS.pet.affinity, 0, 100000),
    },
    network: (() => {
      const net = r.network && typeof r.network === "object" ? r.network : {};
      return {
        profile: NETWORK_PROFILE_MODES.includes(net.profile) ? net.profile : DEFAULTS.network.profile,
        offlineMode: typeof net.offlineMode === "boolean" ? net.offlineMode : DEFAULTS.network.offlineMode,
      };
    })(),
    updates: (() => {
      const upd = r.updates && typeof r.updates === "object" ? r.updates : {};
      const iv = Number(upd.checkIntervalHours);
      return {
        autoCheck: typeof upd.autoCheck === "boolean" ? upd.autoCheck : DEFAULTS.updates.autoCheck,
        mode: UPDATE_MODES.includes(upd.mode) ? upd.mode : DEFAULTS.updates.mode,
        checkIntervalHours: UPDATE_INTERVALS.includes(iv) ? iv : DEFAULTS.updates.checkIntervalHours,
        useMirror: UPDATE_MIRRORS.includes(upd.useMirror) ? upd.useMirror : DEFAULTS.updates.useMirror,
        ignoredVersion: cleanVersionTag(upd.ignoredVersion),
      };
    })(),
  };
}

let settingsCache = null; // { path, size, mtimeMs, value }

export function resetSettingsCache() {
  settingsCache = null;
}

export function readSettings() {
  const path = settingsPath();
  try {
    if (!existsSync(path)) return sanitize(DEFAULTS);
    const st = statSync(path);
    if (settingsCache && settingsCache.path === path && settingsCache.size === st.size && settingsCache.mtimeMs === st.mtimeMs) {
      return settingsCache.value;
    }
    const parsed = sanitize(JSON.parse(readFileSync(path, "utf8")));
    settingsCache = { path, size: st.size, mtimeMs: st.mtimeMs, value: parsed };
    return parsed;
  } catch { /* 坏文件当默认 */ }
  return sanitize(DEFAULTS);
}

// 合并式写入：只覆盖传进来的字段，嵌套对象（sections / notifications / sound / pet）做浅合并。
export function writeSettings(patch) {
  const cur = readSettings();
  const p = patch && typeof patch === "object" ? patch : {};
  const merged = {
    ...cur,
    ...p,
    sections: p.sections && typeof p.sections === "object" ? { ...cur.sections, ...p.sections } : cur.sections,
    edgeSnapEdges: p.edgeSnapEdges && typeof p.edgeSnapEdges === "object" ? { ...cur.edgeSnapEdges, ...p.edgeSnapEdges } : cur.edgeSnapEdges,
    notifications: p.notifications && typeof p.notifications === "object" ? { ...cur.notifications, ...p.notifications } : cur.notifications,
    intel: p.intel && typeof p.intel === "object"
      ? {
          ...cur.intel,
          ...p.intel,
          providers: p.intel.providers && typeof p.intel.providers === "object"
            ? { ...cur.intel.providers, ...p.intel.providers }
            : cur.intel.providers,
        }
      : cur.intel,
    sound: p.sound && typeof p.sound === "object" ? { ...cur.sound, ...p.sound } : cur.sound,
    pet: p.pet && typeof p.pet === "object" ? { ...cur.pet, ...p.pet } : cur.pet,
    network: p.network && typeof p.network === "object" ? { ...cur.network, ...p.network } : cur.network,
    updates: p.updates && typeof p.updates === "object" ? { ...cur.updates, ...p.updates } : cur.updates,
  };
  const next = sanitize(merged);
  const path = settingsPath();
  atomicWriteJson(path, next);
  try {
    const st = statSync(path);
    settingsCache = { path, size: st.size, mtimeMs: st.mtimeMs, value: next };
  } catch {
    settingsCache = null;
  }
  return next;
}

export function resetSettings() {
  const next = sanitize(DEFAULTS);
  const path = settingsPath();
  atomicWriteJson(path, next);
  try {
    const st = statSync(path);
    settingsCache = { path, size: st.size, mtimeMs: st.mtimeMs, value: next };
  } catch {
    settingsCache = null;
  }
  return next;
}

export { settingsPath };
