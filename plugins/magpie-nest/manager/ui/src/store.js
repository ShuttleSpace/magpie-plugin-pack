import { createNestBridge } from "./lib/ui/nest-bridge.js";
import { createPageTransport } from "./lib/ui/transport-adapter.js";
import { applyChatStreamEvent, createChatStreamState } from "./lib/magpie/chat-contract.js";
import { buildHistoryMessages } from "./lib/ui/chat-view-model.js";
import { canSendMessage, sendBlockedReason, draftKeyFor } from "./lib/ui/chat-composer-state.js";
import {
  loadPreferences,
  parseBootContext,
  savePreferences,
} from "./lib/ui/view-model.js";

const PUBLIC_CHAT_ERROR_CODES = new Set([
  "INVALID_REQUEST", "AUTHORIZATION_FAILED", "ACCOUNT_UNAVAILABLE", "MODEL_UNAVAILABLE",
  "PROVIDER_ERROR", "CHAT_STREAM_INTERRUPTED", "CHAT_PROVIDER_SWITCH", "REQUEST_CANCELLED",
  "STREAM_BACKPRESSURE", "INTERNAL_ERROR", "SSE_PROTOCOL_ERROR",
]);

function publicChatErrorCode(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  return PUBLIC_CHAT_ERROR_CODES.has(code) ? code : "CHAT_STREAM_INTERRUPTED";
}

function getStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function toSessionSummary(session) {
  return {
    conversationId: session.conversationId,
    title: session.title ?? null,
    mode: session.mode ?? "auto",
    accountRef: session.accountRef ?? null,
    messageCount: Array.isArray(session.messages) ? session.messages.length : session.messageCount ?? 0,
    createdAt: session.createdAt ?? null,
    updatedAt: session.updatedAt ?? null,
  };
}

function finalizedAssistantFromState(turnState) {
  const message = { role: "assistant", content: turnState.text };
  if (turnState.reasoning) message.reasoning = turnState.reasoning;
  if (turnState.toolCalls?.length) message.toolCalls = turnState.toolCalls.map((call) => ({ ...call }));
  if (turnState.usage) message.usage = turnState.usage;
  if (turnState.provider) message.provider = turnState.provider;
  return message;
}

/**
 * Single mutable store for the Nest Manager page. React reads it through
 * `useSyncExternalStore`; every mutation ends in `notify()` so the composer's
 * send-button state (and everything else) is derived on render instead of
 * being computed once and left stale.
 */
export function createNestStore({ storage = getStorage() } = {}) {
  const bootContext = parseBootContext(typeof window !== "undefined" ? window.location.hash : "");
  const state = {
    view: "overview",
    status: "idle",
    snapshot: null,
    error: null,
    lastSuccessAt: null,
    transportError: null,
    prefs: loadPreferences(storage),
    providersSearch: "",
    providersFilter: "all",
    providersSort: "name",
    activityFilter: "all",
    chatMode: "auto",
    chatPath: "auto",
    chatProvider: "",
    chatModel: "",
    chatAccountRef: "",
    chat: {
      sessions: [],
      sessionsLoaded: false,
      sessionsState: "unknown",
      sessionsError: null,
      activeId: null,
      activeSession: null,
      loadingSession: false,
      refreshingSession: false,
      search: "",
      streams: new Map(),
      overlays: new Map(),
      retries: new Map(),
      configs: new Map(),
      drafts: new Map(),
      autoScroll: true,
      scrollTop: 0,
      reasoningOpen: new Set(),
      renameId: null,
      renameValue: "",
      renameSubmittedFor: null,
      deleteConfirmId: null,
    },
    modalProviderId: null,
    toast: null,
  };

  let bridge = null;
  let refreshTimer = null;
  let refreshInFlight = false;
  let toastTimer = null;
  let disposed = false;
  let chatSessionsLoading = false;
  let chatRenderFrame = null;
  const listeners = new Set();
  let version = 0;

  function notify() {
    if (disposed) return;
    version += 1;
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* a view listener must not break the store */ }
    }
  }

  function subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getVersion() {
    return version;
  }

  function scheduleChatRender() {
    if (chatRenderFrame !== null) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      notify();
      return;
    }
    chatRenderFrame = window.requestAnimationFrame(() => {
      chatRenderFrame = null;
      notify();
    });
  }

  function cancelChatRender() {
    if (chatRenderFrame !== null && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(chatRenderFrame);
    }
    chatRenderFrame = null;
  }

  function notifyToast(message) {
    if (disposed) return;
    state.toast = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = null;
      notify();
    }, 2600);
    notify();
  }

  function applyDisplayPreferences() {
    if (typeof document === "undefined") return;
    const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
    const theme = state.prefs.theme === "system" ? bootContext.theme ?? (systemDark ? "dark" : "light") : state.prefs.theme;
    document.documentElement.dataset.theme = theme;
    document.body.classList.toggle("compact", state.prefs.compact === true);
  }

  function scheduleRefresh(failed = false) {
    clearTimeout(refreshTimer);
    if (!bridge || disposed || (typeof document !== "undefined" && document.hidden)) return;
    const base = Number(state.prefs.refreshMs) || 60_000;
    refreshTimer = setTimeout(() => requestRefresh(false), failed ? Math.min(300_000, base * 2) : base);
  }

  function requestRefresh(manual = false) {
    if (!bridge || refreshInFlight || disposed) return;
    refreshInFlight = true;
    clearTimeout(refreshTimer);
    if (manual) {
      bridge.logActivity("info", "operation", "手动刷新只读快照。");
      notifyToast("正在刷新 Magpie 只读快照…");
    }
    Promise.resolve(bridge.refresh())
      .catch((error) => {
        state.error = error?.safeMessage ?? error?.message ?? "刷新失败。";
      })
      .finally(() => {
        refreshInFlight = false;
        if (state.status === "ready") scheduleRefresh();
        else if (state.status === "stale" || state.status === "unavailable") scheduleRefresh(true);
        notify();
      });
  }

  function handleControllerState(next) {
    state.status = next.status;
    state.snapshot = next.snapshot ?? state.snapshot;
    state.error = next.error ?? null;
    state.lastSuccessAt = next.lastSuccessAt ?? null;
    if (next.status === "ready" || next.status === "stale" || next.status === "unavailable") {
      refreshInFlight = false;
      scheduleRefresh(next.status !== "ready");
    }
    notify();
  }

  function onVisibilityChange() {
    if (typeof document === "undefined") return;
    if (document.hidden) clearTimeout(refreshTimer);
    else if (bridge) scheduleRefresh();
  }

  function onColorSchemeChange() {
    if (state.prefs.theme === "system") applyDisplayPreferences();
  }

  function bindGlobalEvents() {
    if (typeof document === "undefined") return;
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", onColorSchemeChange);
  }

  function unbindGlobalEvents() {
    if (typeof document === "undefined") return;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.matchMedia?.("(prefers-color-scheme: dark)")?.removeEventListener?.("change", onColorSchemeChange);
  }

  function init() {
    if (disposed) return;
    applyDisplayPreferences();
    bindGlobalEvents();
    try {
      bridge = createNestBridge({ transport: createPageTransport(), storage });
    } catch (error) {
      state.transportError = error?.safeMessage ?? error?.message ?? "页面传输不可用。";
    }
    if (bridge) {
      state.prefs = bridge.getPreferences();
      applyDisplayPreferences();
      bridge.subscribe(handleControllerState);
      bridge.on("diagnostic", () => notify());
      bridge.initialize().catch((error) => {
        state.error = error?.safeMessage ?? error?.message ?? "初始化失败。";
        notify();
      });
      bridge.startEvents();
    }
    notify();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    unbindGlobalEvents();
    cancelChatRender();
    clearTimeout(refreshTimer);
    clearTimeout(toastTimer);
    bridge?.dispose();
    listeners.clear();
  }

  // ---- preferences / navigation ----

  async function updatePreferences(patch) {
    if (!bridge) {
      state.prefs = savePreferences(storage, { ...state.prefs, ...patch });
      applyDisplayPreferences();
      scheduleRefresh();
      notify();
      return;
    }
    try {
      const updated = await bridge.settings.update(patch);
      state.prefs = updated.data;
      applyDisplayPreferences();
      bridge.logActivity("info", "settings", "页面偏好设置已更新。");
      scheduleRefresh();
      notify();
    } catch (error) {
      notifyToast(error?.safeMessage ?? "设置保存失败。");
    }
  }

  function setView(view) {
    if (!["overview", "providers", "chat", "browser", "activity", "settings"].includes(view)) return;
    if (state.view === "chat" && view !== "chat") cancelChatRender();
    state.view = view;
    state.modalProviderId = null;
    notify();
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  }

  function setField(key, value) {
    state[key] = value;
    notify();
  }

  function openProviderModal(providerId) {
    state.modalProviderId = providerId;
    notify();
  }

  function closeModal() {
    if (state.modalProviderId === null) return;
    state.modalProviderId = null;
    notify();
  }

  // ---- chat: sessions ----

  function saveChatConfig() {
    const id = state.chat.activeId;
    if (!id) return;
    state.chat.configs.set(id, { provider: state.chatProvider, model: state.chatModel, path: state.chatPath });
  }

  function applyChatConfig(session) {
    const config = state.chat.configs.get(session.conversationId) ?? {};
    state.chatProvider = config.provider ?? "";
    state.chatModel = config.model ?? "";
    state.chatPath = ["auto", "primary", "fallback"].includes(config.path) ? config.path : "auto";
    state.chatMode = session.mode === "pinned" ? "pinned" : "auto";
    state.chatAccountRef = session.accountRef ?? "";
  }

  async function ensureChatSessions(force = false) {
    if (!bridge || chatSessionsLoading) return;
    if (state.chat.sessionsLoaded && !force) return;
    chatSessionsLoading = true;
    state.chat.sessionsLoaded = true;
    try {
      const result = await bridge.chat.listSessions();
      state.chat.sessions = Array.isArray(result.data) ? result.data : [];
      state.chat.sessionsState = result.freshness?.state ?? "unavailable";
      state.chat.sessionsError = result.freshness?.reason ?? null;
      if (state.chat.activeId && !state.chat.sessions.some((session) => session.conversationId === state.chat.activeId)) {
        const stillStreaming = state.chat.streams.has(state.chat.activeId);
        if (!stillStreaming) {
          state.chat.activeId = null;
          state.chat.activeSession = null;
        }
      }
    } catch (error) {
      state.chat.sessionsState = "unavailable";
      state.chat.sessionsError = error?.safeMessage ?? error?.message ?? "Chat 会话不可用。";
    } finally {
      chatSessionsLoading = false;
    }
    if (state.view === "chat") scheduleChatRender();
  }

  async function createChatSession() {
    if (!bridge) return null;
    const mode = state.chatMode === "pinned" ? "pinned" : "auto";
    if (mode === "pinned" && !state.chatAccountRef) {
      notifyToast("请选择置顶账号，或切换到自动路由。");
      return null;
    }
    saveChatConfig();
    try {
      const created = await bridge.chat.createSession({
        mode,
        accountRef: mode === "pinned" ? state.chatAccountRef : null,
      });
      const session = created.data;
      state.chat.sessions = [toSessionSummary(session), ...state.chat.sessions.filter((entry) => entry.conversationId !== session.conversationId)];
      state.chat.configs.set(session.conversationId, { provider: state.chatProvider, model: state.chatModel, path: state.chatPath });
      const draft = state.chat.drafts.get(state.chat.activeId ?? "") ?? "";
      if (draft) state.chat.drafts.set(session.conversationId, draft);
      state.chat.activeId = session.conversationId;
      state.chat.activeSession = session;
      state.chat.loadingSession = false;
      state.chat.renameId = null;
      state.chat.deleteConfirmId = null;
      notify();
      return session;
    } catch (error) {
      notifyToast(error?.safeMessage ?? "创建会话失败。");
      return null;
    }
  }

  async function selectChatSession(conversationId) {
    if (!bridge || !conversationId) return;
    if (state.chat.activeId === conversationId && state.chat.activeSession) return;
    saveChatConfig();
    state.chat.activeId = conversationId;
    state.chat.activeSession = null;
    state.chat.loadingSession = true;
    state.chat.renameId = null;
    state.chat.deleteConfirmId = null;
    state.chat.autoScroll = true;
    notify();
    try {
      const loaded = await bridge.chat.getSession(conversationId);
      if (state.chat.activeId !== conversationId) return;
      state.chat.activeSession = loaded.data;
      applyChatConfig(loaded.data);
    } catch (error) {
      if (state.chat.activeId === conversationId) {
        notifyToast(error?.safeMessage ?? "加载会话失败。");
        state.chat.activeId = null;
        state.chat.activeSession = null;
      }
    } finally {
      state.chat.loadingSession = false;
    }
    if (state.view === "chat") notify();
  }

  async function patchActiveSession(patch) {
    const conversationId = state.chat.activeId;
    if (!conversationId || !bridge) return;
    try {
      const updated = await bridge.chat.updateSession(conversationId, patch);
      const session = updated.data;
      state.chat.sessions = state.chat.sessions.map((entry) => (
        entry.conversationId === conversationId ? toSessionSummary({ ...entry, ...session, messages: session.messages ?? state.chat.activeSession?.messages }) : entry
      ));
      if (state.chat.activeId === conversationId) {
        state.chat.activeSession = {
          ...session,
          messages: state.chat.activeSession?.conversationId === conversationId ? state.chat.activeSession.messages : session.messages,
        };
      }
    } catch (error) {
      notifyToast(error?.safeMessage ?? "会话更新失败。");
    }
  }

  async function deleteChatSessionById(conversationId) {
    if (!bridge) return;
    try {
      await bridge.chat.deleteSession(conversationId);
      state.chat.sessions = state.chat.sessions.filter((entry) => entry.conversationId !== conversationId);
      state.chat.streams.delete(conversationId);
      state.chat.overlays.delete(conversationId);
      state.chat.retries.delete(conversationId);
      state.chat.configs.delete(conversationId);
      state.chat.drafts.delete(conversationId);
      if (state.chat.activeId === conversationId) {
        state.chat.activeId = null;
        state.chat.activeSession = null;
        state.chat.loadingSession = false;
      }
      state.chat.deleteConfirmId = null;
      state.chat.renameId = null;
      notify();
    } catch (error) {
      notifyToast(error?.safeMessage ?? "删除会话失败。");
    }
  }

  async function submitChatRename(conversationId, value) {
    const title = String(value ?? "").trim().slice(0, 200);
    if (!bridge || !conversationId) return;
    if (state.chat.renameSubmittedFor === conversationId) return;
    state.chat.renameSubmittedFor = conversationId;
    try {
      const updated = await bridge.chat.updateSession(conversationId, { title: title || null });
      const session = updated.data;
      state.chat.sessions = state.chat.sessions.map((entry) => (
        entry.conversationId === conversationId ? toSessionSummary({ ...entry, ...session, messages: session.messages ?? state.chat.activeSession?.messages }) : entry
      ));
      if (state.chat.activeId === conversationId && state.chat.activeSession) {
        state.chat.activeSession = { ...state.chat.activeSession, title: session.title };
      }
    } catch (error) {
      notifyToast(error?.safeMessage ?? "重命名失败。");
    } finally {
      state.chat.renameSubmittedFor = null;
      state.chat.renameId = null;
      if (state.view === "chat") notify();
    }
  }

  function setChatSearch(value) {
    state.chat.search = value;
    notify();
  }

  function startRename(session) {
    state.chat.renameId = session.conversationId;
    state.chat.renameValue = session.title ?? "";
    notify();
  }

  function setRenameValue(value) {
    state.chat.renameValue = value;
  }

  function cancelRename() {
    state.chat.renameId = null;
    notify();
  }

  function requestDelete(conversationId) {
    state.chat.deleteConfirmId = conversationId;
    notify();
  }

  function setChatDraft(key, value) {
    state.chat.drafts.set(key, value);
    notify();
  }

  function toggleReasoning(key, open) {
    const next = open === undefined ? !state.chat.reasoningOpen.has(key) : open;
    if (next) state.chat.reasoningOpen.add(key);
    else state.chat.reasoningOpen.delete(key);
    notify();
  }

  async function refreshChatSession() {
    const conversationId = state.chat.activeId;
    const chat = state.chat;
    if (!bridge || !conversationId || !chat.activeSession || chat.refreshingSession) return;
    if (chat.streams.has(conversationId)) return;
    chat.refreshingSession = true;
    notify();
    try {
      const loaded = await bridge.chat.getSession(conversationId);
      if (chat.activeId !== conversationId) return;
      chat.activeSession = loaded.data;
      chat.overlays.delete(conversationId);
      chat.autoScroll = true;
      applyChatConfig(loaded.data);
    } catch (error) {
      notifyToast(error?.safeMessage ?? "刷新会话失败。");
    } finally {
      chat.refreshingSession = false;
      if (state.view === "chat") notify();
    }
  }

  function setAutoScroll(value) {
    state.chat.autoScroll = value;
    notify();
  }

  function setChatMode(value) {
    state.chatMode = value;
    if (value === "auto") {
      state.chatAccountRef = "";
      patchActiveSession({ mode: "auto", accountRef: null }).then(() => { if (state.view === "chat") notify(); });
    }
    notify();
  }

  function setChatPath(value) {
    state.chatPath = value;
    saveChatConfig();
    notify();
  }

  function setChatProvider(value) {
    state.chatProvider = value;
    if (state.chatModel && value && !state.chatModel.startsWith(`${value}/`)) state.chatModel = "";
    saveChatConfig();
    notify();
  }

  function setChatModel(value) {
    state.chatModel = value;
    saveChatConfig();
    notify();
  }

  function setChatAccountRef(value) {
    state.chatAccountRef = value;
    if (state.chatMode === "pinned") {
      patchActiveSession({ mode: "pinned", accountRef: value }).then(() => { if (state.view === "chat") notify(); });
    }
    notify();
  }

  function syncSelection(patch) {
    const activeId = state.chat.activeId;
    if (!activeId) return;
    patchActiveSession(patch).then(() => { if (state.view === "chat") notify(); });
  }

  // ---- chat: streaming ----

  function finalizeChatTurn(conversationId, session, entry) {
    const chat = state.chat;
    const overlay = chat.overlays.get(conversationId) ?? [];
    const pendingUser = overlay.find((message) => message.role === "user" && message.pending);
    if (entry.state.status === "done") {
      if (chat.activeId === conversationId) chat.autoScroll = true;
      if (chat.activeId === conversationId && chat.activeSession?.conversationId === conversationId) {
        const messages = [...(chat.activeSession.messages ?? [])];
        if (pendingUser) messages.push({ role: "user", content: pendingUser.content });
        messages.push(finalizedAssistantFromState(entry.state));
        const autoTitle = pendingUser ? pendingUser.content.replace(/\s+/g, " ").trim().slice(0, 60) : null;
        chat.activeSession = {
          ...chat.activeSession,
          messages,
          title: chat.activeSession.title ?? autoTitle,
        };
      }
      chat.overlays.delete(conversationId);
      chat.retries.delete(conversationId);
      ensureChatSessions(true);
      return;
    }
    if (entry.state.status === "error" || entry.state.status === "cancelled") {
      if (entry.yielded) {
        overlay.push({
          ...finalizedAssistantFromState(entry.state),
          usageUnavailable: entry.state.usageUnavailable === true,
          finishReason: entry.state.finishReason ?? null,
          status: entry.state.status,
          error: entry.state.error ?? null,
        });
        chat.overlays.set(conversationId, overlay.map((message) => ({ ...message, pending: false, failed: false })));
        if (chat.activeId === conversationId) chat.autoScroll = true;
        if (chat.activeId === conversationId && chat.activeSession?.conversationId === conversationId && pendingUser) {
          chat.activeSession = {
            ...chat.activeSession,
            messages: [...(chat.activeSession.messages ?? []), { role: "user", content: pendingUser.content }],
          };
        }
        ensureChatSessions(true);
        return;
      }
      chat.overlays.set(conversationId, overlay.map((message) => ({ ...message, pending: false, failed: true })));
    }
  }

  async function sendChatMessage({ retry = false } = {}) {
    if (!bridge || disposed) return;
    const chat = state.chat;
    let session = chat.activeSession && chat.activeSession.conversationId === chat.activeId ? chat.activeSession : null;
    if (!session) {
      if (!retry) notifyToast("先新建会话再发送消息。");
      return;
    }
    const conversationId = session.conversationId;
    if (chat.streams.has(conversationId)) return;

    let request;
    let userText;
    if (retry) {
      const candidate = chat.retries.get(conversationId);
      if (!candidate) return;
      request = candidate.request;
      userText = candidate.userText;
      chat.retries.delete(conversationId);
      chat.overlays.set(conversationId, (chat.overlays.get(conversationId) ?? []).map((message) => (
        message.role === "user" ? { ...message, pending: true, failed: false } : message
      )));
    } else {
      const draftKey = draftKeyFor(conversationId);
      const text = (chat.drafts.get(draftKey) ?? chat.drafts.get("") ?? "").trim();
      const blocked = sendBlockedReason({
        hasSession: true,
        model: state.chatModel,
        draft: text,
        busy: chat.streams.has(conversationId),
      });
      if (blocked) {
        notifyToast(blocked);
        return;
      }
      if (!text) return;
      if (state.chatPath === "fallback" && session.mode === "pinned") {
        notifyToast("置顶账号会话不能使用备用引擎。");
        return;
      }
      if (state.chatMode === "pinned") {
        if (!state.chatAccountRef) {
          notifyToast("请选择置顶账号，或切换到自动路由。");
          return;
        }
        if (session.mode !== "pinned" || session.accountRef !== state.chatAccountRef) {
          try {
            const updated = await bridge.chat.updateSession(conversationId, { mode: "pinned", accountRef: state.chatAccountRef });
            session = updated.data;
            if (chat.activeId === conversationId) {
              chat.activeSession = { ...(chat.activeSession ?? session), mode: session.mode, accountRef: session.accountRef };
            }
          } catch (error) {
            notifyToast(error?.safeMessage ?? "置顶账号不可用。");
            return;
          }
        }
      } else if (session.mode !== "auto") {
        try {
          const updated = await bridge.chat.updateSession(conversationId, { mode: "auto", accountRef: null });
          session = updated.data;
          if (chat.activeId === conversationId) {
            chat.activeSession = { ...(chat.activeSession ?? session), mode: "auto", accountRef: null };
          }
        } catch (error) {
          notifyToast(error?.safeMessage ?? "路由模式更新失败。");
          return;
        }
      }
      const baseMessages = chat.activeSession?.conversationId === conversationId ? chat.activeSession.messages ?? [] : session.messages ?? [];
      const messages = buildHistoryMessages(baseMessages, text);
      if (messages.length === 0) return;
      if (messages.length > 200) {
        notifyToast("会话消息过多，请新建会话。");
        return;
      }
      chat.overlays.delete(conversationId);
      chat.retries.delete(conversationId);
      chat.overlays.set(conversationId, [{ role: "user", content: text, pending: true }]);
      request = { conversationId, model: state.chatModel, messages, executionPath: state.chatPath };
      userText = text;
    }

    chat.drafts.delete(conversationId);
    chat.drafts.delete("");
    let turnState;
    try {
      turnState = createChatStreamState({ mode: session.mode === "pinned" ? "pinned" : "auto", accountRef: session.accountRef ?? null });
    } catch {
      turnState = createChatStreamState({});
    }
    const controller = new AbortController();
    const entry = { controller, state: turnState, yielded: false, request, userText };
    chat.streams.set(conversationId, entry);
    chat.autoScroll = true;
    scheduleChatRender();

    try {
      for await (const event of bridge.chat.sendMessage(request, { signal: controller.signal })) {
        entry.yielded = true;
        entry.state = applyChatStreamEvent(entry.state, event);
        scheduleChatRender();
      }
      if (entry.state.status === "idle" || entry.state.status === "streaming") {
        entry.state = applyChatStreamEvent(entry.state, {
          type: "error",
          code: "CHAT_STREAM_INTERRUPTED",
          message: "chat stream ended without a completion frame",
        });
      }
    } catch (error) {
      if (error?.code === "REQUEST_CANCELLED" || controller.signal.aborted) {
        if (entry.state.status === "streaming" || entry.state.status === "idle") {
          try {
            entry.state = applyChatStreamEvent(entry.state, { type: "cancelled", reason: "cancelled by user" });
          } catch { /* keep prior state */ }
        }
      } else if (entry.state.status === "error" || entry.state.status === "done" || entry.state.status === "cancelled") {
        // Already terminal through a typed event.
      } else if (entry.yielded) {
        try {
          entry.state = applyChatStreamEvent(entry.state, {
            type: "error",
            code: publicChatErrorCode(error),
            message: error?.safeMessage ?? error?.message ?? "chat stream was interrupted",
          });
        } catch { /* keep prior partial output */ }
      } else {
        chat.retries.set(conversationId, {
          request,
          userText,
          error: {
            code: publicChatErrorCode(error),
            message: error?.safeMessage ?? error?.message ?? "chat request failed",
          },
        });
      }
    } finally {
      if (chat.streams.get(conversationId) === entry) chat.streams.delete(conversationId);
      finalizeChatTurn(conversationId, session, entry);
      scheduleChatRender();
    }
  }

  function cancelStream() {
    const conversationId = state.chat.activeId;
    if (!conversationId) return;
    bridge?.chat.cancel(conversationId);
    notifyToast("正在停止生成…");
  }

  // ---- activity ----

  function setActivityFilter(value) {
    state.activityFilter = value;
    notify();
  }

  function clearActivity() {
    bridge?.clearActivity();
    notify();
  }

  async function copyChatText(text) {
    try {
      await navigator.clipboard.writeText(String(text ?? ""));
      notifyToast("已复制消息。");
    } catch {
      notifyToast("复制失败：当前环境不允许访问剪贴板。");
    }
  }

  function logActivity(level, kind, message) {
    bridge?.logActivity(level, kind, message);
    notify();
  }

  return {
    state,
    bootContext,
    getVersion,
    subscribe,
    init,
    dispose,
    getBridge: () => bridge,
    notify,
    notifyToast,
    refresh: requestRefresh,
    setView,
    setField,
    updatePreferences,
    openProviderModal,
    closeModal,
    ensureChatSessions,
    createChatSession,
    selectChatSession,
    patchActiveSession,
    deleteChatSessionById,
    submitChatRename,
    setChatSearch,
    startRename,
    setRenameValue,
    cancelRename,
    requestDelete,
    setChatDraft,
    toggleReasoning,
    refreshChatSession,
    setAutoScroll,
    setChatMode,
    setChatPath,
    setChatProvider,
    setChatModel,
    setChatAccountRef,
    sendChatMessage,
    cancelStream,
    setActivityFilter,
    clearActivity,
    copyChatText,
    logActivity,
    canSend: ({ hasSession, draft, busy }) => canSendMessage({ hasSession, model: state.chatModel, draft, busy }),
    sendBlocked: ({ hasSession, draft, busy }) => sendBlockedReason({ hasSession, model: state.chatModel, draft, busy }),
  };
}
