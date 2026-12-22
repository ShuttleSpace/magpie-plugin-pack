import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isAccountRef } from "../browser-runtime/contracts/ids.js";
import { normalizeChatAccountMode } from "./data-sources.js";

const PINNED_NO_FALLBACK_STATUSES = new Set([403, 404, 429]);
// A 503/504 from the gateway means the request was refused before dispatch.
// Only these statuses are eligible for one pre-output replay.
const GATEWAY_NOT_ACCEPTED_STATUSES = new Set([503, 504]);
const UNSENT_TRANSPORT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "ERR_CONNECTION_REFUSED"]);

function unsentTransportError(error) {
  const code = error?.cause?.code ?? error?.code;
  return typeof code === "string" && UNSENT_TRANSPORT_CODES.has(code);
}

function callerHeadersToObject(headers) {
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return { ...(headers ?? {}) };
}

function hasAccountPinHeader(headers) {
  return Object.keys(headers).some((key) => key.toLowerCase() === "x-magpie-account");
}

/**
 * Server-side chat gateway boundary. It is the only place X-Magpie-Account is
 * attached, and it only attaches a canonical pin resolved from a fresh roster.
 * Auto mode omits the header entirely. Pinned failures never retry or fall back.
 */
export class ChatGateway {
  #resolver;
  #fetchImpl;

  /**
   * @param {{resolver?: import('./account-pin-resolver.js').AccountPinResolver, fetchImpl?: typeof fetch}} [options]
   */
  constructor({ resolver = null, fetchImpl = globalThis.fetch } = {}) {
    if (typeof fetchImpl !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fetch implementation is required");
    }
    this.#resolver = resolver;
    this.#fetchImpl = fetchImpl;
  }

  /**
   * @param {{
   *   url: string,
   *   model: string,
   *   mode?: 'auto'|'pinned',
   *   accountRef?: string|null,
   *   body?: unknown,
   *   headers?: HeadersInit,
   *   signal?: AbortSignal,
   *   fetchInit?: RequestInit,
   * }} input
   */
  async requestChat({ url, model, mode = undefined, accountRef = null, body = undefined, headers = {}, signal = undefined, fetchInit = {} } = {}) {
    if (typeof url !== "string" || !url) {
      throw new ContractError(ERROR_CODES.PINNED_REQUEST_FAILED, "chat request URL is required");
    }
    if (typeof model !== "string" || !model.trim()) {
      throw new ContractError(ERROR_CODES.MODEL_COMPATIBILITY_UNKNOWN, "a model is required");
    }
    const baseHeaders = callerHeadersToObject(headers);
    if (hasAccountPinHeader(baseHeaders)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "caller-supplied account pin headers are not accepted");
    }
    const selection = normalizeChatAccountMode({ mode, accountRef });
    accountRef = selection.accountRef;
    const pinned = selection.mode === "pinned";
    const outgoingHeaders = { ...baseHeaders };
    if (pinned) {
      if (!isAccountRef(accountRef)) {
        throw new ContractError(ERROR_CODES.ACCOUNT_UNKNOWN, "account reference is not recognized");
      }
      if (!this.#resolver) {
        throw new ContractError(ERROR_CODES.ACCOUNT_UNKNOWN, "pinned routing requires an account resolver");
      }
      const resolution = await this.#resolver.resolve({ accountRef, model });
      if (!resolution.ok) {
        // Zero outbound: ineligible requests fail before fetch is ever invoked.
        throw new ContractError(resolution.code, resolution.message, { retryable: false });
      }
      outgoingHeaders["X-Magpie-Account"] = resolution.canonicalPin;
    }
    const requestInit = {
      ...fetchInit,
      method: fetchInit.method ?? "POST",
      headers: outgoingHeaders,
      signal,
      ...(body !== undefined && !("body" in fetchInit) ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
    };
    let response;
    try {
      response = await this.#fetchImpl(url, requestInit);
    } catch (error) {
      if (signal?.aborted) throw new ContractError(ERROR_CODES.CHAT_CANCELLED, "chat request was cancelled", { cause: error });
      if (!pinned && unsentTransportError(error)) {
        // The socket never reached the gateway, so a replay cannot duplicate a vendor call.
        throw new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, "chat request was not accepted", { retryable: true, cause: error });
      }
      if (pinned) {
        // Do not retry: the upstream may have received the request.
        throw new ContractError(ERROR_CODES.PINNED_REQUEST_FAILED, "pinned request outcome is unknown", { retryable: false, indeterminate: true, cause: error });
      }
      throw new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, "chat request outcome is unknown; not replayed", { retryable: false, cause: error });
    }
    if (!response.ok) {
      if (!pinned && GATEWAY_NOT_ACCEPTED_STATUSES.has(response.status)) {
        throw new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, `gateway did not accept the request (status ${response.status})`, {
          status: response.status, retryable: true, indeterminate: false,
        });
      }
      if (pinned && PINNED_NO_FALLBACK_STATUSES.has(response.status)) {
        // 403 held, 404 unknown pin, 429 resting/capped: no fallback, no retry.
        throw new ContractError(ERROR_CODES.PINNED_REQUEST_FAILED, `pinned request rejected with status ${response.status}`, {
          status: response.status, retryable: false, indeterminate: false,
        });
      }
      throw new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, `chat request failed with status ${response.status}`, {
        status: response.status, retryable: false, indeterminate: false,
      });
    }
    return Object.freeze({ response, pinned, mode: pinned ? "pinned" : "auto", accountRef: pinned ? accountRef : null });
  }
}
