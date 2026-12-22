import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { parseSseStream } from "../magpie-page/service-client.js";
import {
  applyChatStreamEvent, createChatStreamState, parseChatSsePayload,
} from "./chat-contract.js";

/**
 * Stage 3.3 — one chat turn over SSE.
 *
 * Rules this module enforces:
 *  - typed events only (the 3.1 contract decides the shape);
 *  - a provider change after the first token is refused, never regenerated;
 *  - retry only when the gateway proves the request was not accepted; once a
 *    request may have reached the vendor, no automatic replay;
 *  - a held finish frame is drained only for a bounded grace period, then done
 *    is emitted with `usageUnavailable`;
 *  - cancellation aborts the outbound request and yields `cancelled`.
 */

const DRAIN_GRACE_MS = 500;
const DRAIN_TIMEOUT = Symbol("drain-timeout");

/** Assistant message body from a completed turn; reasoning is kept apart. */
export function toAssistantMessage(state) {
  if (!state || typeof state !== "object") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "stream state is required");
  }
  const message = { role: "assistant", content: state.text };
  if (state.reasoning) message.reasoning = state.reasoning;
  if (state.toolCalls.length) {
    message.toolCalls = state.toolCalls.map((call) => Object.freeze({ ...call }));
  }
  if (state.usage) message.usage = state.usage;
  if (state.provider) message.provider = state.provider;
  return Object.freeze(message);
}

function retryPermitted(error) {
  // The gateway sets this only for a proven pre-acceptance failure (connection
  // refused / gateway 503 before vendor dispatch). No guesswork here: absence
  // of output is not proof that the POST never reached the vendor.
  return Boolean(error && typeof error === "object" && error.retryable === true);
}

/**
 * Stream one turn.
 *
 * @param {{
 *   gateway: import('./chat-gateway.js').ChatGateway,
 *   session: object,
 *   request: {conversationId: string, request: object},
 *   url: string,
 *   headers?: object,
 *   signal?: AbortSignal,
 *   store?: object,
 *   drainGraceMs?: number,
 * }} input
 * @yields {{event: object, state: object}}
 */
export async function* runChatTurn({
  gateway, session, request, url, headers = {}, signal = undefined, store = null,
  drainGraceMs = DRAIN_GRACE_MS,
} = {}) {
  if (!gateway || typeof gateway.requestChat !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "runChatTurn requires a chat gateway");
  }
  if (!Number.isSafeInteger(drainGraceMs) || drainGraceMs < 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "drainGraceMs must be a non-negative integer");
  }
  if (!session || session.conversationId !== request?.conversationId) {
    throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "request does not belong to this session");
  }
  const normalized = request.request;
  let state = createChatStreamState({ mode: normalized.mode, accountRef: normalized.accountRef });
  const produced = () => state.text !== "" || state.reasoning !== "" || state.toolCalls.length > 0;
  let retried = false;

  while (true) {
    if (signal?.aborted) {
      const event = { type: "cancelled", reason: "cancelled by user" };
      state = applyChatStreamEvent(state, event);
      yield { event, state };
      return;
    }

    let response;
    let failed = null;
    try {
      ({ response } = await gateway.requestChat({
        url,
        model: normalized.model,
        mode: normalized.mode,
        accountRef: normalized.accountRef,
        body: {
          model: normalized.model,
          messages: normalized.messages,
          stream: true,
          ...(normalized.maxOutputTokens ? { max_tokens: normalized.maxOutputTokens } : {}),
        },
        headers,
        signal,
      }));
    } catch (error) {
      failed = error;
    }

    if (failed) {
      // No request was accepted, so one replay is safe only when the gateway
      // states it explicitly. An indeterminate transport failure is never replayed.
      if (!produced() && !retried && retryPermitted(failed)) {
        retried = true;
        continue;
      }
      const event = {
        type: "error",
        code: failed?.code === ERROR_CODES.CHAT_CANCELLED ? ERROR_CODES.CHAT_CANCELLED
          : (failed?.code || ERROR_CODES.CHAT_REQUEST_FAILED),
        message: typeof failed?.message === "string" ? failed.message : "chat request failed",
        // Internal metadata for the service-level fallback decision; the HTTP layer normalizes it away.
        retryable: failed?.retryable === true,
        indeterminate: failed?.indeterminate === true,
      };
      state = applyChatStreamEvent(state, event);
      yield { event, state };
      return;
    }

    const contentType = response.headers?.get?.("content-type") ?? "";
    let terminal = false;
    let heldFinish = null;
    let drainTimer = null;
    let drainPromise = null;
    const clearDrain = () => {
      if (drainTimer) { clearTimeout(drainTimer); drainTimer = null; drainPromise = null; }
    };
    const armDrain = () => {
      if (drainTimer || heldFinish === null || drainGraceMs === 0) return;
      drainPromise = new Promise((resolve) => {
        drainTimer = setTimeout(() => {
          drainTimer = null;
          resolve(DRAIN_TIMEOUT);
        }, drainGraceMs);
        drainTimer.unref?.();
      });
    };
    const emitDone = (reason, usageUnavailable) => {
      const event = { type: "done", finishReason: reason, usageUnavailable };
      state = applyChatStreamEvent(state, event);
      terminal = true;
      clearDrain();
      return event;
    };

    if (contentType.includes("text/event-stream") && response.body) {
      const iterator = parseSseStream(response.body)[Symbol.asyncIterator]();
      try {
        while (true) {
          armDrain();
          const step = drainPromise
            ? await Promise.race([iterator.next(), drainPromise])
            : await iterator.next();
          if (step === DRAIN_TIMEOUT) {
            const event = emitDone(heldFinish, !state.usage);
            yield { event, state };
            if (state.status === "done" && store) {
              store.appendMessages(session.conversationId, [toAssistantMessage(state)]);
            }
            return;
          }
          if (step.done) break;
          if (signal?.aborted) break;
          for (const raw of parseChatSsePayload(step.value.data)) {
            if (raw.type === "done") {
              if (raw.protocol) {
                // [DONE] is the protocol terminator: flush now, no drain wait.
                const event = emitDone(heldFinish ?? raw.finishReason, !state.usage);
                yield { event, state };
                terminal = true;
                break;
              }
              heldFinish = raw.finishReason;
              continue;
            }
            state = applyChatStreamEvent(state, raw);
            yield { event: raw, state };
            if (state.status === "error" || state.status === "cancelled") {
              terminal = true;
              break;
            }
          }
          if (terminal) break;
        }
      } catch (error) {
        if (signal?.aborted) {
          const event = { type: "cancelled", reason: "cancelled by user" };
          state = applyChatStreamEvent(state, event);
          clearDrain();
          yield { event, state };
          return;
        }
        if (error instanceof ContractError && error.code === ERROR_CODES.CHAT_PROVIDER_SWITCH) throw error;
        if (heldFinish !== null) {
          // A finish frame was already received: the answer is complete, only
          // trailing usage is missing. Do not turn it into a failed turn.
          const event = emitDone(heldFinish, !state.usage);
          yield { event, state };
          if (state.status === "done" && store) {
            store.appendMessages(session.conversationId, [toAssistantMessage(state)]);
          }
          return;
        }
        const event = {
          type: "error",
          code: produced() ? ERROR_CODES.CHAT_STREAM_INTERRUPTED : ERROR_CODES.CHAT_REQUEST_FAILED,
          message: produced()
            ? "stream was interrupted after partial output; not replayed"
            : "chat stream failed after the request was accepted; not replayed",
        };
        state = applyChatStreamEvent(state, event);
        clearDrain();
        yield { event, state };
        return;
      } finally {
        clearDrain();
        iterator.return?.();
      }
      if (!terminal) {
        if (heldFinish !== null) {
          // EOF without usage: bounded drain already ended, finish is authoritative.
          const event = emitDone(heldFinish, !state.usage);
          yield { event, state };
        } else {
          const event = {
            type: "error",
            code: ERROR_CODES.CHAT_STREAM_INTERRUPTED,
            message: "stream ended without a completion frame; not replayed",
          };
          state = applyChatStreamEvent(state, event);
          yield { event, state };
          return;
        }
      }
    } else {
      const parsed = JSON.parse(await response.text());
      const choice = parsed?.choices?.[0] ?? {};
      const message = choice.message ?? {};
      if (typeof message.content === "string" && message.content) {
        const event = { type: "text.delta", text: message.content, provider: parsed?.provider ?? null };
        state = applyChatStreamEvent(state, event);
        yield { event, state };
      }
      if (typeof message.reasoning_content === "string" && message.reasoning_content) {
        const event = { type: "reasoning.delta", text: message.reasoning_content, provider: parsed?.provider ?? null };
        state = applyChatStreamEvent(state, event);
        yield { event, state };
      }
      if (parsed?.usage) {
        const event = { type: "usage", usage: parsed.usage, provider: parsed?.provider ?? null };
        state = applyChatStreamEvent(state, event);
        yield { event, state };
      }
      const event = emitDone(choice.finish_reason ?? null, !state.usage);
      yield { event, state };
    }

    if (signal?.aborted) {
      const event = { type: "cancelled", reason: "cancelled by user" };
      state = applyChatStreamEvent(state, event);
      yield { event, state };
      return;
    }
    if (state.status === "done" && store) {
      store.appendMessages(session.conversationId, [toAssistantMessage(state)]);
    }
    return;
  }
}
