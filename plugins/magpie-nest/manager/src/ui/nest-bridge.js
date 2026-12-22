import { ServiceClient } from "../magpie-page/service-client.js";
import { createChatService } from "../magpie-page/chat-service.js";
import { createSnapshotController } from "./controller.js";
import {
  appendActivity,
  buildProvidersView,
  buildRuntimeView,
  describeQuotaRow,
  loadPreferences,
  sanitizeActivityMessage,
  savePreferences,
} from "./view-model.js";

const SOURCE = "magpie-gateway";

function readAt(now) {
  return new Date(now()).toISOString();
}

function freshnessFor(result, now) {
  if (!result) return { state: "unknown", reason: "No source status available." };
  if (result.status === "fresh") return { state: "fresh", readAt: result.observedAt ?? readAt(now) };
  if (result.status === "stale") {
    const at = result.observedAt ? Date.parse(result.observedAt) : Number.NaN;
    return {
      state: "stale",
      readAt: result.observedAt ?? null,
      staleForMs: Number.isFinite(at) ? Math.max(0, now() - at) : 0,
    };
  }
  if (result.status === "unavailable") return { state: "unavailable", reason: result.error ?? "Source unavailable." };
  if (result.status === "unknown") return { state: "unknown", reason: result.error ?? "Source state unknown." };
  return { state: "error", code: result.status, message: result.error ?? "Source failed." };
}

function localStatus(now) {
  return { state: "fresh", readAt: new Date(now()).toISOString() };
}

function lockedError(stage, action) {
  const error = new Error(`${action} is locked until ${stage} is approved.`);
  error.code = "STAGE_LOCKED";
  error.safeMessage = `${action} 需要 ${stage} 批准后才能使用。`;
  return Promise.reject(error);
}

async function chatResponse(response) {
  let payload = null;
  try { payload = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok) {
    const message = typeof payload?.error === "string" ? payload.error : `chat session request failed with status ${response.status}`;
    const error = new Error(message);
    error.code = response.status === 404 ? "SESSION_NOT_FOUND" : "CHAT_SESSION_FAILED";
    error.safeMessage = message;
    throw error;
  }
  return payload ?? {};
}

function chatFailed(error) {
  if (typeof error?.safeMessage !== "string") {
    error.safeMessage = error?.message || "Chat 会话请求失败。";
  }
  throw error;
}

export function createNestBridge({ transport, storage = null, now = () => Date.now() } = {}) {
  if (!transport || typeof transport.request !== "function") {
    const error = new Error("NestBridge requires a Magpie page transport.");
    error.code = "TRANSPORT_UNAVAILABLE";
    error.safeMessage = "NestBridge 需要可用的 Magpie 页面传输。";
    throw error;
  }

  const client = new ServiceClient(transport);
  const chatService = createChatService({ transport });
  const controller = createSnapshotController({ transport: client });
  const activeChats = new Map();
  const eventListeners = new Map();
  let activity = [];
  let previousStatus = controller.state.status;
  let lastError = null;
  let streamAbort = null;
  let started = false;
  let disposed = false;

  function emit(name, payload) {
    for (const listener of eventListeners.get(name) ?? []) {
      try {
        listener(payload);
      } catch {
        // A UI listener must not break the bridge event loop.
      }
    }
  }

  function logActivity(level, kind, message) {
    if (disposed) return null;
    const entry = {
      at: new Date(now()).toISOString(),
      level,
      kind,
      message: sanitizeActivityMessage(message),
    };
    activity = appendActivity(activity, entry);
    emit("diagnostic", entry);
    return entry;
  }

  const unsubscribeController = controller.subscribe((next) => {
    const prior = previousStatus;
    previousStatus = next.status;
    emit("connection-state", {
      status: next.status,
      error: next.error ?? null,
      lastSuccessAt: next.lastSuccessAt ?? null,
    });

    if (next.status === "ready") {
      if (prior === "stale" || prior === "unavailable" || lastError) {
        logActivity("info", "connection", "快照刷新成功，只读数据已更新。");
      }
      lastError = null;
      emit("provider-data-updated", { readAt: next.lastSuccessAt ?? null });
      emit("quota-data-updated", { readAt: next.lastSuccessAt ?? null });
      return;
    }

    if ((next.status === "stale" || next.status === "unavailable") && next.error && next.error !== lastError) {
      const security = /HTTP (?:401|403|5\d\d)\b|origin|host/i.test(next.error);
      logActivity(security ? "error" : "warning", security ? "security" : "refresh", next.error);
      lastError = next.error;
    }
  });

  function effectiveFreshness(result) {
    const base = freshnessFor(result, now);
    if (controller.state.status !== "stale") return base;
    const readAtValue = base.readAt ?? controller.state.lastSuccessAt ?? null;
    const parsed = readAtValue ? Date.parse(readAtValue) : Number.NaN;
    return {
      ...base,
      state: "stale",
      readAt: readAtValue,
      staleForMs: Number.isFinite(parsed) ? Math.max(0, now() - parsed) : 0,
      reason: controller.state.error ?? base.reason ?? "Snapshot is stale.",
    };
  }

  function providerView(options = {}) {
    const snapshot = controller.state.snapshot;
    if (!snapshot) {
      return {
        snapshot: null,
        view: null,
        freshness: { state: "unavailable", reason: controller.state.error ?? "No snapshot is available." },
        warnings: [],
      };
    }
    const accountsResult = snapshot.sources?.accounts;
    const view = buildProvidersView({
      accountsResult,
      modelsResult: snapshot.sources?.models,
      quotasResult: snapshot.sources?.quotas,
      providerCatalogue: options.providerCatalogue ?? [],
      search: options.search ?? "",
      filter: options.filter ?? "all",
      nowMs: now(),
    });
    const warnings = view.errors.map((entry) =>
      typeof entry === "string" ? entry : `${entry.source ?? "source"}: ${entry.error ?? "unavailable"}`,
    );
    return {
      snapshot,
      view,
      freshness: effectiveFreshness(accountsResult),
      warnings,
    };
  }

  function result(data, status, source, warnings = [], extra = {}) {
    return {
      data,
      freshness: status,
      source,
      warnings,
      ...extra,
    };
  }

  const bridge = {
    initialize() {
      if (disposed) return Promise.resolve(controller.state);
      if (!started) {
        started = true;
        return controller.refresh();
      }
      return Promise.resolve(controller.state);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      streamAbort?.abort();
      for (const abort of activeChats.values()) abort.abort(new Error("page disposed"));
      activeChats.clear();
      chatService.close();
      unsubscribeController?.();
      controller.shutdown?.();
      client.shutdown?.();
      eventListeners.clear();
    },

    on(name, listener) {
      if (disposed || typeof listener !== "function") return () => {};
      const listeners = eventListeners.get(name) ?? [];
      listeners.push(listener);
      eventListeners.set(name, listeners);
      return () => {
        eventListeners.set(
          name,
          (eventListeners.get(name) ?? []).filter((entry) => entry !== listener),
        );
      };
    },

    subscribe(listener) {
      return controller.subscribe(listener);
    },

    getState() {
      return controller.state;
    },

    getSnapshot() {
      return controller.state.snapshot;
    },

    refresh() {
      return controller.refresh();
    },

    getPreferences() {
      return loadPreferences(storage);
    },

    getActivity() {
      return activity;
    },

    clearActivity() {
      activity = [];
    },

    logActivity,

    startEvents() {
      if (disposed || streamAbort) return;
      const abort = new AbortController();
      streamAbort = abort;
      (async () => {
        try {
          let announced = false;
          for await (const event of client.stream("/api/events", {
            signal: abort.signal,
            reconnect: true,
            maxReconnects: 2,
            onReconnect: () => logActivity("warning", "stream", "只读事件流正在重连。"),
          })) {
            if (event?.event === "ready" && !announced) {
              announced = true;
              logActivity("info", "stream", "只读事件流已连接。");
            }
          }
        } catch {
          if (!abort.signal.aborted) logActivity("warning", "stream", "只读事件流不可用，页面仍可手动刷新。");
        } finally {
          if (streamAbort === abort) streamAbort = null;
        }
      })();
    },

    system: {
      async getStatus() {
        const snapshot = controller.state.snapshot;
        const hello = snapshot?.sources?.hello;
        if (hello) {
          return result(
            {
              reachable: hello.status === "fresh",
              reason: hello.error ?? null,
              observedAt: hello.observedAt ?? null,
            },
            effectiveFreshness(hello),
            SOURCE,
            hello.error ? [hello.error] : [],
          );
        }
        const reason = controller.state.error ?? "No snapshot is available.";
        return result(
          { reachable: false, reason, observedAt: null },
          { state: "unavailable", reason },
          SOURCE,
          [reason],
        );
      },
    },

    providers: {
      async list(options = {}) {
        const built = providerView(options);
        return result(built.view?.providers ?? [], built.freshness, SOURCE, built.warnings, {
          accounts: built.view?.accounts ?? [],
          availableModels: built.view?.availableModels ?? [],
          view: built.view,
        });
      },
      async get(providerRef) {
        const built = providerView();
        const provider = (built.view?.providers ?? []).find(
          (entry) => entry.provider === providerRef || entry.id === providerRef,
        );
        if (!provider) {
          return result(null, { state: "unknown", reason: "Provider not found in the current snapshot." }, SOURCE, [
            `Provider ${providerRef} was not found.`,
          ]);
        }
        return result(provider, built.freshness, SOURCE, built.warnings);
      },
    },

    accounts: {
      async list(providerRef = null) {
        const built = providerView();
        const accounts = built.view?.accounts ?? [];
        const data = providerRef ? accounts.filter((account) => account.provider === providerRef) : accounts;
        const warnings = providerRef && data.length === 0 ? [`Provider ${providerRef} has no account entries.`] : [];
        return result(data, built.freshness, SOURCE, [...built.warnings, ...warnings]);
      },
      async get(accountRef) {
        const built = providerView();
        const account = (built.view?.accounts ?? []).find((entry) => entry.accountRef === accountRef);
        if (!account) {
          return result(null, { state: "unknown", reason: "Account not found in the current snapshot." }, SOURCE, [
            `Account ${accountRef} was not found.`,
          ]);
        }
        return result(account, built.freshness, SOURCE, built.warnings);
      },
    },

    models: {
      async list(providerRef = null, accountRef = null) {
        const built = providerView();
        const snapshot = built.snapshot;
        let data = built.view?.availableModels ?? [];
        if (providerRef || accountRef) {
          const accounts = (built.view?.accounts ?? []).filter(
            (account) =>
              (!providerRef || account.provider === providerRef) && (!accountRef || account.accountRef === accountRef),
          );
          const ids = new Set(accounts.flatMap((account) => account.models?.ids ?? []));
          if (ids.size > 0) {
            data = [...ids].map((id) => data.find((model) => model.id === id) ?? { id, displayName: null });
          } else if (accounts.length > 0) {
            data = [];
          }
        }
        return result(
          data,
          effectiveFreshness(snapshot?.sources?.models ?? snapshot?.sources?.accounts),
          SOURCE,
          built.warnings,
        );
      },
    },

    quotas: {
      async list(accountRef = null) {
        const built = providerView();
        const snapshot = built.snapshot;
        const source = snapshot?.sources?.quotas;
        if (!snapshot) {
          return result([], built.freshness, SOURCE, built.warnings);
        }
        if (!accountRef) {
          const rows = (source?.data?.quotas ?? []).map((row) => describeQuotaRow(row, now()));
          return result(rows, effectiveFreshness(source), SOURCE, built.warnings);
        }
        const account = (built.view?.accounts ?? []).find((entry) => entry.accountRef === accountRef);
        if (!account) {
          return result([], { state: "unknown", reason: "Account not found in the current snapshot." }, SOURCE, [
            `Account ${accountRef} was not found.`,
          ]);
        }
        return result(account.quotaRows, built.freshness, SOURCE, built.warnings);
      },
    },

    activity: {
      async list(query = {}) {
        let data = activity;
        if (query.kind) data = data.filter((entry) => entry.kind === query.kind);
        if (query.level) data = data.filter((entry) => entry.level === query.level);
        return result(data, localStatus(now), "local-activity", []);
      },
    },

    settings: {
      async get() {
        return result(loadPreferences(storage), localStatus(now), "page-preferences", []);
      },
      async update(patch = {}) {
        const sanitized = savePreferences(storage, { ...loadPreferences(storage), ...patch });
        emit("settings-updated", sanitized);
        return result(sanitized, localStatus(now), "page-preferences", []);
      },
    },

    chat: {
      async listSessions() {
        try {
          const payload = await chatResponse(await client.request("/api/chat/sessions", { method: "GET" }));
          return result(payload.sessions ?? [], localStatus(now), "magpie-chat", []);
        } catch (error) {
          const reason = error?.safeMessage ?? error?.message ?? "Chat 会话不可用。";
          return result([], { state: "unavailable", reason }, "magpie-chat", [reason]);
        }
      },
      async createSession(input = {}) {
        try {
          const payload = await chatResponse(await client.request("/api/chat/sessions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          }));
          return result(payload.session, localStatus(now), "magpie-chat", []);
        } catch (error) {
          chatFailed(error);
        }
      },
      async getSession(conversationId) {
        try {
          const payload = await chatResponse(await client.request(`/api/chat/sessions/${encodeURIComponent(conversationId)}`, { method: "GET" }));
          return result(payload.session, localStatus(now), "magpie-chat", []);
        } catch (error) {
          chatFailed(error);
        }
      },
      async updateSession(conversationId, patch = {}) {
        try {
          const payload = await chatResponse(await client.request(`/api/chat/sessions/${encodeURIComponent(conversationId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          }));
          return result(payload.session, localStatus(now), "magpie-chat", []);
        } catch (error) {
          chatFailed(error);
        }
      },
      async deleteSession(conversationId) {
        this.cancel(conversationId);
        try {
          const payload = await chatResponse(await client.request(`/api/chat/sessions/${encodeURIComponent(conversationId)}`, { method: "DELETE" }));
          return result(payload, localStatus(now), "magpie-chat", []);
        } catch (error) {
          chatFailed(error);
        }
      },
      cancel(conversationId) {
        const abort = activeChats.get(conversationId);
        if (!abort) return false;
        abort.abort(new Error("cancelled by user"));
        return true;
      },
      async *sendMessage(request, { signal } = {}) {
        const conversationId = typeof request?.conversationId === "string" ? request.conversationId : "";
        if (!conversationId) throw Object.assign(new Error("conversationId is required"), { code: "INVALID_REQUEST" });
        if (activeChats.has(conversationId)) throw Object.assign(new Error("this conversation is already streaming"), { code: "CHAT_BUSY" });
        const abort = new AbortController();
        const forward = () => abort.abort(signal?.reason);
        if (signal?.aborted) abort.abort(signal.reason);
        else signal?.addEventListener("abort", forward, { once: true });
        activeChats.set(conversationId, abort);
        try {
          yield* chatService.stream(request, { signal: abort.signal });
        } finally {
          signal?.removeEventListener("abort", forward);
          if (activeChats.get(conversationId) === abort) activeChats.delete(conversationId);
        }
      },
    },

    browser: {
      async listEngines() {
        const runtime = buildRuntimeView();
        const browser = controller.state.snapshot?.browser;
        if (browser && browser.available === true) {
          const liveById = new Map((Array.isArray(browser.engines) ? browser.engines : []).map((engine) => [engine.id, engine]));
          const engines = runtime.engines.map((engine) => ({ ...engine, live: liveById.get(engine.id) ?? null }));
          return result(
            engines,
            { state: "fresh", readAt: typeof browser.at === "string" ? browser.at : (controller.state.snapshot?.generatedAt ?? null) },
            "browser-runtime",
            [runtime.note],
          );
        }
        if (browser && browser.available === false) {
          return result(
            [],
            { state: "unavailable", reason: typeof browser.reason === "string" && browser.reason ? browser.reason : "浏览器运行时不可用。" },
            "browser-runtime",
            [runtime.note],
          );
        }
        return result(
          runtime.engines,
          { state: "unknown", reason: "Stage 2 只读，尚未探测浏览器运行时。" },
          "stage2-runtime",
          [runtime.note],
        );
      },
      install: () => lockedError("Stage 4", "安装浏览器引擎"),
      update: () => lockedError("Stage 4", "更新浏览器引擎"),
      uninstall: () => lockedError("Stage 4", "卸载浏览器引擎"),
      verify: () => lockedError("Stage 4", "校验浏览器引擎"),
      start: () => lockedError("Stage 5", "启动浏览器运行时"),
      stop: () => lockedError("Stage 5", "停止浏览器运行时"),
    },
  };

  return bridge;
}
