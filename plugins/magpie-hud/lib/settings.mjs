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
import { randomUUID } from "node:crypto";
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
export const HUD_MODES = ["bar", "notch"];
export const THEMES = ["auto", "dark", "light"];
export const SETTINGS_DRAFT_TTL_MS = 60_000;
export const HUD_TELEMETRY_STYLES = ["minimal", "compact"];
export const POLARITIES = ["remaining", "used"];
export const CURRENCIES = ["USD", "CNY"];
export const SOUND_PRESETS = ["magpie", "chime", "wood", "cyber", "mute"];
export const PET_SKINS = ["real", "cyber", "ink", "pixel", "spirit", "mecha"];
export const PET_SIZES = ["sm", "md", "lg"];
export const PET_FLIGHT_MODES = ["off", "calm", "lively"];
export const PET_VOICE_MODES = ["off", "ptt", "continuous", "hybrid"];
export const PET_STT_ENGINES = ["auto", "sapi", "api"];
export const PET_STT_LANGUAGES = ["zh", "en", "auto", "ja", "ko"];
export const PET_DBLCLICK_ACTIONS = ["pet", "chat", "continuous"];
export const PET_MENU_ITEM_IDS = [
  "chat",
  "todos",
  "notes",
  "focus",
  "feed",
  "fly",
  "summon",
  "voice",
  "skin",
  "sleep",
  "clickThrough",
];
export const USAGE_SCOPES = ["all", "gateway"];
export const RECEIPT_THEMES = ["thermal", "cyber"];
export const INTEL_PROVIDER_IDS = ["aihot", "si-reset", "vendor-status", "openrouter", "hn", "hf"];
export const UPDATE_MODES = ["notify", "auto"];
export const UPDATE_MIRRORS = ["auto", "cn", "official"];
export const UPDATE_INTERVALS = [0, 6, 12, 24];
export const NETWORK_PROFILE_MODES = ["auto", "cn-direct", "global-direct", "proxy", "offline"];
export const COMMAND_RISK_GUARD_MODES = ["enforce", "warn", "off"];

export const DEFAULTS = {
  enabled: true,          // 是否拉起桌面桥
  hudMode: "bar",         // bar（常规屏悬浮药丸） | notch（刘海屏双翼融合）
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
  notch: false,           // 刘海屏：顶部灵动岛 / 物理刘海双翼，全屏支持自由移动
  notchWidth: 0,          // 刘海避让安全区宽度（0 = 自适应紧凑灵动岛无空旷留白；>0 = 物理刘海避让宽度 px）
  edgeAutoHide: false,    // 标准屏吸边半隐藏（鼠标移入自动滑出）
  edgeSnap: true,         // 拖拽靠近四边中心(~5px)自动居中归位，常规屏触碰左右边框自动变竖状屏
  edgeSnapThreshold: 28,  // 左右边框触碰变竖屏的触发距离阈值（逻辑 px，8..96）
  edgeAutoOrient: true,   // 常规屏触碰左/右边框自动变为竖状屏，拖离后自动恢复超薄横屏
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
  hudTelemetryStyle: "compact", // minimal（极简微环）| compact（紧凑微环单胶囊，推荐）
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
    byAgent: {},          // 按 Agent 粒度三档静默：{ [agentId]: { needsPermission?, taskComplete?, couldNotFinish? } }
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
    scale: 94,            // 64..140px 无级滚轮/滑块缩放（默认 94）
    x: -1,                // -1 = 自动右下角
    y: -1,
    autoBubble: true,     // 审批/提问/完成时自动在桌宠头顶弹气泡
    bubbleWaitVoice: true, // 气泡等待 TTS 播报完毕后再淡出（借鉴 dsh-pet）
    showRing: true,       // 点击/悬停可展开圆形 Engine 快捷环
    interactive: true,    // 允许摸头互动、投喂与自由拖拽
    physicsThrow: true,   // 启用跟手弹簧、甩抛重力、多边/HUD 反弹与速度挤压（借鉴 dsh-pet）
    dblClickAction: "pet", // pet（摸头互动）| chat（打开对话）| continuous（开/关长语音）
    focusMinutes: 25,     // 番茄专注默认时长（5..90 分钟）
    dreamChatter: true,   // 睡觉勿扰时偶尔轻声冒一句梦话（仅气泡不发声）
    sleep: false,         // 睡觉勿扰模式（点击或按 S 唤醒）
    workChatter: true,    // 跟随工作状态播报动态台词
    menuItems: [...PET_MENU_ITEM_IDS], // 可定制右键菜单项列表
    freeFlight: true,     // 允许小鹊在桌面上展翅自由飞行、蹦跳散步与停栖
    flightMode: "calm",   // off（静止）| calm（舒缓巡游）| lively（活泼高频）
    perchOnHud: true,     // 允许飞到顶部/底部 HUD 边缘停栖互动
    clickThrough: false,  // 鼠标穿透（需要操作底层窗口时开启）
    affinity: 0,          // 亲密度经验值（摸头 / 投喂 / 协作累积）
    voiceEnabled: true,   // 允许小鹊开口说话（浏览器/WebView2 + Windows 原生语音双引擎）
    voiceMode: "ptt",     // off（彻底关闭）| ptt（按住说话）| continuous（长语音免提）| hybrid（短按切长语音/长按说话）
    voiceAutoSpeak: false, // 收到审批/任务完成/对话回复时自动朗读
    voiceRate: 1.08,      // 语速（0.6 – 1.8）
    voiceVolume: 0.9,     // 语音音量（0 – 1）
    voiceBargeIn: true,   // 长语音开口说话时自动打断小鹊当前播报
    sttEngine: "auto",    // auto（优先转写 API，未配时默认 Windows 离线 SAPI）| sapi | api
    sttLanguage: "zh",    // zh | en | auto | ja | ko
    sttApiBaseUrl: "",    // 可选：OpenAI 兼容语音转写接口（支持本地 Whisper / Groq / OpenAI / 硅基流动）
    sttApiKey: "",        // 可选：语音转写接口 Bearer Key
    sttApiModel: "whisper-1", // 语音转写模型名
    vadThresholdDb: -40,  // 双门限 VAD 开口能量门限（dBFS，-60..-15）
    vadSilenceMs: 1400,   // 长语音收尾静音门限（ms，600..4000）
    micDeviceId: "",      // 指定麦克风设备 ID（空 = 系统默认）
    chatEndpoint: "",     // 可选：本地 LLM 聊天接口（OpenAI 兼容或 Ollama，留空自动探测本机）
    chatModel: "",        // 可选：指定小鹊聊天模型名
  },
  hotkeys: {
    enabled: true,        // 全局系统快捷键总开关（任意应用前台均可触发）
    voice: "RightAlt",    // 语音快捷键（支持 RightAlt / LeftAlt*2 / Ctrl+Shift+Space / F8 / Mouse4）
    toggleHud: "Alt+Space", // 显隐 / 展开顶部 HUD
    summonPet: "Alt+Shift+P", // 召唤小鹊飞到光标旁
  },
  network: {
    profile: "auto",      // auto | cn-direct | global-direct | proxy | offline
    offlineMode: false,   // 强制纯本地离线模式（零外网请求）
  },
  safety: {
    commandRiskGuard: "enforce", // enforce（高危标红+禁始终允许+二次确认） | warn（仅标红警示） | off（关闭）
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

function cleanNotificationsByAgent(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 64) break;
    if (typeof k !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/i.test(k)) continue;
    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
    const entry = {};
    if (typeof v.needsPermission === "boolean") entry.needsPermission = v.needsPermission;
    if (typeof v.taskComplete === "boolean") entry.taskComplete = v.taskComplete;
    if (typeof v.couldNotFinish === "boolean") entry.couldNotFinish = v.couldNotFinish;
    if (Object.keys(entry).length > 0) {
      out[k.toLowerCase()] = entry;
      count++;
    }
  }
  return out;
}

function cleanVersionTag(v) {
  if (typeof v !== "string") return "";
  const trimmed = v.trim().slice(0, 32);
  return /^v?\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.]+)?$/.test(trimmed) ? trimmed.replace(/^v/, "") : "";
}

function cleanHotkey(v, fallback) {
  if (typeof v !== "string") return fallback;
  const trimmed = v.trim().slice(0, 48);
  if (!trimmed) return "";
  return /^[A-Za-z0-9+*\s_-]+$/.test(trimmed) ? trimmed : fallback;
}

function normalizeHudMode(raw) {
  if (raw === "notch") return "notch";
  if (raw === "bar" || raw === "standard" || raw === "orb" || raw === "dock") return "bar";
  return DEFAULTS.hudMode;
}

function normalizeTelemetryStyle(raw) {
  if (raw === "minimal") return "minimal";
  if (raw === "compact" || raw === "full") return "compact";
  return DEFAULTS.hudTelemetryStyle;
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
    hudMode: normalizeHudMode(r.hudMode),
    position: POSITIONS.includes(r.position) ? r.position : DEFAULTS.position,
    screen: typeof r.screen === "string" ? r.screen.slice(0, 128) : DEFAULTS.screen,
    x: int(r.x, DEFAULTS.x, -10000, 10000),
    y: int(r.y, DEFAULTS.y, -10000, 10000),
    width: int(r.width, DEFAULTS.width, 240, 900),
    height: int(r.height, DEFAULTS.height, 120, 900),
    opacity: typeof r.opacity === "number" && Number.isFinite(r.opacity) ? clamp(r.opacity, 0.25, 1) : DEFAULTS.opacity,
    notch: typeof r.notch === "boolean" ? r.notch : DEFAULTS.notch,
    notchWidth: int(r.notchWidth, DEFAULTS.notchWidth, 0, 360),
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
    hudTelemetryStyle: normalizeTelemetryStyle(r.hudTelemetryStyle),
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
      byAgent: cleanNotificationsByAgent(notif.byAgent),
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
      skin: PET_SKINS.includes(pet.skin)
        ? pet.skin
        : (typeof pet.skin === "string" && /^pack:[a-z0-9][a-z0-9_-]{0,31}$/i.test(pet.skin.trim())
            ? pet.skin.trim().toLowerCase()
            : DEFAULTS.pet.skin),
      size: PET_SIZES.includes(pet.size) ? pet.size : DEFAULTS.pet.size,
      scale: int(Number(pet.scale), DEFAULTS.pet.scale, 64, 140),
      x: int(pet.x, DEFAULTS.pet.x, -10000, 10000),
      y: int(pet.y, DEFAULTS.pet.y, -10000, 10000),
      autoBubble: typeof pet.autoBubble === "boolean" ? pet.autoBubble : DEFAULTS.pet.autoBubble,
      bubbleWaitVoice: typeof pet.bubbleWaitVoice === "boolean" ? pet.bubbleWaitVoice : DEFAULTS.pet.bubbleWaitVoice,
      showRing: typeof pet.showRing === "boolean" ? pet.showRing : DEFAULTS.pet.showRing,
      interactive: typeof pet.interactive === "boolean" ? pet.interactive : DEFAULTS.pet.interactive,
      physicsThrow: typeof pet.physicsThrow === "boolean" ? pet.physicsThrow : DEFAULTS.pet.physicsThrow,
      dblClickAction: PET_DBLCLICK_ACTIONS.includes(pet.dblClickAction) ? pet.dblClickAction : DEFAULTS.pet.dblClickAction,
      focusMinutes: int(Number(pet.focusMinutes), DEFAULTS.pet.focusMinutes, 5, 90),
      dreamChatter: typeof pet.dreamChatter === "boolean" ? pet.dreamChatter : DEFAULTS.pet.dreamChatter,
      sleep: typeof pet.sleep === "boolean" ? pet.sleep : DEFAULTS.pet.sleep,
      workChatter: typeof pet.workChatter === "boolean" ? pet.workChatter : DEFAULTS.pet.workChatter,
      menuItems: Array.isArray(pet.menuItems)
        ? [...new Set(pet.menuItems.filter((id) => PET_MENU_ITEM_IDS.includes(id)))]
        : [...PET_MENU_ITEM_IDS],
      freeFlight: typeof pet.freeFlight === "boolean" ? pet.freeFlight : DEFAULTS.pet.freeFlight,
      flightMode: PET_FLIGHT_MODES.includes(pet.flightMode) ? pet.flightMode : DEFAULTS.pet.flightMode,
      perchOnHud: typeof pet.perchOnHud === "boolean" ? pet.perchOnHud : DEFAULTS.pet.perchOnHud,
      clickThrough: typeof pet.clickThrough === "boolean" ? pet.clickThrough : DEFAULTS.pet.clickThrough,
      affinity: int(pet.affinity, DEFAULTS.pet.affinity, 0, 100000),
      voiceEnabled: typeof pet.voiceEnabled === "boolean" ? pet.voiceEnabled : DEFAULTS.pet.voiceEnabled,
      voiceMode: PET_VOICE_MODES.includes(pet.voiceMode) ? pet.voiceMode : DEFAULTS.pet.voiceMode,
      voiceAutoSpeak: typeof pet.voiceAutoSpeak === "boolean" ? pet.voiceAutoSpeak : DEFAULTS.pet.voiceAutoSpeak,
      voiceRate: Number.isFinite(Number(pet.voiceRate)) ? clamp(Number(pet.voiceRate), 0.6, 1.8) : DEFAULTS.pet.voiceRate,
      voiceVolume: Number.isFinite(Number(pet.voiceVolume)) ? clamp(Number(pet.voiceVolume), 0, 1) : DEFAULTS.pet.voiceVolume,
      voiceBargeIn: typeof pet.voiceBargeIn === "boolean" ? pet.voiceBargeIn : DEFAULTS.pet.voiceBargeIn,
      sttEngine: PET_STT_ENGINES.includes(pet.sttEngine) ? pet.sttEngine : DEFAULTS.pet.sttEngine,
      sttLanguage: PET_STT_LANGUAGES.includes(pet.sttLanguage) ? pet.sttLanguage : DEFAULTS.pet.sttLanguage,
      sttApiBaseUrl: typeof pet.sttApiBaseUrl === "string" ? pet.sttApiBaseUrl.trim().slice(0, 240) : DEFAULTS.pet.sttApiBaseUrl,
      sttApiKey: typeof pet.sttApiKey === "string" ? pet.sttApiKey.trim().slice(0, 240) : DEFAULTS.pet.sttApiKey,
      sttApiModel: typeof pet.sttApiModel === "string" && pet.sttApiModel.trim() ? pet.sttApiModel.trim().slice(0, 120) : DEFAULTS.pet.sttApiModel,
      vadThresholdDb: int(Number(pet.vadThresholdDb), DEFAULTS.pet.vadThresholdDb, -60, -15),
      vadSilenceMs: int(Number(pet.vadSilenceMs), DEFAULTS.pet.vadSilenceMs, 600, 4000),
      micDeviceId: typeof pet.micDeviceId === "string" ? pet.micDeviceId.trim().slice(0, 160) : DEFAULTS.pet.micDeviceId,
      chatEndpoint: typeof pet.chatEndpoint === "string" ? pet.chatEndpoint.trim().slice(0, 240) : DEFAULTS.pet.chatEndpoint,
      chatModel: typeof pet.chatModel === "string" ? pet.chatModel.trim().slice(0, 120) : DEFAULTS.pet.chatModel,
    },
    hotkeys: (() => {
      const hk = r.hotkeys && typeof r.hotkeys === "object" ? r.hotkeys : {};
      return {
        enabled: typeof hk.enabled === "boolean" ? hk.enabled : DEFAULTS.hotkeys.enabled,
        voice: cleanHotkey(hk.voice, DEFAULTS.hotkeys.voice),
        toggleHud: cleanHotkey(hk.toggleHud, DEFAULTS.hotkeys.toggleHud),
        summonPet: cleanHotkey(hk.summonPet, DEFAULTS.hotkeys.summonPet),
      };
    })(),
    network: (() => {
      const net = r.network && typeof r.network === "object" ? r.network : {};
      return {
        profile: NETWORK_PROFILE_MODES.includes(net.profile) ? net.profile : DEFAULTS.network.profile,
        offlineMode: typeof net.offlineMode === "boolean" ? net.offlineMode : DEFAULTS.network.offlineMode,
      };
    })(),
    safety: (() => {
      const sf = r.safety && typeof r.safety === "object" ? r.safety : {};
      return {
        commandRiskGuard: COMMAND_RISK_GUARD_MODES.includes(sf.commandRiskGuard)
          ? sf.commandRiskGuard
          : DEFAULTS.safety.commandRiskGuard,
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

// 合并式补丁构造（供 writeSettings 落盘与 proposeSettingsDraft 内存预览共用，保证同构）。
export function mergeSettingsPatch(cur, patch) {
  const p = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const merged = {
    ...cur,
    ...p,
    sections: p.sections && typeof p.sections === "object" ? { ...cur.sections, ...p.sections } : cur.sections,
    edgeSnapEdges: p.edgeSnapEdges && typeof p.edgeSnapEdges === "object" ? { ...cur.edgeSnapEdges, ...p.edgeSnapEdges } : cur.edgeSnapEdges,
    notifications: p.notifications && typeof p.notifications === "object"
      ? {
          ...cur.notifications,
          ...p.notifications,
          byAgent: p.notifications.byAgent && typeof p.notifications.byAgent === "object"
            ? (() => {
                const nextBy = { ...(cur.notifications?.byAgent ?? {}) };
                for (const [aid, rule] of Object.entries(p.notifications.byAgent)) {
                  if (rule === null) {
                    delete nextBy[aid.toLowerCase()];
                  } else if (rule && typeof rule === "object" && !Array.isArray(rule)) {
                    const key = aid.toLowerCase();
                    nextBy[key] = { ...(nextBy[key] ?? {}), ...rule };
                  }
                }
                return nextBy;
              })()
            : cur.notifications?.byAgent,
        }
      : cur.notifications,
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
    hotkeys: p.hotkeys && typeof p.hotkeys === "object" ? { ...cur.hotkeys, ...p.hotkeys } : cur.hotkeys,
    network: p.network && typeof p.network === "object" ? { ...cur.network, ...p.network } : cur.network,
    safety: p.safety && typeof p.safety === "object" ? { ...cur.safety, ...p.safety } : cur.safety,
    updates: p.updates && typeof p.updates === "object" ? { ...cur.updates, ...p.updates } : cur.updates,
  };
  return sanitize(merged);
}

const LEGACY_BAR_MODES = new Set(["standard", "orb", "dock"]);

/**
 * 诊断外部（尤其是 MCP Agent）提交的设置补丁，返回合法可应用字段与人类可读的字段误读说明
 * （借鉴 agent-hud-open Presentation/app_rules.rs 的 misreadings 原则）。
 */
export function diagnoseSettingsPatch(raw, { allowedKeys = null } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      validPatch: {},
      misreadings: ["settings patch must be a plain object."],
      changedKeys: [],
    };
  }
  const allowSet = Array.isArray(allowedKeys) ? new Set(allowedKeys) : null;
  const validPatch = {};
  const misreadings = [];

  const quotedList = (list) => list.map((x) => `"${x}"`).join(", ");

  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (allowSet && !allowSet.has(key)) {
      misreadings.push(`Unknown or unsupported setting field "${key}".`);
      continue;
    }
    switch (key) {
      case "enabled":
      case "notch":
      case "alwaysOnTop":
      case "privacyMode":
      case "onlyActive":
      case "showAllProviders":
      case "edgeAutoHide":
      case "edgeSnap":
      case "edgeAutoOrient":
      case "autoShape":
      case "hudShowOnlyActive":
      case "hudShowBackgroundProcs":
      case "autoConnectChannels":
        if (typeof value === "boolean") {
          validPatch[key] = value;
        } else {
          misreadings.push(`${key} must be true or false (received ${typeof value}).`);
        }
        break;
      case "hudMode":
        if (typeof value === "string" && HUD_MODES.includes(value)) {
          validPatch.hudMode = value;
        } else if (typeof value === "string" && LEGACY_BAR_MODES.has(value)) {
          validPatch.hudMode = "bar";
          misreadings.push(`hudMode "${value}" is deprecated and was mapped to "bar" (valid values: ${quotedList(HUD_MODES)}).`);
        } else {
          misreadings.push(`hudMode must be one of ${quotedList(HUD_MODES)}.`);
        }
        break;
      case "position":
        if (typeof value === "string" && POSITIONS.includes(value)) {
          validPatch.position = value;
        } else {
          misreadings.push(`position must be one of ${quotedList(POSITIONS)}.`);
        }
        break;
      case "theme":
        if (typeof value === "string" && THEMES.includes(value)) {
          validPatch.theme = value;
        } else {
          misreadings.push(`theme must be one of ${quotedList(THEMES)}.`);
        }
        break;
      case "opacity":
        if (typeof value === "number" && Number.isFinite(value)) {
          if (value < 0.25 || value > 1) {
            const clamped = clamp(value, 0.25, 1);
            validPatch.opacity = clamped;
            misreadings.push(`opacity must be between 0.25 and 1 (clamped ${value} to ${clamped}).`);
          } else {
            validPatch.opacity = value;
          }
        } else {
          misreadings.push("opacity must be a finite number between 0.25 and 1.");
        }
        break;
      case "quotaPolarity":
        if (typeof value === "string" && POLARITIES.includes(value)) {
          validPatch.quotaPolarity = value;
        } else {
          misreadings.push(`quotaPolarity must be one of ${quotedList(POLARITIES)}.`);
        }
        break;
      case "currency":
        if (typeof value === "string" && CURRENCIES.includes(value)) {
          validPatch.currency = value;
        } else {
          misreadings.push(`currency must be one of ${quotedList(CURRENCIES)}.`);
        }
        break;
      case "usageScope":
        if (typeof value === "string" && USAGE_SCOPES.includes(value)) {
          validPatch.usageScope = value;
        } else {
          misreadings.push(`usageScope must be one of ${quotedList(USAGE_SCOPES)}.`);
        }
        break;
      case "hudTelemetryStyle":
        if (typeof value === "string" && HUD_TELEMETRY_STYLES.includes(value)) {
          validPatch.hudTelemetryStyle = value;
        } else {
          misreadings.push(`hudTelemetryStyle must be one of ${quotedList(HUD_TELEMETRY_STYLES)}.`);
        }
        break;
      case "notchWidth":
        if (typeof value === "number" && Number.isFinite(value)) {
          const clamped = int(value, DEFAULTS.notchWidth, 120, 360);
          validPatch.notchWidth = clamped;
          if (clamped !== Math.round(value)) {
            misreadings.push(`notchWidth must be between 120 and 360 (clamped ${value} to ${clamped}).`);
          }
        } else {
          misreadings.push("notchWidth must be a finite number between 120 and 360.");
        }
        break;
      default:
        validPatch[key] = value;
        break;
    }
  }

  return {
    validPatch,
    misreadings,
    changedKeys: Object.keys(validPatch),
  };
}

// 进程内唯一设置草案存储（内存态，绝不污染磁盘 hud-settings.json）
const DRAFT_STORE_KEY = Symbol.for("magpie-hud.settings-draft-store");
const draftStore = globalThis[DRAFT_STORE_KEY] ??= {
  draft: null,
  listeners: new Set(),
};

function emitDraftEvent(event) {
  for (const fn of draftStore.listeners) {
    try { fn(event); } catch { /* ignore listener errors */ }
  }
}

export function subscribeSettingsDraft(listener) {
  if (typeof listener !== "function") return () => {};
  draftStore.listeners.add(listener);
  return () => {
    draftStore.listeners.delete(listener);
  };
}

export function getSettingsDraft(now = Date.now()) {
  const cur = draftStore.draft;
  if (!cur) return null;
  if (now >= cur.expiresAt) {
    draftStore.draft = null;
    emitDraftEvent({ action: "expired", draftId: cur.id, draft: null });
    return null;
  }
  return {
    ...cur,
    remainingMs: Math.max(0, cur.expiresAt - now),
  };
}

export function proposeSettingsDraft(patch, { ttlMs = SETTINGS_DRAFT_TTL_MS, source = "mcp", misreadings = [], now = Date.now() } = {}) {
  const p = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const keys = Object.keys(p);
  if (keys.length === 0) {
    return null;
  }
  const safeTtl = clamp(Number.isFinite(Number(ttlMs)) ? Math.round(Number(ttlMs)) : SETTINGS_DRAFT_TTL_MS, 5_000, 300_000);
  const base = readSettings();
  const preview = mergeSettingsPatch(base, p);
  const draft = {
    id: `draft_${randomUUID().slice(0, 8)}`,
    source: String(source || "mcp"),
    patch: { ...p },
    changedKeys: keys,
    preview,
    misreadings: Array.isArray(misreadings) ? [...misreadings] : [],
    createdAt: now,
    expiresAt: now + safeTtl,
    ttlMs: safeTtl,
  };
  draftStore.draft = draft;
  emitDraftEvent({ action: "proposed", draftId: draft.id, draft: { ...draft, remainingMs: safeTtl } });
  return { ...draft, remainingMs: safeTtl };
}

export function applySettingsDraft({ now = Date.now() } = {}) {
  const active = getSettingsDraft(now);
  if (!active) {
    return { ok: false, applied: false, reason: "no-active-draft", settings: readSettings() };
  }
  const saved = writeSettings(active.patch);
  draftStore.draft = null;
  emitDraftEvent({ action: "applied", draftId: active.id, draft: null, settings: saved });
  return { ok: true, applied: true, draftId: active.id, settings: saved };
}

export function discardSettingsDraft(reason = "discarded") {
  const prev = draftStore.draft;
  draftStore.draft = null;
  if (prev) {
    emitDraftEvent({ action: "discarded", reason, draftId: prev.id, draft: null });
  }
  return { ok: true, discarded: Boolean(prev), draftId: prev?.id ?? null, settings: readSettings() };
}

// 合并式写入：只覆盖传进来的字段，嵌套对象（sections / notifications / sound / pet）做浅合并。
export function writeSettings(patch) {
  const cur = readSettings();
  const next = mergeSettingsPatch(cur, patch);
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
