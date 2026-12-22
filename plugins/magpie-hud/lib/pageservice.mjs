// 鹊楼面板的本地服务（package.json 的 magpie.page.service）。
//
// 为什么需要它：magpie 自己服务的页面文件带 connect-src 'none'
// （internal/gui/pluginpage.go 的 pagePolicy），页面 fetch 不了任何东西；
// 唯一通路是 magpie.page.service 声明的本地服务——桌面窗口里页面直接
// 去 http://127.0.0.1:<port>/，magpie web 里经
// /_magpie/plugin/<token>/_magpie/service/ 反代（internal/gui/pageservice.go），
// 桥把该地址作为 magpie.service 交给页面（page/index.html 只是个 loader）。
//
// 数据引擎（会话扫描 / journal / 额度读取）由 index.mjs 从本插件 lib 注
// 入（engine 参数）；engine 为 null（引擎加载失败，通常是 fzstd 依赖
// 损坏）时 /api/state 与 /api/quotas 返回 requires: "engine"，面板明说
// 引擎不可用。
//
// 安全形状照 pageservice.go 的代理与 page-chat 先例：
//   - 只听 127.0.0.1；Host 必须是本机本端口（防 DNS rebinding）；
//   - Origin 只许缺失或 "null"（沙箱帧发的是 null），其余 403；
//   - 一律 Access-Control-Allow-Origin: *：沙箱帧是不透明 origin，对
//     本服务的 fetch 是跨源请求，没有 CORS 头会被浏览器拦掉；不带凭据
//     （代理也会摘掉 cookie）；
//   - HTML 带 CSP：sandbox allow-scripts，源显式命名本机本端口——
//     WebKit 对不透明 origin 的 'self' 匹配不了（#4198），web 模式下
//     代理的 serviceSelf 会在每个 'self' 后补上反代根；不写
//     frame-ancestors：桌面窗口的父帧是 wails 源，'self' 会把帧拒掉，
//     web 模式代理自己会加 frame-ancestors 'self'。
import { createServer } from "node:http";
import { burnRate } from "./usage/history.mjs";
import { annotateProviders, arbitrateQuotas } from "./usage/arbitrate.mjs";
import { recommendQuotas } from "./usage/recommendations.mjs";
import { controlDesktop, desktopStatus, ensureAndLaunchDesktop, retryDesktop } from "./desktop.mjs";
import {
  applySettingsDraft,
  diagnoseSettingsPatch,
  discardSettingsDraft,
  getSettingsDraft,
  proposeSettingsDraft,
  readSettings,
  resetSettings,
  subscribeSettingsDraft,
  writeSettings,
} from "./settings.mjs";
import { hostTheme } from "./theme.mjs";
import { readNestHealth } from "./nest-health.mjs";
import { getCachedResetRadar, getIntelSnapshot, getIntelStory } from "./intel/index.mjs";
import { activity, answerAsk, beat, channelRoot, channelStatus, createTestAsk, liveSessions, pendingAsks, promptResult, promptSession } from "./channel.mjs";
import { install as installDsh, status as dshStatus, uninstall as uninstallDsh } from "./dsh-plugin.mjs";
import { claudeHookStatus, installClaudeHooks, uninstallClaudeHooks } from "./claude-hooks.mjs";
import {
  autoConnectAll,
  channelsOverview,
  installOpenCodeObserver,
  openCodeHookStatus,
  syncInstalledHooks,
  uninstallAllHooks,
  uninstallOpenCodeObserver,
} from "./channel-auto.mjs";
import {
  applyPluginUpdate,
  checkForUpdates,
  executeUninstall,
  getLifecycleStatus,
  healSystem,
  invalidateLifecycleCache,
  planUninstall,
  readPackageMeta,
  runDoctor,
  setHostAutoUpdate,
} from "./lifecycle.mjs";
import { addTodo, clearDoneTodos, deleteTodo, listTodos, toggleTodo } from "./todos.mjs";
import { addNote, deleteNote, listNotes, toggleArchiveNote, togglePinNote, unlinkNotesByTodo, updateNote } from "./notes.mjs";
import { launchOrFocusAgent, sendNativeNotification, speakNativeText, stopNativeSpeech } from "./launcher.mjs";
import { clearPetChatHistory, getPetChatHistory, handlePetChat } from "./pet-chat.mjs";
import { listPetPacks } from "./pet-packs.mjs";
import { COLLAB_POST_PATHS, handleCollabAndRemoteRoute } from "./collab-routes.mjs";
import { resolvePluginAssetRoot } from "./asset-root.mjs";
import { voiceService } from "./voice/index.mjs";
import { getNetworkSnapshot, probeNetworkEnvironment, resetNetworkState } from "./network.mjs";
import { budgetGovernor } from "./budget-governor.mjs";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)); // lib/
const APP_ROOT = resolvePluginAssetRoot(join(HERE, ".."));
const WEBAPP = join(APP_ROOT, "webapp");
const QUOTA_CACHE_MS = 60_000;
// 会话快照的保鲜期。扫描本身已经是 stat 级（lib/sessions.mjs 有按文件
// size+mtime 的落盘缓存），所以这里可以勤刷一点，让「在跑」不滞后。
const SESSIONS_CACHE_MS = 10_000;
// 没有任何快照时，最多等扫描这么久；超时就先回空快照，别把面板/ HUD 拖死。
const STATE_WAIT_MS = 1500;

// 静态文件白名单：只认显式登记的相对路径，杜绝任何路径穿越。
// hud.* 与 hud/* 是桌面 HUD 窗口加载的紧凑视图（window.ipc → Rust 外壳）。
const FILES = {
  "app.html": "text/html; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  // 启动守卫：普通脚本（非 module），专门用来把「模块语法错误 → 整页空白」
  // 变成屏幕上可见的一句话。必须是独立文件：CSP 没有 unsafe-inline。
  "boot-guard.js": "text/javascript; charset=utf-8",
  // 开机动画控制器：最短 5 秒、可跳过、结束后切骨架屏（模块，由 app.html 直接加载）
  "boot.mjs": "text/javascript; charset=utf-8",
  "app.css": "text/css; charset=utf-8",
  "notify.mjs": "text/javascript; charset=utf-8",
  "hud.html": "text/html; charset=utf-8",
  "hud.js": "text/javascript; charset=utf-8",
  "hud.css": "text/css; charset=utf-8",
  "icon.svg": "image/svg+xml",
  "shared/tokens.css": "text/css; charset=utf-8",
  "shared/icons.mjs": "text/javascript; charset=utf-8",
  "shared/format.mjs": "text/javascript; charset=utf-8",
  "shared/api.mjs": "text/javascript; charset=utf-8",
  "shared/components.mjs": "text/javascript; charset=utf-8",
  "shared/notify.mjs": "text/javascript; charset=utf-8",
  "shared/sound.mjs": "text/javascript; charset=utf-8",
  "shared/notify-center.mjs": "text/javascript; charset=utf-8",
  "shared/receipt3d.mjs": "text/javascript; charset=utf-8",
  "shared/receipt-webgl.mjs": "text/javascript; charset=utf-8",
  "app/main.mjs": "text/javascript; charset=utf-8",
  "app/view-overview.mjs": "text/javascript; charset=utf-8",
  "app/view-sessions.mjs": "text/javascript; charset=utf-8",
  "app/view-quotas.mjs": "text/javascript; charset=utf-8",
  "app/view-usage.mjs": "text/javascript; charset=utf-8",
  "app/view-messages.mjs": "text/javascript; charset=utf-8",
  "app/view-settings.mjs": "text/javascript; charset=utf-8",
  "app/view-remote-card.mjs": "text/javascript; charset=utf-8",
  "app/collab-api.mjs": "text/javascript; charset=utf-8",
  "app/view-collab.mjs": "text/javascript; charset=utf-8",
  "app/view-intel.mjs": "text/javascript; charset=utf-8",
  "hud/hud.mjs": "text/javascript; charset=utf-8",
  "hud/adaptive.mjs": "text/javascript; charset=utf-8",
  "hud/engine-bar.mjs": "text/javascript; charset=utf-8",
  "hud/interaction.mjs": "text/javascript; charset=utf-8",
  "hud/telemetry.mjs": "text/javascript; charset=utf-8",
  "hud/mode-bar.mjs": "text/javascript; charset=utf-8",
  "hud/mode-notch.mjs": "text/javascript; charset=utf-8",
  "hud/mode-orb.mjs": "text/javascript; charset=utf-8",
  "hud/mode-dock.mjs": "text/javascript; charset=utf-8",
  "pet.html": "text/html; charset=utf-8",
  "pet.css": "text/css; charset=utf-8",
  "pet/pet.mjs": "text/javascript; charset=utf-8",
  "pet/skins.mjs": "text/javascript; charset=utf-8",
  "pet/voice.mjs": "text/javascript; charset=utf-8",
  "pet/physics.mjs": "text/javascript; charset=utf-8",
  "pet/mic-worklet.js": "text/javascript; charset=utf-8",
};

// package.json 的 magpie.page.service：默认端口 + 可搬动的 option 名。
// 端口取值照 plugin/page.go 的 portOf：整数或整数字符串，1..65535。
export function pageServicePort(options = {}) {
  let spec;
  try {
    spec = JSON.parse(readFileSync(join(APP_ROOT, "package.json"), "utf8")).magpie?.page?.service;
  } catch {
    spec = { port: 3477, option: "port" };
  }
  if (!spec || typeof spec !== "object") return 3477;
  const portOf = (v) => {
    const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
  };
  let port = portOf(spec.port);
  if (spec.option && portOf(options[spec.option]) != null) port = portOf(options[spec.option]);
  if (port && process.env.MAGPIE_HUD_PAGE_PORT === "0") port = 0; // 测试并行时拿临时端口
  return port;
}

// 造一个面板服务（测试可注入引擎、可用 0 号端口拿临时端口）。
// engine = { listSessions, journal: () => ({messages}), listQuotas } | null。
const rawBodyCache = new WeakMap();

async function readRawBody(req, limit = 64 * 1024) {
  if (rawBodyCache.has(req)) return rawBodyCache.get(req);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const tooLarge = { code: 413, error: "请求体太大（上限 64KB）。" };
      rawBodyCache.set(req, tooLarge);
      return tooLarge;
    }
    chunks.push(chunk);
  }
  const result = { buffer: Buffer.concat(chunks) };
  rawBodyCache.set(req, result);
  return result;
}

// 读 JSON 请求体：上限 64KB，形状必须是对象。失败返回 {code,error}，成功 {value}。
async function readBody(req, limit = 64 * 1024) {
  const raw = await readRawBody(req, limit);
  if (raw.error) return raw;
  let parsed;
  try {
    parsed = JSON.parse(raw.buffer.toString("utf8") || "{}");
  } catch {
    return { code: 400, error: "请求体不是合法 JSON。" };
  }
  if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) return { code: 400, error: "请求体必须是 JSON 对象。" };
  return { value: parsed };
}
export function createPageService({ port = 0, engine = null, deckBridge = null, quotaCacheMs = QUOTA_CACHE_MS } = {}) {
  let display = null; // 桥上报的显示器清单（内存）
  let quotaCache = null; // {at, value}
  let dshCache = null; // {at, value}：DSH 安装状态读两个小文件，10 秒缓存够了
  let sessionsCache = null; // {at, value}
  const origin = (p) => `http://127.0.0.1:${p} http://localhost:${p}`;
  const policy = (p) =>
    [
      "sandbox allow-scripts",
      "default-src 'none'",
      `script-src 'self' ${origin(p)}`,
      `style-src 'self' 'unsafe-inline' ${origin(p)}`,
      `connect-src 'self' ${origin(p)}`,
      `img-src 'self' data: ${origin(p)}`,
    ].join("; ");

  // 会话与额度快照一律后台刷新、请求只读快照：扫描/CLI 查询绝不能压在请求路径上
  // （症状就是这么来的：85 秒的扫描 + HUD 8 秒超时 = 屏幕上「0 个会话」）。
  let sessionsInflight = null;
  const refreshSessions = () => {
    if (!engine || typeof engine.listSessions !== "function") return Promise.resolve(null);
    if (sessionsInflight) return sessionsInflight; // single-flight：并发请求只触发一次扫描
    sessionsInflight = (async () => {
      try {
        const value = await engine.listSessions();
        sessionsCache = { at: Date.now(), value };
        return value;
      } finally {
        sessionsInflight = null;
      }
    })();
    return sessionsInflight;
  };
  // stateNow：新鲜快照直接用；有旧快照就先给旧的、后台续期；都没有才等（有上限）
  const stateNow = async () => {
    const fresh = sessionsCache && Date.now() - sessionsCache.at <= SESSIONS_CACHE_MS;
    if (fresh) return sessionsCache;
    const pending = refreshSessions().catch(() => null);
    if (sessionsCache) return sessionsCache;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), STATE_WAIT_MS));
    await Promise.race([pending, timeout]);
    return sessionsCache ?? { at: 0, value: null };
  };

  let quotasInflight = null;
  const refreshQuotas = () => {
    if (!engine) return Promise.resolve(null);
    if (quotasInflight) return quotasInflight;
    quotasInflight = (async () => {
      try {
        const own = typeof engine.listQuotas === "function"
          ? await engine.listQuotas().catch(() => ({ clients: [] }))
          : { clients: [] };
        const wide = typeof engine.providerQuotas === "function" ? engine.providerQuotas() : null;
        const at = Date.now();
        const arbitration = arbitrateQuotas({ clients: own?.clients, providers: wide?.providers, at });
        const value = {
          ...own,
          providers: annotateProviders(wide?.providers ?? [], arbitration.windows),
          providerTotals: wide?.totals ?? null,
          providerAt: wide?.at ?? null,
          limitNotices: wide?.limitNotices ?? [],
          creditsDaily: wide?.creditsDaily ?? {},
          balanceHistory: wide?.balanceHistory ?? null,
          windows: arbitration.windows,
          arbitration: { sources: arbitration.sources, conflicts: arbitration.conflicts },
        };
        quotaCache = {
          at,
          value,
          buf: Buffer.from(JSON.stringify({ at, ...value }), "utf8"),
        };
        return quotaCache.value;
      } finally {
        quotasInflight = null;
      }
    })();
    return quotasInflight;
  };
  const quotasNow = async () => {
    const fresh = quotaCache && Date.now() - quotaCache.at <= quotaCacheMs;
    if (fresh) return quotaCache;
    const pending = refreshQuotas().catch(() => null);
    if (quotaCache) return quotaCache;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 1800));
    await Promise.race([pending, timeout]);
    if (!quotaCache && typeof engine?.providerQuotas === "function") {
      // 若首次冷启动 listQuotas CLI 超时，立刻回落 Magpie 本地 quotas.json + 缓存 Extras，绝不阻塞
      const wide = engine.providerQuotas();
      const at = Date.now();
      const arbitration = arbitrateQuotas({ clients: [], providers: wide?.providers, at });
      return {
        at,
        value: {
          clients: [],
          providers: annotateProviders(wide?.providers ?? [], arbitration.windows),
          providerTotals: wide?.totals ?? null,
          providerAt: wide?.at ?? null,
          limitNotices: wide?.limitNotices ?? [],
          creditsDaily: wide?.creditsDaily ?? {},
          balanceHistory: wide?.balanceHistory ?? null,
          windows: arbitration.windows,
          arbitration: { sources: arbitration.sources, conflicts: arbitration.conflicts },
        },
      };
    }
    return quotaCache ?? { at: 0, value: { clients: [], providers: [], windows: [], limitNotices: [], creditsDaily: {} } };
  };

  // SSE 实时事件流客户端注册表（彻底消灭多窗频繁 HTTP 轮询卡顿）
  const sseClients = new Set();
  const snapshotCache = new Map();    // `${period}:${scope}` -> { at, buf, etag }
  const snapshotInflight = new Map(); // `${period}:${scope}` -> Promise<{ at, buf, etag }>（防并发击穿雪崩）
  let snapshotEpoch = 0;
  let stateRespCache = null;          // { sig, at, buf }
  const tokensRespCache = new Map();  // `${period}:${scope}` -> { ref, at, buf }
  const staticCache = new Map();      // fullPath -> { sig, buf, etag }
  let lastBeatAt = 0;
  const beatThrottled = (root) => {
    const now = Date.now();
    if (now - lastBeatAt < 3000) return;
    lastBeatAt = now;
    beat(root);
  };
  const invalidateSnapshots = () => {
    snapshotEpoch += 1;
    snapshotCache.clear();
    snapshotInflight.clear();
    stateRespCache = null;
    tokensRespCache.clear();
  };
  const readStaticCached = (fullPath) => {
    try {
      const st = statSync(fullPath);
      const sig = `${st.size}:${Math.round(st.mtimeMs)}`;
      const hit = staticCache.get(fullPath);
      if (hit && hit.sig === sig) return hit;
      const buf = readFileSync(fullPath);
      const etag = `"st-${createHash("sha1").update(buf).digest("hex").slice(0, 16)}"`;
      const entry = { sig, buf, etag };
      staticCache.set(fullPath, entry);
      return entry;
    } catch {
      return null;
    }
  };
  const broadcastEvent = (type, payload = {}) => {
    invalidateSnapshots();
    if (!sseClients.size) return;
    const msg = `event: ${type}\ndata: ${JSON.stringify({ at: Date.now(), ...payload })}\n\n`;
    for (const client of sseClients) {
      try { client.write(msg); } catch { sseClients.delete(client); }
    }
  };
  const unsubSettingsDraft = subscribeSettingsDraft((ev) => {
    broadcastEvent("settings-draft", ev);
  });
  let lastAskSig = "";
  const channelWatcher = setInterval(() => {
    if (!sseClients.size) return;
    try {
      const root = channelRoot();
      const asks = pendingAsks(root);
      const live = liveSessions(root);
      const sig = asks.map((a) => `${a.id}:${a.answered ? 1 : 0}`).join(",") + "|" + live.map((s) => s.id).join(",");
      if (sig !== lastAskSig) {
        lastAskSig = sig;
        broadcastEvent("channel", { asksCount: asks.filter((a) => !a.answered).length });
      }
    } catch { /* ignore */ }
  }, 1500);
  channelWatcher.unref?.();
  const ssePingTimer = setInterval(() => {
    if (!sseClients.size) return;
    for (const client of sseClients) {
      try { client.write(": ping\n\n"); } catch { sseClients.delete(client); }
    }
  }, 15_000);
  ssePingTimer.unref?.();

  let lifecycleInitTimer = null;
  let lifecycleLoopTimer = null;
  let warmupTimer = null;
  let lastNotifiedUpdateVer = "";
  const stopLifecycleTimers = () => {
    clearTimeout(lifecycleInitTimer);
    clearInterval(lifecycleLoopTimer);
    clearTimeout(warmupTimer);
    lifecycleInitTimer = null;
    lifecycleLoopTimer = null;
    warmupTimer = null;
  };
  const runLifecycleSweep = async () => {
    try {
      const cfg = readSettings();
      if (cfg.updates?.autoCheck === false) return;
      const upd = await checkForUpdates({ force: false, settings: cfg });
      const ignored = cfg.updates?.ignoredVersion || "";
      if (upd?.available && upd.latestVersion && upd.latestVersion !== ignored) {
        if (lastNotifiedUpdateVer !== upd.latestVersion) {
          lastNotifiedUpdateVer = upd.latestVersion;
          broadcastEvent("lifecycle", { action: "update-available", version: upd.latestVersion });
        }
        if (cfg.updates?.mode === "auto") {
          const boundPort = server.listening ? server.address().port : port;
          const status = await getLifecycleStatus({ forceCheck: false, settings: cfg });
          if (status?.install?.canAutoApply && status?.host?.cliPath) {
            const res = await applyPluginUpdate({ settings: cfg, port: boundPort });
            if (res?.upgraded) {
              broadcastEvent("lifecycle", { action: "updated", version: upd.latestVersion });
            }
          }
        }
      }
    } catch { /* never break background scheduler */ }
  };

  const server = createServer((req, res) => {
    const bound = server.listening ? server.address().port : port;
    const send = (status, type, body, extra = {}) => {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-cache",
        ...extra,
      };
      if (type) headers["Content-Type"] = type;
      res.writeHead(status, headers);
      res.end(body);
    };
    // Host 必须是本机本端口（代理会把 Host 改成服务自己的；桌面窗口里
    // 浏览器发的也是它）。别的 Host 多半是 DNS rebinding。
    const host = String(req.headers.host || "").toLowerCase();
    const mine = new Set([`127.0.0.1:${bound}`, `localhost:${bound}`, `[::1]:${bound}`]);
    if (bound !== 0 && !mine.has(host)) {
      send(403, "text/plain; charset=utf-8", "this is magpie-hud's page service: wrong host");
      return;
    }
    // Origin 只许：缺失（导航）、"null"（沙箱帧）、本机同源（HUD 的 ES module 与 fetch 会带
    // Origin: http://127.0.0.1:<port>）、或桌面桥的 wails 资源源。其余外部站点一律 403。
    const heads = req.headers.origin;
    const originValue = Array.isArray(heads) ? heads.join(",") : heads;
    const selfOrigins = new Set([
      `http://127.0.0.1:${bound}`,
      `http://localhost:${bound}`,
      `http://[::1]:${bound}`,
    ]);
    const wailsOrigin = /^https?:\/\/wails\.localhost(:\d+)?$/;
    if (
      originValue != null &&
      originValue !== "null" &&
      !selfOrigins.has(String(originValue).toLowerCase()) &&
      !wailsOrigin.test(String(originValue))
    ) {
      send(403, "text/plain; charset=utf-8", "this is magpie-hud's page service: only its page asks it");
      return;
    }
    // 预检：页面在 CSP sandbox 里是不透明 origin，POST JSON 是跨源非简单
    // 请求，浏览器先发 OPTIONS；不答它，fetch 直接 Failed to fetch。
    if (req.method === "OPTIONS") {
      send(204, null, null, {
        "Access-Control-Allow-Methods": "GET, HEAD, POST",
        "Access-Control-Allow-Headers": "content-type",
        "Access-Control-Max-Age": "86400",
      });
      return;
    }
    const postPaths = new Set([
      "/api/send",
      "/api/settings",
      "/api/settings/draft",
      "/api/display",
      "/api/asks/answer",
      "/api/prompt",
      "/api/channel/install",
      "/api/channel/test-ask",
      "/api/agent/launch",
      "/api/notify/test",
      "/api/desktop",
      "/api/todos",
      "/api/notes",
      "/api/pet/chat",
      "/api/pet/speak",
      "/api/voice/transcribe",
      "/api/voice/stream",
      "/api/voice/stop",
      "/api/doctor/heal",
      "/api/network/probe",
      "/api/lifecycle/update",
      "/api/lifecycle/host-autoupdate",
      "/api/lifecycle/uninstall",
      "/api/lifecycle/reset-settings",
      "/api/lifecycle/import-settings",
      ...COLLAB_POST_PATHS,
    ]);
    if (req.method !== "GET" && req.method !== "HEAD" && !(req.method === "POST" && postPaths.has((req.url || "").split("?")[0]))) {
      send(405, "text/plain; charset=utf-8", "method not allowed");
      return;
    }
    const path = (req.url || "/").split("?")[0];
    const query = new URL(req.url || "/", "http://x").searchParams;
    const PROXYABLE_API_PATHS = new Set([
      "/api/hud-snapshot",
      "/api/state",
      "/api/quotas",
      "/api/tokens",
      "/api/settings",
      "/api/channel",
      "/api/asks/answer",
      "/api/send",
      "/api/message",
      "/api/session",
      "/api/agents",
      "/api/quota-history",
      "/api/history",
      "/api/recommendations",
      "/api/intel",
      "/api/intel/story",
      "/api/agent/launch",
      "/api/prompt",
    ]);

    const handleLocalRoute = () => {
    if (path === "/" || path === "/app.html" || path === "/index.html") {
      const entry = readStaticCached(join(WEBAPP, "app.html"));
      if (entry && req.headers["if-none-match"] === entry.etag) {
        send(304, null, null, { ETag: entry.etag, "Cache-Control": "no-cache" });
        return;
      }
      send(200, FILES["app.html"], entry ? entry.buf : readFileSync(join(WEBAPP, "app.html")), {
        "Content-Security-Policy": policy(bound),
        "Cache-Control": "no-cache",
        ...(entry ? { ETag: entry.etag } : {}),
      });
      return;
    }
    if (FILES[path.slice(1)] && path.startsWith("/")) {
      const name = path.slice(1);
      const full = join(WEBAPP, ...name.split("/"));
      const entry = readStaticCached(full);
      if (!entry) {
        send(404, "text/plain; charset=utf-8", "not found");
        return;
      }
      if (req.headers["if-none-match"] === entry.etag) {
        send(304, null, null, { ETag: entry.etag, "Cache-Control": "no-cache" });
        return;
      }
      // ETag + no-cache：插件更新后立刻生效，未改动时 304 零字节秒回
      send(200, FILES[name], entry.buf, { "Cache-Control": "no-cache", ETag: entry.etag });
      return;
    }
    // 面板发消息：body 是 {to, text, replyTo}，human 旗标由服务端定死
    // （面板是人，不是 agent 调用方）。上限 64KB——一条消息不该更大。
    if (path === "/api/send") {
      (async () => {
        if (!engine || typeof engine.send !== "function") {
          send(200, "application/json; charset=utf-8", JSON.stringify({ requires: "engine" }));
          return;
        }
        const body = await readBody(req, 64 * 1024);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = await engine.send({
            to: typeof body.value.to === "string" ? body.value.to : "",
            text: typeof body.value.text === "string" ? body.value.text : "",
            replyTo: typeof body.value.replyTo === "string" ? body.value.replyTo : undefined,
            human: true,
          });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 消息状态与答案：面板轮询它看回复。
    if (path === "/api/message") {
      (async () => {
        if (!engine || typeof engine.getMessage !== "function") {
          send(200, "application/json; charset=utf-8", JSON.stringify({ requires: "engine" }));
          return;
        }
        try {
          const id = String(query.get("id") ?? "");
          if (!id) {
            send(400, "application/json; charset=utf-8", JSON.stringify({ error: "需要 id 参数。" }));
            return;
          }
          send(200, "application/json; charset=utf-8", JSON.stringify(engine.getMessage(id)));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 显示器清单：桌面桥探测到几块屏就 POST 上来，页面用它渲染选择器。
    // 存内存不落盘——它是运行时事实，不是用户设置。
    if (path === "/api/display") {
      if (req.method === "POST") {
        (async () => {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 16 * 1024) { send(413, "application/json; charset=utf-8", JSON.stringify({ error: "太大。" })); return; }
            chunks.push(chunk);
          }
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
            display = {
              screens: Array.isArray(body.screens) ? body.screens.slice(0, 16) : display?.screens ?? [],
              current: typeof body.current === "string" ? body.current : display?.current ?? "",
              // 页面自报的诊断，按 origin 分开记：桌面桥的 wails 页面与插件自己的
              // 页面会同时上报，互相覆盖就看不出「HUD 窗口里拖拽是否就绪」了
              pages: (() => {
                const pages = { ...(display?.pages ?? {}) };
                if (body.page && typeof body.page === "object") {
                  const key = typeof body.page.origin === "string" ? body.page.origin : "unknown";
                  pages[key] = { ...body.page, at: Date.now() };
                }
                return pages;
              })(),
              page: body.page && typeof body.page === "object" ? body.page : display?.page ?? null,
              hotkeyCapability:
                body.hotkeyCapability && typeof body.hotkeyCapability === "object"
                  ? body.hotkeyCapability
                  : display?.hotkeyCapability ?? null,
              at: Date.now(),
            };
            send(200, "application/json; charset=utf-8", JSON.stringify(display));
          } catch (error) {
            send(400, "application/json; charset=utf-8", JSON.stringify({ error: "请求体不是合法 JSON。" }));
          }
        })();
        return;
      }
      send(200, "application/json; charset=utf-8", JSON.stringify(display ?? { screens: [], current: "", at: null }));
      return;
    }
    // 桌面 HUD 的存活与启停控制：支持 { action: "start" | "stop" | "restart" | "download" }，
    // 空 body 兼容旧行为（清 .failed 标记并重启）。
    //
    // 为什么 download 不能同步等：下载要走 GitHub Releases（单文件 45 秒超时，
    // Windows 还要多下一个 WebView2Loader.dll）。这条请求会被 Magpie 的反代与浏览器
    // 自己的超时先掐断，页面上只剩一句没头没尾的 "Failed to fetch"，用户完全不知道
    // 进度。所以这里立刻返回 { accepted: true }，真正的下载在后台跑，
    // 页面改为轮询 /api/desktop 读 download.state（downloading → ready / error）。
    if (path === "/api/desktop") {
      if (req.method === "POST") {
        (async () => {
          const body = await readBody(req);
          const action = typeof body?.value?.action === "string" ? body.value.action : "restart";
          const boundPort = server.listening ? server.address().port : port;

          if (action === "download") {
            const current = desktopStatus({ probeExternal: false }).download;
            if (current?.state === "downloading") {
              const status = desktopStatus();
              send(202, "application/json; charset=utf-8", JSON.stringify({
                accepted: true,
                alreadyRunning: true,
                download: status.download,
                status,
              }));
              return;
            }
            // 后台启动，绝不 await：先把「已受理」回给页面
            const task = ensureAndLaunchDesktop({ port: boundPort, force: true })
              .then((res) => {
                if (res?.started) broadcastEvent("desktop", { action: "started", pid: res.pid });
                else broadcastEvent("desktop", { action: "failed", error: res?.error || res?.reason || null });
                return res;
              })
              .catch((error) => {
                const msg = String(error?.message ?? error);
                broadcastEvent("desktop", { action: "failed", error: msg });
                return { started: false, error: msg };
              });
            // 让 brand-new 的 downloading 状态先落到 desktopStatus() 里再回复
            await new Promise((r) => setTimeout(r, 30));
            const status = desktopStatus();
            send(202, "application/json; charset=utf-8", JSON.stringify({
              accepted: true,
              download: status.download,
              status,
            }));
            void task; // 后台任务不阻塞响应
            return;
          }

          send(200, "application/json; charset=utf-8", JSON.stringify(
            action === "start" || action === "stop"
              ? controlDesktop({ port: boundPort, action })
              : retryDesktop({ port: boundPort }),
          ));
        })();
        return;
      }
      send(200, "application/json; charset=utf-8", JSON.stringify(desktopStatus()));
      return;
    }
    // HUD 设置草案预览：GET 读取当前内存草案，POST 支持 propose / apply / discard
    if (path === "/api/settings/draft") {
      if (req.method === "POST") {
        (async () => {
          const body = await readBody(req, 16 * 1024);
          if (body.error) {
            send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
            return;
          }
          try {
            const payload = body.value && typeof body.value === "object" ? body.value : {};
            const action = String(payload.action || "").trim().toLowerCase();
            if (action === "apply") {
              const out = applySettingsDraft();
              if (out.applied) {
                if (out.settings?.pet?.voiceMode === "off") {
                  void voiceService.stopAll({ killDaemon: true });
                  stopNativeSpeech();
                }
                broadcastEvent("settings", {
                  hudMode: out.settings.hudMode,
                  hudShowOnlyActive: out.settings.hudShowOnlyActive,
                  settings: out.settings,
                });
              }
              send(200, "application/json; charset=utf-8", JSON.stringify(out));
              return;
            }
            if (action === "discard") {
              const out = discardSettingsDraft(payload.reason || "user-discarded");
              send(200, "application/json; charset=utf-8", JSON.stringify(out));
              return;
            }
            if (action === "propose" || payload.patch) {
              const rawPatch = payload.patch && typeof payload.patch === "object" ? payload.patch : {};
              const diag = diagnoseSettingsPatch(rawPatch);
              if (diag.changedKeys.length === 0) {
                send(200, "application/json; charset=utf-8", JSON.stringify({
                  ok: false,
                  draft: null,
                  misreadings: diag.misreadings,
                  settings: readSettings(),
                }));
                return;
              }
              const staged = proposeSettingsDraft(diag.validPatch, {
                ttlMs: payload.ttlMs,
                source: payload.source || "api",
                misreadings: diag.misreadings,
              });
              send(200, "application/json; charset=utf-8", JSON.stringify({
                ok: true,
                draft: staged,
                misreadings: diag.misreadings,
                settings: readSettings(),
              }));
              return;
            }
            send(400, "application/json; charset=utf-8", JSON.stringify({ error: "action 仅支持 propose / apply / discard。" }));
          } catch (error) {
            send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
          }
        })();
        return;
      }
      send(200, "application/json; charset=utf-8", JSON.stringify({
        draft: getSettingsDraft(),
        settings: { ...readSettings(), hostTheme: hostTheme() },
      }));
      return;
    }
    // HUD 设置：GET 读，POST 合并写。桌面桥与页面共用这一份。
    if (path === "/api/settings") {
      if (req.method === "POST") {
        (async () => {
          const body = await readBody(req, 16 * 1024);
          if (body.error) {
            send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
            return;
          }
          try {
            const saved = writeSettings(body.value);
            discardSettingsDraft("overwritten");
            if (saved?.pet?.voiceMode === "off") {
              void voiceService.stopAll({ killDaemon: true });
              stopNativeSpeech();
            }
            broadcastEvent("settings", { hudMode: saved.hudMode, hudShowOnlyActive: saved.hudShowOnlyActive, settings: saved });
            send(200, "application/json; charset=utf-8", JSON.stringify(saved));
          } catch (error) {
            send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
          }
        })();
        return;
      }
      // 一并给出宿主主题：页面据此在 theme=auto 时跟随 magpie
      send(200, "application/json; charset=utf-8", JSON.stringify({ ...readSettings(), hostTheme: hostTheme() }));
      return;
    }
    // 一个会话的详情：元信息 + 消息线程 + 它的 token 时序。
    if (path === "/api/session") {
      (async () => {
        if (!engine || typeof engine.sessionDetail !== "function") {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          const id = String(query.get("id") ?? "");
          if (!id) { send(400, "application/json; charset=utf-8", JSON.stringify({ error: "需要 id 参数。" })); return; }
          // 用 /api/state 那份快照里的会话，别在这里等一次扫描
          let hint = null;
          try { hint = ((await stateNow()).value?.sessions ?? []).find((s) => s.id === id) ?? null; } catch { /* 快照不可用就退回扫描 */ }
          const out = await engine.sessionDetail(id, Number(query.get("hours")) || 24, hint);
          if (!out) { send(404, "application/json; charset=utf-8", JSON.stringify({ error: "没有这个会话。" })); return; }
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 本机各 agent 的安装/活跃/运行中进程情况（支持 ?refresh=1 强制同步）
    if (path === "/api/agents") {
      (async () => {
        try {
          const force = query.get("refresh") === "1";
          if (force && typeof engine?.refreshAgents === "function") {
            // 后台异步触发刷新，避免慢 CLI 阻塞 UI；最多等 1.2s 取最新快照
            await Promise.race([
              engine.refreshAgents(true).catch(() => null),
              new Promise((r) => setTimeout(r, 1200)),
            ]);
          }
          const list = typeof engine?.agents === "function" ? engine.agents({ force }) : [];
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), agents: list }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 各账号各窗口的额度剩余走势（掉得多快 = 烧得多快）。
    if (path === "/api/quota-history") {
      (async () => {
        if (!engine || typeof engine.providerQuotaHistory !== "function") {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          const hours = Number(query.get("hours")) || 168;
          const out = engine.providerQuotaHistory(Date.now() - hours * 3_600_000);
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), hours, ...out }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 额度时序：面板画 24h 走势与烧录率。since 可带（毫秒），缺省 24h。
    if (path === "/api/history") {
      (async () => {
        if (!engine || typeof engine.quotaHistory !== "function") {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          const since = Number(query.get("since")) || Date.now() - 24 * 3_600_000;
          const series = engine.quotaHistory().window(since);
          send(200, "application/json; charset=utf-8", JSON.stringify({
            at: Date.now(),
            since,
            series: series.map((row) => ({ ...row, burn: burnRate(row) })),
          }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // SSE 实时推送：settings / channel 变更立即广播，杜绝多窗轮询拥堵
    if (path === "/api/events") {
      if (deckBridge?.openEventStream) {
        (async () => {
          try {
            const upstreamSse = await deckBridge.openEventStream();
            if (upstreamSse?.ok) {
              if (req.destroyed || res.writableEnded) {
                upstreamSse.abort();
                return;
              }
              res.writeHead(200, {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "Access-Control-Allow-Origin": "*",
                "X-Magpie-Deck-Bridge": "connected",
              });
              res.write(`event: hello\ndata: ${JSON.stringify({ ok: true, at: Date.now(), bridge: "magpie-deckd" })}\n\n`);
              const closeUpstream = () => {
                upstreamSse.abort();
                if (!res.writableEnded) {
                  try { res.end(); } catch { /* ignore */ }
                }
              };
              req.on("close", closeUpstream);
              req.on("error", closeUpstream);
              upstreamSse.start({
                onChunk: (chunk) => {
                  if (!res.writableEnded) {
                    try { res.write(chunk); } catch { closeUpstream(); }
                  }
                },
                onEnd: closeUpstream,
              });
              return;
            }
          } catch { /* fall back to local SSE */ }
          if (req.destroyed || res.writableEnded) return;
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "Access-Control-Allow-Origin": "*",
          });
          res.write(`event: hello\ndata: ${JSON.stringify({ ok: true, at: Date.now() })}\n\n`);
          sseClients.add(res);
          req.on("close", () => sseClients.delete(res));
          req.on("error", () => sseClients.delete(res));
        })();
        return;
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      res.write(`event: hello\ndata: ${JSON.stringify({ ok: true, at: Date.now() })}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      req.on("error", () => sseClients.delete(res));
      return;
    }
    // HUD / 桌宠单请求合并内存快照（<15ms 零阻塞 + Single-Flight 防击穿 + ETag/304 零拷贝复用）
    if (path === "/api/hud-snapshot") {
      (async () => {
        try {
          const period = String(query.get("period") || "24h");
          const rawScope = String(query.get("scope") || "all");
          const scope = rawScope === "gateway" || rawScope === "local" ? rawScope : "all";
          const forceSnap = query.get("force") === "1";
          const root = channelRoot();
          beatThrottled(root);

          const snapKey = `${period}:${scope}`;
          const replySnap = (entry) => {
            if (req.headers["if-none-match"] === entry.etag) {
              send(304, null, null, { ETag: entry.etag, "Cache-Control": "no-cache" });
              return;
            }
            send(200, "application/json; charset=utf-8", entry.buf, { ETag: entry.etag, "Cache-Control": "no-cache" });
          };

          const cachedSnap = !forceSnap ? snapshotCache.get(snapKey) : null;
          if (cachedSnap && Date.now() - cachedSnap.at < 2000) {
            replySnap(cachedSnap);
            return;
          }

          if (!forceSnap && snapshotInflight.has(snapKey)) {
            const shared = await snapshotInflight.get(snapKey);
            replySnap(shared);
            return;
          }

          const buildEpoch = snapshotEpoch;
          const buildPromise = (async () => {
            if (!dshCache || Date.now() - dshCache.at > 10_000) dshCache = { at: Date.now(), value: dshStatus(process.env, root) };

            const [snap, qSnap] = await Promise.all([
              engine ? stateNow() : Promise.resolve({ at: 0, value: null }),
              engine ? quotasNow() : Promise.resolve({ at: 0, value: null }),
            ]);
            const now = Date.now();
            const found = snap?.value ?? {};
            const log = engine && typeof engine.journal === "function" ? engine.journal() : { messages: [] };
            const sessions = found.sessions ?? [];
            const statePayload = engine
              ? {
                  at: now,
                  total: found.total ?? sessions.length,
                  running: found.running ?? sessions.filter((s) => s.state === "running").length,
                  byClient: found.byClient ?? {},
                  ageMs: snap?.at ? now - snap.at : null,
                  refreshing: !!sessionsInflight,
                  sessions,
                  messages: [...log.messages].reverse(),
                }
              : { at: now, requires: "engine" };
            const qVal = qSnap?.value ?? {};
            const quotasPayload = engine
              ? { at: qSnap?.at || now, ...qVal }
              : { at: now, requires: "engine" };
            const tokensPayload = engine && typeof engine.tokenUsage === "function"
              ? { at: now, ...engine.tokenUsage(period, { scope }) }
              : { at: now, requires: "engine" };
            const recommendationsPayload = engine
              ? { at: now, ...recommendQuotas(qVal) }
              : { at: now, requires: "engine" };
            const agentsList = engine && typeof engine.agents === "function" ? engine.agents({ force: false }) : [];
            const channelPayload = {
              at: now,
              channel: channelStatus(root),
              asks: pendingAsks(root),
              sessions: liveSessions(root),
              activity: activity(root, 30),
              dsh: dshCache.value,
              claudeHooks: claudeHookStatus(process.env, root),
              openCodeHooks: openCodeHookStatus(process.env, root),
              channels: channelsOverview(process.env, root),
            };
            const settingsPayload = { ...readSettings(), hostTheme: hostTheme() };
            const settingsDraft = getSettingsDraft();
            const intelResets = getCachedResetRadar(settingsPayload);
            const todosPayload = listTodos();
            const networkPayload = getNetworkSnapshot({ settings: settingsPayload });

            const payloadObj = {
              at: now,
              state: statePayload,
              quotas: quotasPayload,
              tokens: tokensPayload,
              channel: channelPayload,
              settings: settingsPayload,
              settingsDraft,
              recommendations: recommendationsPayload,
              agents: { at: now, agents: agentsList },
              intelResets,
              todos: todosPayload,
              network: networkPayload,
            };
            const buf = Buffer.from(JSON.stringify(payloadObj), "utf8");
            // ETag 忽略易变时间戳字段，仅对真实业务状态做指纹
            const etagSig = createHash("sha1")
              .update(JSON.stringify({
                s: [statePayload.total, statePayload.running, sessions.slice(0, 12).map((x) => [x.id, x.state, x.pending, x.title])],
                q: [qSnap?.at, qVal?.windows?.length, recommendationsPayload?.rateLimited?.length, recommendationsPayload?.atRisk?.length],
                t: [tokensPayload?.totals?.total, tokensPayload?.totals?.in, tokensPayload?.totals?.out, tokensPayload?.cost?.usd],
                c: [channelPayload.asks.length, channelPayload.sessions.length, channelPayload.channel?.online],
                cfg: settingsPayload,
                dr: settingsDraft?.id ?? null,
                td: [todosPayload.openCount, todosPayload.total, todosPayload.items[0]?.id, todosPayload.items[0]?.done],
                ir: intelResets?.pendingCount ?? 0,
              }))
              .digest("hex")
              .slice(0, 16);
            const etag = `"snap-${etagSig}"`;
            const entry = { at: now, buf, etag };
            if (buildEpoch === snapshotEpoch) {
              snapshotCache.set(snapKey, entry);
            }
            return entry;
          })();

          if (!forceSnap) {
            snapshotInflight.set(snapKey, buildPromise);
          }
          let entry;
          try {
            entry = await buildPromise;
          } finally {
            if (!forceSnap && snapshotInflight.get(snapKey) === buildPromise) {
              snapshotInflight.delete(snapKey);
            }
          }
          replySnap(entry);
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 令牌用量：24h / 7d / 30d，支持 scope=all|gateway|local 双口径切换
    if (path === "/api/tokens") {
      (async () => {
        if (!engine || typeof engine.tokenUsage !== "function") {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          const period = String(query.get("period") || "24h");
          const rawScope = String(query.get("scope") || "all");
          const scope = rawScope === "gateway" || rawScope === "local" ? rawScope : "all";
          const out = engine.tokenUsage(period, { scope });
          const tKey = `${period}:${scope}`;
          const now = Date.now();
          const hit = tokensRespCache.get(tKey);
          if (hit && hit.ref === out && now - hit.at < 1000) {
            send(200, "application/json; charset=utf-8", hit.buf);
            return;
          }
          const buf = Buffer.from(JSON.stringify({ at: now, ...out }), "utf8");
          tokensRespCache.set(tKey, { ref: out, at: now, buf });
          send(200, "application/json; charset=utf-8", buf);
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 浏览器自动要的图标：给 204，别在控制台留 404 噪音
    if (path === "/favicon.ico") {
      send(204, null, null);
      return;
    }
    if (path === "/api/nest-health") {
      send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), ...readNestHealth() }));
      return;
    }
    if (path === "/api/state") {
      (async () => {
        if (!engine) {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          if (query.get("refresh") === "1") {
            sessionsCache = null;
            stateRespCache = null;
            await refreshSessions().catch(() => null);
          }
          const snap = await stateNow();
          const found = snap.value ?? {};
          const log = engine.journal();
          const sessions = found.sessions ?? [];
          const nestHealth = readNestHealth();
          const lastMsg = log.messages.length ? log.messages[log.messages.length - 1] : null;
          const now = Date.now();
          const stateSig = `${snap.at}|${sessionsInflight ? 1 : 0}|${log.messages.length}|${lastMsg?.id ?? ""}|${lastMsg?.state ?? ""}|${nestHealth.updatedAt ?? ""}|${nestHealth.cooldowns.length}`;
          if (stateRespCache && stateRespCache.sig === stateSig && now - stateRespCache.at < 1000) {
            send(200, "application/json; charset=utf-8", stateRespCache.buf);
            return;
          }
          const buf = Buffer.from(JSON.stringify({
            at: now,
            // total/running 是按全部会话算的（列表封顶 50 是为了工具输出），
            // 桌面 HUD 用它们显示，才不会把 174 个会话说成 50 个。
            total: found.total ?? sessions.length,
            running: found.running ?? sessions.filter((s) => s.state === "running").length,
            byClient: found.byClient ?? {},
            ageMs: snap.at ? now - snap.at : null,
            refreshing: !!sessionsInflight,
            sessions,
            messages: [...log.messages].reverse(),
            nestHealth,
          }), "utf8");
          stateRespCache = { sig: stateSig, at: now, buf };
          send(200, "application/json; charset=utf-8", buf);
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/quotas") {
      (async () => {
        if (!engine) {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          if (query.get("refresh") === "1") {
            quotaCache = null;
            engine.resetProviderQuotaCache?.();
            await Promise.race([
              refreshQuotas().catch(() => null),
              new Promise((r) => setTimeout(r, 2500)),
            ]);
          }
          const snap = await quotasNow();
          if (snap?.buf) {
            send(200, "application/json; charset=utf-8", snap.buf);
            return;
          }
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: snap.at || Date.now(), ...(snap.value ?? {}) }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 智能额度防爆与备用渠道建议
    if (path === "/api/recommendations") {
      (async () => {
        if (!engine) {
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), requires: "engine" }));
          return;
        }
        try {
          const snap = await quotasNow();
          send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), ...recommendQuotas(snap.value ?? {}) }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 全局滑动窗口预算桶状态查询（intel-refresh / pet-proactive / pet-llm-chat）
    if (path === "/api/budget") {
      send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, ...budgetGovernor.snapshot() }));
      return;
    }
    // 多源情报雷达：官网重置公告交叉对比 / AI 热点与日报 / 免费 Token 羊毛 / 源健康度
    if (path === "/api/intel") {
      (async () => {
        try {
          const rawSection = String(query.get("section") || "all");
          const section = ["all", "resets", "briefing", "deals"].includes(rawSection) ? rawSection : "all";
          const force = query.get("refresh") === "1";
          const settingsPayload = readSettings();
          const out = await getIntelSnapshot({ settings: settingsPayload, section, force });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/intel/story") {
      (async () => {
        try {
          const id = String(query.get("id") || "");
          if (!id) {
            send(400, "application/json; charset=utf-8", JSON.stringify({ error: "需要 story id 参数。" }));
            return;
          }
          const out = await getIntelStory(id, { settings: readSettings() });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // ---- 通道：DSH 侧插件那一叠文件（见 lib/channel.mjs）----
    // 每次读都签一次到：插件据此判断「面板有人在看，值得等」。
    if (path === "/api/channel") {
      (async () => {
        try {
          const root = channelRoot();
          beat(root);
          if (!dshCache || Date.now() - dshCache.at > 10_000) dshCache = { at: Date.now(), value: dshStatus(process.env, root) };
          send(200, "application/json; charset=utf-8", JSON.stringify({
            at: Date.now(),
            channel: channelStatus(root),
            asks: pendingAsks(root),
            sessions: liveSessions(root),
            activity: activity(root, 30),
            dsh: dshCache.value,
            claudeHooks: claudeHookStatus(process.env, root),
            openCodeHooks: openCodeHookStatus(process.env, root),
            channels: channelsOverview(process.env, root),
          }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/asks/answer") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const opts = {
            by: typeof body.value?.by === "string" ? body.value.by : "panel",
            feedback: typeof body.value?.feedback === "string" ? body.value.feedback : "",
          };
          const out = answerAsk(String(body.value?.id ?? ""), body.value?.value, channelRoot(), opts);
          if (out.ok) broadcastEvent("channel", { action: "answered" });
          const status = out.ok ? 200 : out.code === "ALREADY_ANSWERED" ? 409 : 400;
          send(status, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/prompt") {
      if (req.method === "GET" || req.method === "HEAD") {
        send(200, "application/json; charset=utf-8", JSON.stringify(promptResult(String(query.get("session") ?? ""), String(query.get("id") ?? ""), channelRoot())));
        return;
      }
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = promptSession(String(body.value?.session ?? ""), body.value?.text, {}, channelRoot());
          if (out.ok) broadcastEvent("channel", { action: "prompt" });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 装/卸/更新 DSH、Claude Code 或 OpenCode 通道钩子
    if (path === "/api/channel/install") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const root = channelRoot();
          const action = String(body.value?.action ?? "");
          const target = String(body.value?.target ?? "dsh");
          let out;
          if (target === "all") {
            if (action === "sync" || action === "update") out = syncInstalledHooks(root, process.env);
            else if (action === "uninstall") out = uninstallAllHooks(root, process.env);
            else out = autoConnectAll(root, process.env);
            dshCache = null;
          } else if (target === "claude") {
            out =
              action === "install" || action === "update"
                ? installClaudeHooks(root, process.env)
                : action === "uninstall"
                  ? uninstallClaudeHooks(process.env, root)
                  : { ok: false, error: "只支持 install / update / uninstall。" };
          } else if (target === "opencode") {
            out =
              action === "install" || action === "update"
                ? installOpenCodeObserver(root, process.env)
                : action === "uninstall"
                  ? uninstallOpenCodeObserver(process.env, root)
                  : { ok: false, error: "只支持 install / update / uninstall。" };
          } else {
            out =
              action === "install" || action === "update"
                ? installDsh(root, process.env)
                : action === "uninstall"
                  ? uninstallDsh(process.env)
                  : { ok: false, error: "只支持 install / update / uninstall。" };
            dshCache = null;
          }
          if (out.ok) broadcastEvent("channel", { action: action || "install", target });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // ---- 标准生命周期：版本检查、安全更新、宿主自动更新策略、配置备份与安全卸载 ----
    if (path === "/api/lifecycle") {
      const deckBridgeInfo = deckBridge
        ? {
            connected: true,
            environmentId: deckBridge.environmentId ?? null,
            hostName: deckBridge.hostName ?? null,
            httpPort: deckBridge.httpPort ?? null,
          }
        : { connected: false };
      if (query.get("probe") === "1") {
        send(200, "application/json; charset=utf-8", JSON.stringify({
          ok: true,
          probe: true,
          install: { probe: true },
          desktop: { probe: true },
          deckBridge: deckBridgeInfo,
        }));
        return;
      }
      (async () => {
        try {
          const forceCheck = query.get("refresh") === "1";
          const out = await getLifecycleStatus({ forceCheck, settings: readSettings() });
          out.deckBridge = deckBridgeInfo;
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/lifecycle/update") {
      (async () => {
        try {
          const boundPort = server.listening ? server.address().port : port;
          const out = await applyPluginUpdate({ settings: readSettings(), port: boundPort });
          if (out.ok) broadcastEvent("lifecycle", { action: "updated" });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/lifecycle/host-autoupdate") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = setHostAutoUpdate({
            target: String(body.value?.target || "magpie-hud"),
            mode: String(body.value?.mode || "default"),
          });
          if (out.ok) broadcastEvent("lifecycle", { action: "host-autoupdate", mode: out.mode });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/lifecycle/uninstall") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const v = body.value ?? {};
          if (v.dryRun) {
            const plan = planUninstall();
            send(200, "application/json; charset=utf-8", JSON.stringify(plan));
            return;
          }
          const out = await executeUninstall({
            stopDesktop: v.stopDesktop !== false,
            removeHooks: v.removeHooks !== false,
            removeData: Boolean(v.removeData),
            unregisterPlugin: v.unregisterPlugin !== false,
          });
          dshCache = null;
          broadcastEvent("channel", { action: "uninstall", target: "all" });
          broadcastEvent("lifecycle", { action: "uninstalled" });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (path === "/api/lifecycle/reset-settings") {
      try {
        const saved = resetSettings();
        broadcastEvent("settings", { hudMode: saved.hudMode, hudShowOnlyActive: saved.hudShowOnlyActive, settings: saved });
        send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, settings: saved }));
      } catch (error) {
        send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
      }
      return;
    }
    if (path === "/api/lifecycle/export-settings") {
      try {
        const meta = readPackageMeta();
        send(200, "application/json; charset=utf-8", JSON.stringify({
          schema: "magpie-hud-settings/v1",
          exportedAt: new Date().toISOString(),
          version: meta.version,
          settings: readSettings(),
        }, null, 2));
      } catch (error) {
        send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
      }
      return;
    }
    if (path === "/api/lifecycle/import-settings") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const candidate = body.value?.settings && typeof body.value.settings === "object"
            ? body.value.settings
            : body.value;
          if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
            send(400, "application/json; charset=utf-8", JSON.stringify({ error: "导入配置格式不正确，需包含 settings 对象。" }));
            return;
          }
          const saved = writeSettings(candidate);
          broadcastEvent("settings", { hudMode: saved.hudMode, hudShowOnlyActive: saved.hudShowOnlyActive, settings: saved });
          send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, settings: saved }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 互动桌宠文字聊天、指令执行与历史记忆
    if (path === "/api/pet/chat") {
      if (req.method === "GET" || req.method === "HEAD") {
        send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, at: Date.now(), messages: getPetChatHistory() }));
        return;
      }
      (async () => {
        const body = await readBody(req, 32 * 1024);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          if (body.value?.action === "clear") {
            const cleared = clearPetChatHistory();
            send(200, "application/json; charset=utf-8", JSON.stringify(cleared));
            return;
          }
          const out = await handlePetChat({
            text: body.value?.text,
            engine,
            settings: readSettings(),
          });
          if (Array.isArray(out.mutated)) {
            if (out.mutated.includes("todos")) broadcastEvent("todos", { action: "chat-add" });
            if (out.mutated.includes("notes")) broadcastEvent("notes", { action: "chat-add" });
            if (out.mutated.includes("channel")) broadcastEvent("channel", { action: "chat-answer" });
          }
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 声明式安全宠物皮肤包列表（白名单 SVG 净化，零脚本执行）
    if (path === "/api/pet/packs") {
      try {
        const res = listPetPacks();
        send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, at: Date.now(), ...res }));
      } catch (error) {
        send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
      }
      return;
    }
    // 互动桌宠原生本机语音朗读兜底（Windows SAPI / macOS say）
    if (path === "/api/pet/speak") {
      (async () => {
        const body = await readBody(req, 16 * 1024);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          if (body.value?.action === "stop") {
            send(200, "application/json; charset=utf-8", JSON.stringify(stopNativeSpeech()));
            return;
          }
          const out = speakNativeText({
            text: body.value?.text,
            rate: body.value?.rate,
            volume: body.value?.volume,
          });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 语音引擎状态查询（Windows 流式 SAPI + OpenAI 兼容转写 API + 关闭状态）
    if (path === "/api/voice/status") {
      try {
        send(200, "application/json; charset=utf-8", JSON.stringify(voiceService.status()));
      } catch (error) {
        send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
      }
      return;
    }
    // 一次性音声转写（PTT 按住说话 / 整段 WAV/PCM16，最大 8MB）
    if (path === "/api/voice/transcribe") {
      (async () => {
        const body = await readBody(req, 8 * 1024 * 1024);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = await voiceService.handleTranscribe(body.value ?? {});
          send(out.reason === "voice-disabled" ? 409 : 200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 流式双门限 VAD 长语音（begin / chunk / flush / stop）
    if (path === "/api/voice/stream") {
      (async () => {
        const body = await readBody(req, 1024 * 1024);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = await voiceService.handleStream(body.value ?? {});
          send(out.reason === "voice-disabled" ? 409 : 200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 一键停止全部语音流、终止 SAPI 守护进程与原生朗读
    if (path === "/api/voice/stop") {
      (async () => {
        const body = await readBody(req, 8 * 1024);
        const killDaemon = body.value?.hard !== false;
        try {
          stopNativeSpeech();
          const out = await voiceService.stopAll({ killDaemon });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false, error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 桌面桌宠与指挥台共享待办清单
    if (path === "/api/todos") {
      if (req.method === "GET" || req.method === "HEAD") {
        send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, at: Date.now(), ...listTodos() }));
        return;
      }
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const v = body.value ?? {};
          const action = String(v.action || "add");
          let out;
          if (action === "toggle") out = toggleTodo(v.id);
          else if (action === "delete") {
            out = deleteTodo(v.id);
            if (out.ok) {
              const ul = unlinkNotesByTodo(v.id);
              if (ul.unlinked > 0) broadcastEvent("notes", { action: "unlink-todo", todoId: v.id });
            }
          }
          else if (action === "clear-done") out = clearDoneTodos();
          else out = addTodo({ text: v.text, priority: v.priority, dueAt: v.dueAt });
          if (out.ok) broadcastEvent("todos", { action, openCount: out.openCount, total: out.total });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 互动桌宠随手 Markdown 便签（支持查询/新增/自动保存更新/置顶/归档/删除）
    if (path === "/api/notes") {
      if (req.method === "GET" || req.method === "HEAD") {
        const archived = query.get("archived") === "1";
        const q = query.get("q") || "";
        const category = query.get("category") || "";
        const todoId = query.get("todoId") || "";
        send(200, "application/json; charset=utf-8", JSON.stringify({
          ok: true,
          at: Date.now(),
          ...listNotes({ query: q, category, archived, todoId }),
        }));
        return;
      }
      (async () => {
        const body = await readBody(req, 64 * 1024);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const v = body.value ?? {};
          const action = String(v.action || "add");
          let out;
          if (action === "update") {
            out = updateNote(v.id, {
              title: v.title,
              body: v.body,
              category: v.category,
              todoId: v.todoId,
              pinned: v.pinned,
              archived: v.archived,
            });
          } else if (action === "pin") {
            out = togglePinNote(v.id);
          } else if (action === "archive") {
            out = toggleArchiveNote(v.id);
          } else if (action === "delete") {
            out = deleteNote(v.id);
          } else {
            out = addNote({
              title: v.title,
              body: v.body,
              category: v.category,
              todoId: v.todoId ?? null,
              pinned: Boolean(v.pinned),
            });
          }
          if (out.ok) broadcastEvent("notes", { action, activeCount: out.activeCount, total: out.total });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 网络环境自感知与连通矩阵（支持 ?probe=1 实时重测、?reset=1 重置熔断）
    if (path === "/api/network" || path === "/api/network/probe") {
      (async () => {
        try {
          const settingsPayload = readSettings();
          if (query.get("reset") === "1") resetNetworkState();
          const shouldProbe = path === "/api/network/probe" || query.get("probe") === "1";
          const out = shouldProbe
            ? await probeNetworkEnvironment({ force: true, settings: settingsPayload })
            : getNetworkSnapshot({ settings: settingsPayload });
          send(200, "application/json; charset=utf-8", JSON.stringify({ ok: true, at: Date.now(), ...out }));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 9 维深度自检与一键自愈中心
    if (path === "/api/doctor") {
      try {
        const doc = runDoctor();
        const { _internal: _drop, ...clean } = doc;
        send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), ...clean }));
      } catch (error) {
        send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
      }
      return;
    }
    if (path === "/api/doctor/heal") {
      try {
        const boundPort = server.listening ? server.address().port : port;
        const out = healSystem({ port: boundPort });
        dshCache = null;
        invalidateLifecycleCache();
        broadcastEvent("lifecycle", { action: "healed", healedCount: out.healedCount });
        send(200, "application/json; charset=utf-8", JSON.stringify({ at: Date.now(), ...out }));
      } catch (error) {
        send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
      }
      return;
    }
    // 模拟审批/提问演练卡（验证 HUD / 桌宠 / 通知 / 音效端到端闭环）
    if (path === "/api/channel/test-ask") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const kind = body.value?.kind === "question" ? "question" : "approval";
          const out = createTestAsk(kind, channelRoot());
          if (out.ok) broadcastEvent("channel", { action: "test-ask", kind });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 前置/启动目标 Agent 应用、恢复 CLI 会话或打开项目目录
    if (path === "/api/agent/launch") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = await launchOrFocusAgent({
            client: String(body.value?.client ?? ""),
            sessionId: String(body.value?.sessionId ?? ""),
            project: String(body.value?.project ?? ""),
            mode: String(body.value?.mode ?? "focus"),
          });
          send(out.ok ? 200 : 400, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    // 发送原生系统通知（Windows Toast / macOS Notification）
    if (path === "/api/notify/test") {
      (async () => {
        const body = await readBody(req);
        if (body.error) {
          send(body.code, "application/json; charset=utf-8", JSON.stringify({ error: body.error }));
          return;
        }
        try {
          const out = await sendNativeNotification({
            title: String(body.value?.title ?? "鹊楼 Magpie HUD"),
            body: String(body.value?.body ?? "这是一条来自鹊楼的桌面系统通知测试。"),
          });
          send(200, "application/json; charset=utf-8", JSON.stringify(out));
        } catch (error) {
          send(500, "application/json; charset=utf-8", JSON.stringify({ error: String(error?.message ?? error) }));
        }
      })();
      return;
    }
    if (handleCollabAndRemoteRoute({ req, path, query, send, readBody, broadcastEvent })) {
      return;
    }
    send(404, "text/plain; charset=utf-8", "not found");
    };

    if (deckBridge?.forwardApiRequest && PROXYABLE_API_PATHS.has(path)) {
      (async () => {
        try {
          let rawBody = null;
          if (req.method === "POST") {
            rawBody = await readRawBody(req, 64 * 1024);
            if (rawBody.error) {
              send(rawBody.code, "application/json; charset=utf-8", JSON.stringify({ error: rawBody.error }));
              return;
            }
          }
          const upstream = await deckBridge.forwardApiRequest({
            method: req.method,
            pathWithQuery: req.url || path,
            contentType: req.headers["content-type"] || (req.method === "POST" ? "application/json" : null),
            bodyBuffer: rawBody?.buffer ?? null,
          });
          if (upstream && upstream.status >= 200 && upstream.status < 500 && upstream.status !== 404) {
            send(
              upstream.status,
              upstream.contentType || "application/json; charset=utf-8",
              upstream.bodyBuffer,
              { "X-Magpie-Deck-Bridge": "connected" },
            );
            return;
          }
        } catch {
          // 传输异常或上游不可用：无缝回落本地 engine
        }
        handleLocalRoute();
      })();
      return;
    }

    handleLocalRoute();
  });

  server.on("close", () => {
    clearInterval(channelWatcher);
    clearInterval(ssePingTimer);
    stopLifecycleTimers();
    for (const c of sseClients) {
      try { c.end(); } catch { /* ignore */ }
    }
    sseClients.clear();
  });

  return {
    server,
    start: () => new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      server.once("error", onError);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", onError);
        resolve(server.address().port);
        if (engine && !process.env.MAGPIE_AGENTS_HOME) {
          warmupTimer = setTimeout(() => {
            warmupTimer = null;
            if (!server.listening) return;
            if (!sessionsCache) refreshSessions().catch(() => {});
            if (!quotaCache) refreshQuotas().catch(() => {});
            engine.refreshAgents?.(false)?.catch?.(() => {});
            try { engine.tokenUsage?.("24h", { scope: "all" }); } catch { /* ignore */ }
            probeNetworkEnvironment({ force: false, settings: readSettings() }).catch(() => {});
            // 启动时若开启 autoConnectChannels（默认开启）且非隔离测试环境，自动静默接入本机已装可挂钩 Agent
            try {
              if (!process.env.MAGPIE_AGENTS_HOME && !process.env.MAGPIE_HUD_CHANNEL && readSettings().autoConnectChannels !== false) {
                autoConnectAll(channelRoot(), process.env);
              }
            } catch { /* never block service */ }
          }, 0);
          warmupTimer.unref?.(); // 预热：延后到事件循环下一拍，绝不阻塞插件装载
        }
        if (!process.env.MAGPIE_AGENTS_HOME && process.env.MAGPIE_HUD_OFFLINE !== "1" && process.env.MAGPIE_HUD_INTEL_OFFLINE !== "1") {
          lifecycleInitTimer = setTimeout(() => { runLifecycleSweep(); }, 15_000);
          lifecycleInitTimer.unref?.();
          lifecycleLoopTimer = setInterval(() => { runLifecycleSweep(); }, 30 * 60_000);
          lifecycleLoopTimer.unref?.();
        }
      });
    }),
    stop: () => new Promise((resolve) => {
      clearInterval(channelWatcher);
      clearInterval(ssePingTimer);
      unsubSettingsDraft();
      stopLifecycleTimers();
      void voiceService.stopAll({ killDaemon: true });
      for (const c of sseClients) {
        try { c.end(); } catch { /* ignore */ }
      }
      sseClients.clear();
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
      // 立即关闭空闲/挂起 Keep-Alive 连接（防止 Node/undici 复用池拖住 server.close 导致停服卡顿）
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
    }),
    get port() {
      return server.listening ? server.address().port : port;
    },
  };
}

// 插件 host 部分用的启动器：读 package.json 的 service 规格 + 用户 option。
//
// 这里有两件必须做对的事（2026-12-05 现场事故教训）：
//   1) 宿主重启后旧 host 进程常 lingering 占着 3477。旧实现会硬等 12 次退避
//      （≈8.6 秒），叠在 bridgeEngine 之上就把「插件装载 20 秒超时」顶爆，
//      于是 Magpie 判定插件加载失败、页面空白。现在退避预算压到 ≤1 秒。
//   2) 端口被占时先确认那是不是「我们自己的服务」。是的话直接复用（adopt），
//      页面与 HUD 立刻可用，不必等旧进程退出，也不产生第二个服务实例。
const ADOPT_TIMEOUT_MS = 700;

/** 探测 127.0.0.1:port 上是不是鹊楼自己的页面服务（/api/lifecycle 的形状是独有的）。 */
export async function probeHudService(port, { timeoutMs = ADOPT_TIMEOUT_MS, fetchFn = fetch } = {}) {
  if (!Number.isInteger(port) || port <= 0) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchFn(`http://127.0.0.1:${port}/api/lifecycle?probe=1`, {
      signal: ac.signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = await res.json();
    // 只认鹊楼服务的独有形状：既有 install 又有 desktop，且带 version
    if (body && typeof body === "object" && body.install && typeof body.install === "object" && body.desktop) {
      return { port, body };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const started = [];
export async function startPageService(options, engine, retryOpts = {}) {
  const port = pageServicePort(options);
  if (port == null) return null;
  const maxAttempts = port === 0 ? 1 : Math.max(1, Number(retryOpts.maxAttempts ?? 4));
  const baseDelay = Math.max(20, Number(retryOpts.retryDelayMs ?? 250));

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const service = createPageService({ port, engine, deckBridge: retryOpts.deckBridge ?? null });
    try {
      await service.start();
      started.push(service);
      return service;
    } catch (error) {
      const msg = String(error?.message ?? error);
      const isAddrInUse = error?.code === "EADDRINUSE" || /EADDRINUSE/i.test(msg);
      if (!isAddrInUse) {
        return { port, error: msg };
      }
      // 端口被占：先看是不是旧 host 的鹊楼服务，是就直接复用，绝不干等
      const adopt = await probeHudService(port, { timeoutMs: retryOpts.adoptTimeoutMs ?? ADOPT_TIMEOUT_MS });
      if (adopt) {
        console.error(`magpie-hud page service: 复用已在 ${port} 上运行的鹊楼服务（旧宿主未退出），不再重复监听`);
        return { port, adopted: true, stop: async () => {} };
      }
      if (attempt >= maxAttempts) {
        return { port, error: `${msg}（${port} 被其他程序占用，请在设置里换端口或结束该进程）` };
      }
      const waitMs = Math.min(400, baseDelay + (attempt - 1) * 80);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  return { port, error: `EADDRINUSE: port ${port} busy` };
}
export async function stopPageServices() {
  await Promise.all(started.splice(0).map((s) => s.stop()));
}
