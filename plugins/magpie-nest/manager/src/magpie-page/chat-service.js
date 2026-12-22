import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { normalizeChatRequest, normalizeChatStreamEvent } from "../magpie/chat-contract.js";
import { parseSseStream } from "./service-client.js";
import { createChatStreamTransport } from "./chat-stream-adapters.js";

const DEFAULT_CHAT_PATH = "/api/chat";

function ensureRequest(input) {
  if (!input || typeof input !== "object") throw new ContractError(ERROR_CODES.INVALID_REQUEST, "chat request is required");
  if (typeof input.conversationId !== "string" || !input.conversationId) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "conversationId is required");
  }
  const normalized = normalizeChatRequest({
    model: input.model,
    messages: input.messages,
    maxOutputTokens: input.maxOutputTokens,
    stream: true,
  });
  const executionPath = input.executionPath ?? "auto";
  if (!["auto", "primary", "fallback"].includes(executionPath)) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "executionPath must be auto, primary or fallback");
  }
  return Object.freeze({
    conversationId: input.conversationId,
    model: normalized.model,
    messages: normalized.messages,
    maxOutputTokens: normalized.maxOutputTokens,
    executionPath,
  });
}

async function readErrorBody(response) {
  try {
    const contentType = response.headers?.get?.("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const payload = await response.json();
      const err = payload?.error && typeof payload.error === "object" ? payload.error : null;
      if (err) {
        return new ContractError(err.code || ERROR_CODES.CHAT_REQUEST_FAILED, err.message || "chat request failed", { status: response.status });
      }
    }
    const text = await response.text();
    if (text) return new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, text.slice(0, 500), { status: response.status });
  } catch { /* fall through */ }
  return new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, `chat request failed with status ${response.status}`, { status: response.status });
}

function parseServerEvent(frame) {
  const raw = typeof frame?.data === "string" ? frame.data.trim() : "";
  if (!raw) return null;
  let parsed;
  try { parsed = JSON.parse(raw); } catch {
    throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "chat stream event is not JSON");
  }
  return normalizeChatStreamEvent(parsed);
}

/**
 * Page-side Chat HTTP client. It posts one request over the authenticated Host
 * transport and yields the same typed events the server emits. It does not parse
 * provider SSE directly, does not route accounts, and does not add a second retry
 * layer: a retry decision belongs to the existing server-side chat pipeline.
 */
export function createChatService({ transport, path = DEFAULT_CHAT_PATH } = {}) {
  if (!transport || typeof transport.request !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "chat transport is required");
  }
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "chat path must be root-relative");
  }

  return Object.freeze({
    async *stream(request, { signal } = {}) {
      const body = ensureRequest(request);
      let response;
      try {
        response = await transport.request(path, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (error) {
        if (signal?.aborted || error?.name === "AbortError") {
          throw new ContractError(ERROR_CODES.REQUEST_CANCELLED, "chat request was cancelled", { cause: error });
        }
        if (error instanceof ContractError) throw error;
        throw new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, "chat request could not be opened", { cause: error });
      }

      if (!response.ok) throw await readErrorBody(response);
      const contentType = response.headers?.get?.("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "chat response must be text/event-stream", { status: response.status });
      }
      if (!response.body) {
        throw new ContractError(ERROR_CODES.CHAT_STREAM_INTERRUPTED, "chat stream body is missing");
      }

      try {
        for await (const frame of parseSseStream(response.body)) {
          if (signal?.aborted) throw new ContractError(ERROR_CODES.REQUEST_CANCELLED, "chat request was cancelled");
          const event = parseServerEvent(frame);
          if (!event) continue;
          yield event;
          if (event.type === "done" || event.type === "error" || event.type === "cancelled") return;
        }
      } catch (error) {
        if (signal?.aborted || error?.name === "AbortError") {
          throw new ContractError(ERROR_CODES.REQUEST_CANCELLED, "chat request was cancelled", { cause: error });
        }
        if (error instanceof ContractError) throw error;
        throw new ContractError(ERROR_CODES.CHAT_STREAM_INTERRUPTED, "chat stream was interrupted; not replayed", { cause: error });
      }

      throw new ContractError(ERROR_CODES.CHAT_STREAM_INTERRUPTED, "chat stream ended without a completion frame; not replayed");
    },

    close() {
      if (typeof transport.close === "function") transport.close();
    },
  });
}

export { createChatStreamTransport };
