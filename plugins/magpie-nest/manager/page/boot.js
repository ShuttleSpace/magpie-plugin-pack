// Magpie page entry: the page frame has connect-src 'none', so it navigates
// itself to the plugin service. Patched Hosts provide a same-origin service
// path and Host bridge; official Magpie serves Web pages through the same
// relative service path and Desktop has no proxy, so Desktop navigates to the
// loopback service port that the plugin settings name.
const DEFAULT_PORT = 3487;
const BOOT_TIMEOUT_MS = 5000;
const MAX_PROVIDERS = 200;
const MAX_BOOT_HASH_LENGTH = 64 * 1024;

const said = document.getElementById("said");
const detail = document.getElementById("detail");
const retry = document.getElementById("retry");
const heading = document.getElementById("boot-title");

const STRINGS = Object.freeze({
  en: {
    brand: "Nest",
    connecting: "Connecting to the local Nest service…",
    retry: "Retry navigation",
    timeout: (port) => `The Nest service did not answer (port ${port}).`,
    timeoutHint: "Start Magpie with the magpie-nest plugin enabled and the manager tab switched on, then retry.",
    noService: "Nest could not find its local service.",
    noServiceHint: "Start Magpie with the magpie-nest plugin enabled and retry.",
    invalidService: "Nest received an invalid service address from Magpie.",
    invalidServiceHint: "Reload the page or update Magpie.",
    unknown: "Nest could not determine how to reach its local service.",
    unknownHint: "Reload the page or check the plugin logs.",
  },
  zh: {
    brand: "鹊巢",
    connecting: "正在连接本地鹊巢服务…",
    retry: "重试导航",
    timeout: (port) => `鹊巢服务未响应（端口 ${port}）。`,
    timeoutHint: "请启用 magpie-nest 插件并开启管理页签后启动 Magpie，然后重试。",
    noService: "鹊巢找不到本地服务。",
    noServiceHint: "请启用 magpie-nest 插件后启动 Magpie，然后重试。",
    invalidService: "鹊巢收到了来自 Magpie 的无效服务地址。",
    invalidServiceHint: "请重新加载页面或更新 Magpie。",
    unknown: "鹊巢无法确定如何连接本地服务。",
    unknownHint: "请重新加载页面或检查插件日志。",
  },
  "zh-tw": {
    brand: "鵲巢",
    connecting: "正在連線本地鵲巢服務…",
    retry: "重試導覽",
    timeout: (port) => `鵲巢服務未回應（連接埠 ${port}）。`,
    timeoutHint: "請啟用 magpie-nest 外掛並開啟管理分頁後啟動 Magpie，然後重試。",
    noService: "鵲巢找不到本地服務。",
    noServiceHint: "請啟用 magpie-nest 外掛後啟動 Magpie，然後重試。",
    invalidService: "鵲巢收到了來自 Magpie 的無效服務位址。",
    invalidServiceHint: "請重新載入頁面或更新 Magpie。",
    unknown: "鵲巢無法確定如何連線本地服務。",
    unknownHint: "請重新載入頁面或檢查外掛日誌。",
  },
  ja: {
    brand: "ネスト",
    connecting: "ローカルのネストサービスに接続しています…",
    retry: "再試行",
    timeout: (port) => `ネストサービスが応答しません（ポート ${port}）。`,
    timeoutHint: "magpie-nest プラグインと管理タブを有効にして Magpie を起動し、再試行してください。",
    noService: "ネストはローカルサービスを見つけられませんでした。",
    noServiceHint: "magpie-nest プラグインを有効にして Magpie を起動し、再試行してください。",
    invalidService: "ネストは Magpie から無効なサービスアドレスを受け取りました。",
    invalidServiceHint: "ページを再読み込みするか、Magpie を更新してください。",
    unknown: "ネストはローカルサービスへの接続方法を特定できませんでした。",
    unknownHint: "ページを再読み込みするか、プラグインのログを確認してください。",
  },
  de: {
    brand: "Nest",
    connecting: "Verbindung zum lokalen Nest-Dienst wird hergestellt…",
    retry: "Navigation erneut versuchen",
    timeout: (port) => `Der Nest-Dienst hat nicht geantwortet (Port ${port}).`,
    timeoutHint: "Starte Magpie mit aktiviertem magpie-nest-Plugin und aktiviertem Manager-Tab und versuche es erneut.",
    noService: "Nest konnte seinen lokalen Dienst nicht finden.",
    noServiceHint: "Starte Magpie mit aktiviertem magpie-nest-Plugin und versuche es erneut.",
    invalidService: "Nest hat von Magpie eine ungültige Dienstadresse erhalten.",
    invalidServiceHint: "Lade die Seite neu oder aktualisiere Magpie.",
    unknown: "Nest konnte nicht ermitteln, wie der lokale Dienst erreichbar ist.",
    unknownHint: "Lade die Seite neu oder prüfe die Plugin-Protokolle.",
  },
  ko: {
    brand: "둥지",
    connecting: "로컬 둥지 서비스에 연결하는 중…",
    retry: "다시 시도",
    timeout: (port) => `둥지 서비스가 응답하지 않습니다(포트 ${port}).`,
    timeoutHint: "magpie-nest 플러그인과 관리자 탭을 켠 상태로 Magpie를 시작한 뒤 다시 시도하세요.",
    noService: "둥지가 로컬 서비스를 찾지 못했습니다.",
    noServiceHint: "magpie-nest 플러그인을 켠 상태로 Magpie를 시작한 뒤 다시 시도하세요.",
    invalidService: "둥지가 Magpie에서 잘못된 서비스 주소를 받았습니다.",
    invalidServiceHint: "페이지를 다시 불러오거나 Magpie를 업데이트하세요.",
    unknown: "둥지가 로컬 서비스에 연결하는 방법을 확인하지 못했습니다.",
    unknownHint: "페이지를 다시 불러오거나 플러그인 로그를 확인하세요.",
  },
});

function normalizeLang(raw) {
  const value = String(raw || "").toLowerCase().replace(/_/g, "-");
  if (value === "zh-tw" || value === "zh-hk" || value.startsWith("zh-hant")) return "zh-tw";
  if (value.startsWith("zh")) return "zh";
  if (value.startsWith("ja")) return "ja";
  if (value.startsWith("de")) return "de";
  if (value.startsWith("ko")) return "ko";
  return "en";
}

let lang = normalizeLang(document.documentElement?.lang || globalThis.navigator?.language);
let failed = false;
const text = () => STRINGS[lang] ?? STRINGS.en;

function applyLocale(raw) {
  lang = normalizeLang(raw);
  const t = text();
  document.title = t.brand;
  if (heading) heading.textContent = t.brand;
  if (said && !failed) said.textContent = t.connecting;
  if (retry) retry.textContent = t.retry;
}

function encodeBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function normalizeCatalogue(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id.trim().slice(0, 120) : "";
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 160) : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: name || id });
    if (out.length >= MAX_PROVIDERS) break;
  }
  return out;
}

function buildBootHash({ theme, providers }) {
  const payload = { theme: theme === "dark" || theme === "light" ? theme : null, providers };
  const encoded = `boot=${encodeBase64Url(JSON.stringify(payload))}`;
  return encoded.length <= MAX_BOOT_HASH_LENGTH ? encoded : `boot=${encodeBase64Url(JSON.stringify({ theme: payload.theme, providers: [] }))}`;
}

function showFailure(message, hint) {
  failed = true;
  if (said) said.textContent = message;
  if (detail) detail.textContent = hint || "";
  if (retry) retry.hidden = false;
}

let timeoutId = null;
let timedOut = false;

function armTimeout(port) {
  if (timedOut) return;
  clearTimeout(timeoutId);
  timeoutId = setTimeout(() => {
    timedOut = true;
    if (!said || !document.body.contains(said)) return;
    const t = text();
    showFailure(t.timeout(port), t.timeoutHint);
  }, BOOT_TIMEOUT_MS);
}

function cancelTimeout() {
  clearTimeout(timeoutId);
  timeoutId = null;
}

async function boot() {
  applyLocale(lang);
  if (retry) retry.addEventListener("click", () => location.reload());

  armTimeout(DEFAULT_PORT);
  let port = DEFAULT_PORT;
  let theme = null;
  let service = "";
  let providers = [];

  try {
    const ready = await window.magpie?.ready;
    if (ready && typeof ready.dark === "boolean") theme = ready.dark ? "dark" : "light";
    if (ready && ready.lang) applyLocale(ready.lang);
  } catch { /* older Magpie or bridge unavailable: keep defaults */ }

  try {
    const candidate = window.magpie?.service;
    if (typeof candidate === "string" && candidate) service = candidate;
  } catch { /* no Host bridge service address */ }

  let bridgeReady = false;
  try {
    bridgeReady = typeof window.magpie?.bridge?.request === "function";
  } catch { bridgeReady = false; }

  try {
    const options = await window.magpie?.options?.get?.();
    const value = Number(options?.port);
    if (Number.isInteger(value) && value > 0 && value <= 65535) {
      port = value;
      armTimeout(port);
    }
  } catch { /* fall back to the manifest default */ }

  // Host Bridge provider catalogue (metadata only: id and display name).
  try {
    if (typeof window.magpie?.read === "function") {
      providers = normalizeCatalogue(await window.magpie.read("providers:list", {}));
    }
  } catch { providers = []; }

  const hash = buildBootHash({ theme, providers });
  let target;
  if (service) {
    try {
      const url = new URL(service, location.href);
      if (url.origin !== location.origin) throw new Error("service must be same-origin");
      if (!url.pathname.endsWith("/")) url.pathname += "/";
      url.search = "?source=magpie-page";
      url.hash = hash;
      target = url.href;
    } catch {
      cancelTimeout();
      const t = text();
      showFailure(t.invalidService, t.invalidServiceHint);
      return;
    }
  } else if (!bridgeReady) {
    // Official Magpie Desktop has no Host bridge and no service proxy: the
    // manager page is served by the plugin service itself on loopback.
    const url = new URL(`http://127.0.0.1:${port}/`);
    url.search = "?source=magpie-page";
    url.hash = hash;
    target = url.href;
  } else {
    cancelTimeout();
    const t = text();
    showFailure(t.noService, t.noServiceHint);
    return;
  }

  if (timedOut) return;
  cancelTimeout();
  if (said) said.textContent = "";
  location.replace(target);
}

boot().catch(() => {
  const t = text();
  showFailure(t.unknown, t.unknownHint);
});
