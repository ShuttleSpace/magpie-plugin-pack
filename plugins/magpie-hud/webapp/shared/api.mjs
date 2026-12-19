// 统一 API 客户端：主面板与桌面 HUD 共享，不走任何 Wails 残留上报。

// 页面所在目录（带尾斜杠）。为什么不能直接写 location.origin + "/x"：
// magpie web 模式下页面经 /_magpie/plugin/<token>/_magpie/service/ 反代，
// 根路径 "/x" 会打到 magpie 自己的 GUI 上 404。用相对基准才能两边都通。
export function pageBase() {
  try {
    return location.pathname.replace(/[^/]*$/, "");
  } catch {
    return "/";
  }
}

// 拼出页面内的绝对 URL（保留反代前缀）。
export function pageUrl(rel) {
  return location.origin + pageBase() + String(rel).replace(/^\//, "");
}

export const API_BASE = (() => {
  try { return new URLSearchParams(location.search).get("base") || ""; } catch { return ""; }
})();

export async function getJSON(path, init) {
  const res = await fetch(API_BASE + path, { cache: "no-store", ...init });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch {
    throw new Error(`${path} 返回非 JSON (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(data?.error || `${path} → HTTP ${res.status}`);
  if (data && data.error) throw new Error(data.error);
  return data;
}

export async function postJSON(path, body = {}) {
  try {
    return await getJSON(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

export const api = {
  state: (refresh = false) => getJSON("/api/state" + (refresh ? "?refresh=1" : "")),
  quotas: (refresh = false) => getJSON("/api/quotas" + (refresh ? "?refresh=1" : "")),
  network: (probe = false, reset = false) => {
    const qs = [];
    if (probe) qs.push("probe=1");
    if (reset) qs.push("reset=1");
    return getJSON("/api/network" + (qs.length ? "?" + qs.join("&") : "")).catch(() => null);
  },
  probeNetwork: () => postJSON("/api/network/probe", {}),
  history: () => getJSON("/api/history").catch(() => null),
  quotaHistory: (hours = 168) => getJSON("/api/quota-history?hours=" + hours).catch(() => null),
  tokens: (period = "24h", scope = "all") =>
    getJSON(`/api/tokens?period=${encodeURIComponent(period)}&scope=${encodeURIComponent(scope)}`).catch(() => null),
  hudSnapshot: (() => {
    const etagByKey = new Map();
    return async (period = "24h", scope = "all", { force = false } = {}) => {
      const key = `${period}:${scope}`;
      const path = `/api/hud-snapshot?period=${encodeURIComponent(period)}&scope=${encodeURIComponent(scope)}${force ? "&force=1" : ""}`;
      const prevEtag = !force ? etagByKey.get(key) : null;
      const headers = prevEtag ? { "If-None-Match": prevEtag } : {};
      const res = await fetch(API_BASE + path, { cache: "no-store", headers });
      if (res.status === 304) return { notModified: true };
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : {}; } catch {
        throw new Error(`${path} 返回非 JSON (HTTP ${res.status})`);
      }
      if (!res.ok) throw new Error(data?.error || `${path} → HTTP ${res.status}`);
      if (data && data.error) throw new Error(data.error);
      const nextEtag = res.headers.get("etag");
      if (nextEtag) etagByKey.set(key, nextEtag);
      return data;
    };
  })(),
  subscribeEvents: (onEvent) => {
    if (typeof EventSource === "undefined") return () => {};
    let es = null;
    let closed = false;
    let reconnectTimer = null;

    const connect = () => {
      if (closed) return;
      try {
        es = new EventSource(API_BASE + "/api/events");
        const fire = (type) => (ev) => {
          let data = {};
          try { data = ev?.data ? JSON.parse(ev.data) : {}; } catch { /* ignore */ }
          onEvent?.(type, data);
        };
        es.addEventListener("hello", fire("hello"));
        es.addEventListener("settings", fire("settings"));
        es.addEventListener("settings-draft", fire("settings-draft"));
        es.addEventListener("channel", fire("channel"));
        es.addEventListener("lifecycle", fire("lifecycle"));
        es.addEventListener("todos", fire("todos"));
        es.addEventListener("notes", fire("notes"));
        es.addEventListener("collab", fire("collab"));
        es.addEventListener("snapshot", fire("snapshot"));
        // 桌面引擎下载/拉起结果：服务端在后台任务结束时广播，页面据此收尾（轮询兜底）
        es.addEventListener("desktop", fire("desktop"));
        es.onerror = () => {
          onEvent?.("disconnect", {});
          // WebView2/Chromium 在 ERR_CONNECTION_REFUSED 时常把 readyState 置为 CLOSED(2) 不再自动重连
          if (!closed && es && es.readyState === 2) {
            try { es.close(); } catch { /* ignore */ }
            es = null;
            clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(connect, 2500);
          }
        };
      } catch {
        onEvent?.("disconnect", {});
        if (!closed) {
          clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(connect, 2500);
        }
      }
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(reconnectTimer);
      try { es?.close(); } catch { /* ignore */ }
    };
  },
  agents: (refresh = false) => getJSON("/api/agents" + (refresh ? "?refresh=1" : "")).catch(() => null),
  channel: () => getJSON("/api/channel").catch(() => null),
  settings: () => getJSON("/api/settings").catch(() => null),
  saveSettings: (patch) => postJSON("/api/settings", patch),
  settingsDraft: () => getJSON("/api/settings/draft").catch(() => null),
  applySettingsDraft: () => postJSON("/api/settings/draft", { action: "apply" }),
  discardSettingsDraft: () => postJSON("/api/settings/draft", { action: "discard" }),
  display: () => getJSON("/api/display").catch(() => null),
  desktop: () => getJSON("/api/desktop").catch(() => null),
  controlDesktop: (action) => postJSON("/api/desktop", { action }),
  recommendations: () => getJSON("/api/recommendations").catch(() => null),
  session: (id, hours = 24) => getJSON(`/api/session?id=${encodeURIComponent(id)}&hours=${hours}`),
  message: (id) => getJSON(`/api/message?id=${encodeURIComponent(id)}`),
  send: (payload) => postJSON("/api/send", payload),
  prompt: (session, text) => postJSON("/api/prompt", { session, text }),
  promptStatus: (session, id) => getJSON(`/api/prompt?session=${encodeURIComponent(session)}&id=${encodeURIComponent(id)}`).catch(() => null),
  answerAsk: (id, value) => postJSON("/api/asks/answer", { id, value }),
  channelInstall: (action, target = "dsh") => postJSON("/api/channel/install", { action, target }),
  createTestAsk: (kind = "approval") => postJSON("/api/channel/test-ask", { kind }),
  launchAgent: (payload) => postJSON("/api/agent/launch", payload),
  notifyNative: (payload) => postJSON("/api/notify/test", payload),
  intel: (section = "all", refresh = false) =>
    getJSON(`/api/intel?section=${encodeURIComponent(section)}${refresh ? "&refresh=1" : ""}`).catch(() => null),
  intelStory: (id) => getJSON(`/api/intel/story?id=${encodeURIComponent(id)}`),
  lifecycle: (refresh = false) => getJSON("/api/lifecycle" + (refresh ? "?refresh=1" : "")).catch(() => null),
  applyUpdate: () => postJSON("/api/lifecycle/update", {}),
  setHostAutoUpdate: (target, mode) => postJSON("/api/lifecycle/host-autoupdate", { target, mode }),
  uninstallPlugin: (opts) => postJSON("/api/lifecycle/uninstall", opts),
  resetSettings: () => postJSON("/api/lifecycle/reset-settings", {}),
  exportSettings: () => getJSON("/api/lifecycle/export-settings"),
  importSettings: (settings) => postJSON("/api/lifecycle/import-settings", { settings }),
  todos: () => getJSON("/api/todos").catch(() => null),
  addTodo: (payload) => postJSON("/api/todos", { action: "add", ...payload }),
  toggleTodo: (id) => postJSON("/api/todos", { action: "toggle", id }),
  deleteTodo: (id) => postJSON("/api/todos", { action: "delete", id }),
  clearDoneTodos: () => postJSON("/api/todos", { action: "clear-done" }),
  notes: ({ query = "", archived = false, todoId = "" } = {}) => {
    const qs = [];
    if (query) qs.push(`q=${encodeURIComponent(query)}`);
    if (archived) qs.push("archived=1");
    if (todoId) qs.push(`todoId=${encodeURIComponent(todoId)}`);
    return getJSON("/api/notes" + (qs.length ? "?" + qs.join("&") : "")).catch(() => null);
  },
  addNote: (payload) => postJSON("/api/notes", { action: "add", ...payload }),
  updateNote: (id, patch) => postJSON("/api/notes", { action: "update", id, ...patch }),
  togglePinNote: (id) => postJSON("/api/notes", { action: "pin", id }),
  toggleArchiveNote: (id) => postJSON("/api/notes", { action: "archive", id }),
  deleteNote: (id) => postJSON("/api/notes", { action: "delete", id }),
  petChatHistory: () => getJSON("/api/pet/chat").catch(() => ({ ok: false, messages: [] })),
  petPacks: () => getJSON("/api/pet/packs").catch(() => ({ ok: false, packs: [], rejected: [] })),
  petChatSend: (text) => postJSON("/api/pet/chat", { text }),
  petChatClear: () => postJSON("/api/pet/chat", { action: "clear" }),
  petSpeak: (text, opts = {}) => postJSON("/api/pet/speak", { text, ...opts }),
  petStopSpeak: () => postJSON("/api/pet/speak", { action: "stop" }),
  voiceStatus: () => getJSON("/api/voice/status").catch(() => null),
  voiceTranscribe: (payload) => postJSON("/api/voice/transcribe", payload),
  voiceStream: (payload) => postJSON("/api/voice/stream", payload),
  voiceStop: (opts = {}) => postJSON("/api/voice/stop", opts),
  doctor: () => getJSON("/api/doctor").catch(() => null),
  heal: () => postJSON("/api/doctor/heal", {}),
  remoteHub: () => getJSON("/api/remote-hub").catch(() => ({ ok: false, running: false })),
  remoteHubPair: () => postJSON("/api/remote-hub/pair", {}),
  remoteHubRevoke: (deviceId) => postJSON("/api/remote-hub/revoke", { deviceId }),
};
