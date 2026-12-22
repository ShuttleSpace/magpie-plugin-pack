import { ContractError, ERROR_CODES, boundedText } from "../browser-runtime/contracts/runtime-errors.js";
import { isAccountRef } from "../browser-runtime/contracts/ids.js";
import { normalizeChatAccountMode } from "./data-sources.js";
import { isRecord } from "./parse-utils.js";

/**
 * Stage 3.1 — Chat Bridge contract.
 *
 * Request and response models only: nothing here performs I/O, opens a stream or
 * knows a provider credential. The page and the service share these shapes, so a
 * chunk that Magpie did not actually send can never be rendered as a chat token.
 */

export const CHAT_MESSAGE_ROLES = Object.freeze(["system", "user", "assistant", "tool"]);

export const CHAT_STREAM_EVENT_TYPES = Object.freeze([
  "text.delta",
  "reasoning.delta",
  "tool_call.delta",
  "usage",
  "done",
  "error",
  "cancelled",
]);

export const CHAT_STATUSES = Object.freeze(["idle", "streaming", "done", "error", "cancelled"]);

const SECRET_KEY_RE = /(pin|token|cookie|authorization|password|secret|api[-_]?key|access[-_]?key)/i;
// Token *counts* are usage numbers, not credentials; every other token-keyed field is refused.
const TOKEN_COUNT_KEYS = new Set(["maxtokens", "maxoutputtokens", "max_output_tokens", "prompttokens", "prompt_tokens", "completiontokens", "completion_tokens", "totaltokens", "total_tokens"]);
const MAX_MESSAGES = 200;
const MAX_CONTENT_CHARS = 200_000;

function rejectSecretKeys(value, label) {
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (SECRET_KEY_RE.test(key) && !TOKEN_COUNT_KEYS.has(key.toLowerCase())) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label}.${key} is secret-bearing and not accepted`);
    }
  }
}

function normalizeContent(content, label) {
  if (typeof content === "string") {
    if (!content.trim()) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must not be empty`);
    if (content.length > MAX_CONTENT_CHARS) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} exceeds ${MAX_CONTENT_CHARS} characters`);
    }
    return content;
  }
  // Multimodal parts are not enabled in Stage 3.1; refuse rather than drop.
  if (Array.isArray(content)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be a string; multimodal parts are not enabled`);
  }
  throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be a string`);
}

function normalizeMessage(entry, index) {
  const label = `messages[${index}]`;
  if (!isRecord(entry)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be an object`);
  rejectSecretKeys(entry, label);
  const role = entry.role;
  if (!CHAT_MESSAGE_ROLES.includes(role)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label}.role must be one of: ${CHAT_MESSAGE_ROLES.join(", ")}`);
  }
  const message = { role, content: normalizeContent(entry.content, `${label}.content`) };
  if (role === "tool") {
    if (typeof entry.toolCallId !== "string" || !entry.toolCallId.trim()) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label}.toolCallId is required for tool messages`);
    }
    message.toolCallId = entry.toolCallId;
  }
  return Object.freeze(message);
}

/**
 * Validate a chat request into the exact shape the gateway forwards.
 * `mode`/`accountRef` follow the shared auto/pinned contract, so pinned requests
 * still fail before any outbound byte when the account is not eligible.
 */
export function normalizeChatRequest(input = {}) {
  if (!isRecord(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "chat request must be an object");
  rejectSecretKeys(input, "chat request");
  if (typeof input.model !== "string" || !input.model.trim()) {
    throw new ContractError(ERROR_CODES.MODEL_COMPATIBILITY_UNKNOWN, "chat request requires a model id");
  }
  if (!Array.isArray(input.messages) || input.messages.length === 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "chat request requires at least one message");
  }
  if (input.messages.length > MAX_MESSAGES) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `chat request accepts at most ${MAX_MESSAGES} messages`);
  }
  const selection = normalizeChatAccountMode({ mode: input.mode, accountRef: input.accountRef ?? null });
  if (selection.mode === "pinned" && !isAccountRef(selection.accountRef)) {
    throw new ContractError(ERROR_CODES.ACCOUNT_UNKNOWN, "pinned chat requires a recognized account reference");
  }
  if (input.headers !== undefined && input.headers !== null) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "chat request headers are owned by the gateway, not the caller");
  }
  if (input.tools !== undefined && input.tools !== null) {
    throw new ContractError(ERROR_CODES.TOOLS_DISABLED, "tool execution is not enabled in Stage 3.1");
  }
  const maxOutputTokens = input.maxOutputTokens ?? null;
  if (maxOutputTokens !== null && (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens <= 0)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "maxOutputTokens must be a positive integer");
  }
  return Object.freeze({
    model: input.model,
    messages: Object.freeze(input.messages.map(normalizeMessage)),
    mode: selection.mode,
    accountRef: selection.accountRef,
    stream: input.stream !== false,
    maxOutputTokens,
  });
}

function normalizeUsage(usage) {
  if (!isRecord(usage)) throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, "usage must be an object");
  const pick = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  return Object.freeze({
    promptTokens: pick(usage.promptTokens ?? usage.prompt_tokens),
    completionTokens: pick(usage.completionTokens ?? usage.completion_tokens),
    totalTokens: pick(usage.totalTokens ?? usage.total_tokens),
  });
}

function toolCallId(value) {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Validate one typed stream event. Unknown types are refused, never ignored. */
export function normalizeChatStreamEvent(event) {
  if (!isRecord(event)) throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, "stream event must be an object");
  if (!CHAT_STREAM_EVENT_TYPES.includes(event.type)) {
    throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, `unknown stream event type "${String(event.type)}"`);
  }
  const provider = typeof event.provider === "string" && event.provider.trim() ? event.provider : null;
  switch (event.type) {
    case "text.delta":
    case "reasoning.delta": {
      if (typeof event.text !== "string" || !event.text) {
        throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, `${event.type} requires non-empty text`);
      }
      return Object.freeze({ type: event.type, text: boundedText(event.text, MAX_CONTENT_CHARS), provider });
    }
    case "tool_call.delta": {
      if (!Number.isSafeInteger(event.index) || event.index < 0) {
        throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, "tool_call.delta requires a non-negative index");
      }
      const delta = {
        type: "tool_call.delta",
        index: event.index,
        id: toolCallId(event.id),
        name: toolCallId(event.name),
        argumentsDelta: typeof event.argumentsDelta === "string" ? event.argumentsDelta : "",
        provider,
      };
      if (!delta.id && !delta.name && !delta.argumentsDelta) {
        throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, "tool_call.delta carries no id, name or arguments");
      }
      return Object.freeze(delta);
    }
    case "usage":
      return Object.freeze({ type: "usage", usage: normalizeUsage(event.usage), provider });
    case "done":
      return Object.freeze({
        type: "done",
        finishReason: typeof event.finishReason === "string" ? event.finishReason : null,
        protocol: event.protocol === true,
        usageUnavailable: event.usageUnavailable === true,
      });
    case "error":
      return Object.freeze({
        type: "error",
        code: typeof event.code === "string" ? event.code : ERROR_CODES.CHAT_REQUEST_FAILED,
        message: boundedText(event.message ?? "chat stream failed", 500),
      });
    case "cancelled":
      return Object.freeze({ type: "cancelled", reason: boundedText(event.reason ?? "cancelled by user", 200) });
    default:
      throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, "unreachable stream event");
  }
}

/** Fresh accumulator for one chat response. */
export function createChatStreamState({ mode = "auto", accountRef = null } = {}) {
  const selection = normalizeChatAccountMode({ mode, accountRef });
  return Object.freeze({
    mode: selection.mode,
    accountRef: selection.accountRef,
    status: "idle",
    provider: null,
    text: "",
    reasoning: "",
    toolCalls: Object.freeze([]),
    usage: null,
    usageUnavailable: false,
    finishReason: null,
    error: null,
  });
}

function mergeToolCall(calls, delta) {
  const existing = calls.find((call) => call.index === delta.index);
  if (!existing) {
    return [...calls, Object.freeze({
      index: delta.index,
      id: delta.id,
      name: delta.name,
      arguments: delta.argumentsDelta,
    })];
  }
  const merged = Object.freeze({
    index: existing.index,
    id: existing.id ?? delta.id,
    name: existing.name ?? delta.name,
    arguments: existing.arguments + delta.argumentsDelta,
  });
  return calls.map((call) => (call.index === delta.index ? merged : call));
}

/**
 * Fold one event into the response state.
 *
 * Once a provider has produced output, a different provider id is refused: a
 * silent switch would duplicate text or re-run a tool call that already started.
 */
export function applyChatStreamEvent(state, rawEvent) {
  if (!state || typeof state !== "object") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "stream state is required");
  }
  const event = normalizeChatStreamEvent(rawEvent);
  if (state.status === "done" || state.status === "cancelled") {
    throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, `stream already ${state.status}`);
  }
  if (state.status === "error") {
    throw new ContractError(ERROR_CODES.CHAT_STREAM_INVALID, "stream already failed");
  }
  if (event.type === "done" || event.type === "error" || event.type === "cancelled") {
    return Object.freeze({
      ...state,
      status: event.type === "done" ? "done" : event.type,
      finishReason: event.type === "done" ? event.finishReason : state.finishReason,
      error: event.type === "error" ? Object.freeze({ code: event.code, message: event.message }) : state.error,
      usageUnavailable: event.type === "done" ? event.usageUnavailable : state.usageUnavailable === true,
    });
  }
  const provider = event.provider ?? state.provider;
  if (state.provider && event.provider && event.provider !== state.provider && state.text + state.reasoning !== "") {
    throw new ContractError(ERROR_CODES.CHAT_PROVIDER_SWITCH, "provider changed after the first token");
  }
  if (event.type === "text.delta") {
    return Object.freeze({ ...state, status: "streaming", provider, text: state.text + event.text });
  }
  if (event.type === "reasoning.delta") {
    return Object.freeze({ ...state, status: "streaming", provider, reasoning: state.reasoning + event.text });
  }
  if (event.type === "tool_call.delta") {
    return Object.freeze({
      ...state,
      status: "streaming",
      provider,
      toolCalls: Object.freeze(mergeToolCall(state.toolCalls, event)),
    });
  }
  return Object.freeze({ ...state, provider, usage: event.usage });
}

/**
 * Map one SSE `data:` payload from Magpie's OpenAI-compatible stream into typed
 * events. Returns an empty array for keep-alives and role-only chunks.
 */
export function parseChatSsePayload(payload) {
  const raw = typeof payload === "string" ? payload.trim() : "";
  if (!raw) return Object.freeze([]);
  if (raw === "[DONE]") return Object.freeze([Object.freeze({ type: "done", finishReason: null, protocol: true })]);
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "chat stream chunk is not JSON");
  }
  if (!isRecord(parsed)) throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "chat stream chunk must be an object");
  if (parsed.error) {
    const error = isRecord(parsed.error) ? parsed.error : {};
    return Object.freeze([normalizeChatStreamEvent({
      type: "error",
      code: typeof error.code === "string" ? error.code : ERROR_CODES.CHAT_REQUEST_FAILED,
      message: boundedText(error.message ?? "upstream error", 500),
    })]);
  }
  const events = [];
  const provider = typeof parsed.provider === "string" ? parsed.provider : null;
  const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
  for (const choice of choices) {
    if (!isRecord(choice)) continue;
    const delta = isRecord(choice.delta) ? choice.delta : {};
    if (typeof delta.content === "string" && delta.content) {
      events.push({ type: "text.delta", text: delta.content, provider });
    }
    const reasoning = delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoning === "string" && reasoning) {
      events.push({ type: "reasoning.delta", text: reasoning, provider });
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const call of delta.tool_calls) {
        if (!isRecord(call)) continue;
        const fn = isRecord(call.function) ? call.function : {};
        events.push({
          type: "tool_call.delta",
          index: Number.isSafeInteger(call.index) ? call.index : 0,
          id: typeof call.id === "string" ? call.id : null,
          name: typeof fn.name === "string" ? fn.name : null,
          argumentsDelta: typeof fn.arguments === "string" ? fn.arguments : "",
          provider,
        });
      }
    }
    if (typeof choice.finish_reason === "string" && choice.finish_reason) {
      events.push({ type: "done", finishReason: choice.finish_reason });
    }
  }
  if (isRecord(parsed.usage)) events.push({ type: "usage", usage: parsed.usage, provider });
  return Object.freeze(events.map((event) => normalizeChatStreamEvent(event)));
}
