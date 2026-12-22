import { AccountPinResolver } from "../magpie/account-pin-resolver.js";
import { ChatGateway } from "../magpie/chat-gateway.js";
import { ChatSessionStore, buildSessionChatRequest } from "../magpie/chat-sessions.js";
import { runChatTurn, toAssistantMessage } from "../magpie/chat-stream.js";
import { applyChatStreamEvent, createChatStreamState } from "../magpie/chat-contract.js";
import { createChatFallback } from "../fallback/chat-fallback.js";
import { parseHello } from "../magpie/hello.js";
import { parseModels } from "../magpie/models.js";
import { parseQuotas, toPublicQuotas } from "../magpie/quotas.js";
import { NEST_PROVIDERS } from "../magpie/nest-providers.js";
import { parseRoute } from "../magpie/route.js";
import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { createDataResult } from "../magpie/data-sources.js";
import { createMagpieClient, safeErrorMessage } from "./upstream.js";
import { createBrowserRuntimeStatus } from "../browser-runtime/runtime-status.js";

const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isoNow(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

/**
 * Read-only magpie-nest-manager service. It caches only validated public DTOs:
 * a later upstream failure keeps the previous public data and returns stale,
 * while an initial failure returns unavailable. No pin, cookie or header ever
 * enters the returned snapshot.
 */
export function createControlCenterService({
  address = process.env.MAGPIE_ADDR,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8_000,
  now = () => new Date(),
  browserRuntime = {},
  fallback = null,
} = {}) {
  const client = createMagpieClient({ address, fetchImpl, timeoutMs });
  const browserStatus = createBrowserRuntimeStatus(browserRuntime);
  const fallbackFacade = createChatFallback({ failover: fallback, now });
  const resolver = new AccountPinResolver({
    loadRoster: () => client.getJson("/v1/magpie/accounts?models=1"),
    modelsMode: "summary",
    timeoutMs,
  });
  const gateway = new ChatGateway({ resolver, fetchImpl });
  const sessions = new ChatSessionStore();
  const cache = new Map();

  async function cached(name, loader) {
    const observedAt = isoNow(now);
    try {
      const data = await loader();
      cache.set(name, { data, observedAt });
      return createDataResult({ status: "fresh", data, observedAt, source: "magpie-gateway" });
    } catch (error) {
      const safe = safeErrorMessage(error);
      const previous = cache.get(name);
      if (previous) {
        return createDataResult({
          status: "stale", data: previous.data, observedAt: previous.observedAt,
          source: "magpie-gateway", error: safe,
        });
      }
      return createDataResult({ status: "unavailable", data: null, observedAt: null, source: "magpie-gateway", error: safe });
    }
  }

  return Object.freeze({
    async snapshot() {
      const [hello, models, accounts, quotas] = await Promise.all([
        cached("hello", async () => parseHello(await client.getJson("/api/hello"))),
        cached("models", async () => parseModels(await client.getJson("/v1/models"), { mode: "full" })),
        cached("accounts", async () => ({ accounts: await resolver.listAccounts() })),
        cached("quotas", async () => {
          const parsed = parseQuotas(await client.getJson("/v1/magpie/quotas?kept=1"));
          return { object: "list", quotas: toPublicQuotas(parsed) };
        }),
      ]);
      let browser;
      try {
        browser = browserStatus.snapshot();
      } catch {
        browser = createBrowserRuntimeStatus().snapshot();
      }
      return {
        generatedAt: isoNow(now),
        sources: { hello, models, accounts, quotas },
        nestProviders: NEST_PROVIDERS,
        browser,
        fallback: fallbackFacade.status(),
      };
    },

    createChatSession(input) {
      return sessions.create(input);
    },

    listChatSessions() {
      return sessions.list();
    },

    getChatSession(conversationId) {
      return sessions.get(conversationId);
    },

    setChatSessionSelection(conversationId, selection) {
      return sessions.setSelection(conversationId, selection);
    },

    updateChatSession(conversationId, patch = {}) {
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session update must be an object");
      }
      const allowed = new Set(["title", "mode", "accountRef"]);
      if (Object.keys(patch).some((key) => !allowed.has(key))) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session update accepts only title, mode and accountRef");
      }
      let session = sessions.require(conversationId);
      if (patch.mode !== undefined || patch.accountRef !== undefined) {
        session = sessions.setSelection(conversationId, { mode: patch.mode, accountRef: patch.accountRef ?? null });
      }
      if (patch.title !== undefined) {
        session = sessions.setTitle(conversationId, patch.title);
      }
      return session;
    },

    deleteChatSession(conversationId) {
      return sessions.delete(conversationId);
    },

    async *chatTurn({ conversationId, model, messages, maxOutputTokens = null, executionPath = "auto" } = {}, signal = undefined) {
      if (!["auto", "primary", "fallback"].includes(executionPath)) {
        throw new ContractError(ERROR_CODES.INVALID_REQUEST, "executionPath must be auto, primary or fallback");
      }
      let session = sessions.require(conversationId);
      const request = buildSessionChatRequest(session, { model, messages, maxOutputTokens });
      if (executionPath === "fallback" && session.mode === "pinned") {
        throw new ContractError(ERROR_CODES.INVALID_REQUEST, "pinned sessions cannot use the fallback engine");
      }
      // The session log owns history: a retry of the same request must not add
      // the user message twice, so only append when it grows. Appending happens
      // on the first accepted event so a pre-acceptance failure leaves no log.
      const last = request.request.messages[request.request.messages.length - 1];
      const needsAppend = last?.role === "user" && request.request.messages.length > session.messages.length;
      const url = `${client.origin}/v1/chat/completions`;
      let appended = !needsAppend;
      function appendUser() {
        if (appended) return;
        session = sessions.appendMessages(conversationId, [{ role: "user", content: last.content }]);
        if (!session.title) {
          session = sessions.setTitle(conversationId, last.content.replace(/\s+/g, " ").trim().slice(0, 60));
        }
        appended = true;
      }
      async function* fallbackTurn() {
        let state = createChatStreamState({ mode: request.request.mode, accountRef: request.request.accountRef });
        for await (const event of fallbackFacade.chat(request.request, { signal })) {
          appendUser();
          state = applyChatStreamEvent(state, event);
          yield event;
          if (event.type === "done") {
            sessions.appendMessages(conversationId, [toAssistantMessage(state)]);
            return;
          }
          if (event.type === "error" || event.type === "cancelled") return;
        }
      }
      if (executionPath === "fallback") {
        yield* fallbackTurn();
        return;
      }
      let switched = false;
      for await (const item of runChatTurn({
        gateway, session, request, url, signal, store: sessions,
        headers: { accept: "text/event-stream", "content-type": "application/json" },
      })) {
        const event = item.event;
        if (
          executionPath === "auto"
          && session.mode !== "pinned"
          && event.type === "error"
          && event.retryable === true
          && event.indeterminate === false
          && fallbackFacade.available()
        ) {
          // The primary failure is proven pre-acceptance: replaying on a separate engine cannot duplicate a generation.
          switched = true;
          break;
        }
        appendUser();
        yield event;
      }
      if (switched) yield* fallbackTurn();
    },

    async sessionRoute(sessionId) {
      if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session id is invalid");
      }
      try {
        const payload = await client.getJson(`/v1/magpie/route?session=${encodeURIComponent(sessionId)}`);
        return createDataResult({
          status: "fresh", data: parseRoute(payload), observedAt: isoNow(now), source: "magpie-gateway",
        });
      } catch (error) {
        return createDataResult({
          status: "unavailable", data: null, observedAt: null, source: "magpie-gateway", error: safeErrorMessage(error),
        });
      }
    },
  });
}
