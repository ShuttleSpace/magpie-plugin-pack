import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { assertAccountRef, assertConversationId, createConversationId, isAccountRef, isConversationId } from "../browser-runtime/contracts/ids.js";
import { normalizeChatAccountMode } from "./data-sources.js";
import { normalizeChatRequest } from "./chat-contract.js";

function normalizeSelection({ mode, accountRef }) {
  const selection = normalizeChatAccountMode({ mode, accountRef });
  if (selection.mode === "pinned") assertAccountRef(selection.accountRef);
  return selection;
}

/**
 * Stage 3.2 — chat session store and routing.
 *
 * Sessions hold the message log and the account selection only. They never hold
 * a pin, a token or a provider response body: routing stays in ChatGateway /
 * AccountPinResolver, and the pin never leaves the service.
 */

const DEFAULT_MAX_SESSIONS = 50;
const DEFAULT_MAX_MESSAGES_PER_SESSION = 200;

function cloneMessages(messages) {
  return messages.map((message) => Object.freeze({ ...message }));
}

/**
 * In-memory session store. Deliberately not persisted: an unverified Host must
 * not keep real conversations on disk (owner rule for the pre-integration phase).
 */
export class ChatSessionStore {
  #sessions = new Map();
  #maxSessions;
  #maxMessages;
  #now;
  #createId;

  constructor({ maxSessions = DEFAULT_MAX_SESSIONS, maxMessagesPerSession = DEFAULT_MAX_MESSAGES_PER_SESSION, now = () => Date.now(), createId = createConversationId } = {}) {
    if (!Number.isSafeInteger(maxSessions) || maxSessions <= 0) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "maxSessions must be a positive integer");
    }
    if (!Number.isSafeInteger(maxMessagesPerSession) || maxMessagesPerSession <= 0) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "maxMessagesPerSession must be a positive integer");
    }
    this.#maxSessions = maxSessions;
    this.#maxMessages = maxMessagesPerSession;
    this.#now = now;
    this.#createId = createId;
  }

  get size() {
    return this.#sessions.size;
  }

  create({ title = null, mode = "auto", accountRef = null } = {}) {
    const selection = normalizeSelection({ mode, accountRef });
    if (this.#sessions.size >= this.#maxSessions) {
      // Evict the least recently updated session rather than growing unbounded.
      let oldest = null;
      for (const session of this.#sessions.values()) {
        if (!oldest || session.updatedAt < oldest.updatedAt) oldest = session;
      }
      if (oldest) this.#sessions.delete(oldest.conversationId);
    }
    const conversationId = this.#createId();
    assertConversationId(conversationId);
    const at = this.#now();
    const session = Object.freeze({
      conversationId,
      title: typeof title === "string" && title.trim() ? title.slice(0, 200) : null,
      mode: selection.mode,
      accountRef: selection.accountRef,
      messages: Object.freeze([]),
      createdAt: at,
      updatedAt: at,
    });
    this.#sessions.set(conversationId, session);
    return session;
  }

  get(conversationId) {
    if (!isConversationId(conversationId)) {
      throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "conversation id is not recognized");
    }
    return this.#sessions.get(conversationId) ?? null;
  }

  require(conversationId) {
    const session = this.get(conversationId);
    if (!session) throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "conversation is unknown");
    return session;
  }

  list() {
    return Object.freeze([...this.#sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt));
  }

  /** Rename a session; an empty title clears it back to the default label. */
  setTitle(conversationId, title) {
    const session = this.require(conversationId);
    const normalized = typeof title === "string" && title.trim() ? title.trim().slice(0, 200) : null;
    const next = Object.freeze({ ...session, title: normalized, updatedAt: this.#now() });
    this.#sessions.set(conversationId, next);
    return next;
  }

  /** Switch the account selection of an existing session; the log is kept. */
  setSelection(conversationId, { mode, accountRef = null } = {}) {
    const session = this.require(conversationId);
    const selection = normalizeSelection({ mode, accountRef });
    const next = Object.freeze({ ...session, mode: selection.mode, accountRef: selection.accountRef, updatedAt: this.#now() });
    this.#sessions.set(conversationId, next);
    return next;
  }

  /** Append already-validated messages; the caller owns validation. */
  appendMessages(conversationId, messages) {
    const session = this.require(conversationId);
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "appendMessages requires at least one message");
    }
    const next = [...session.messages, ...messages].slice(-this.#maxMessages);
    const updated = Object.freeze({ ...session, messages: Object.freeze(cloneMessages(next)), updatedAt: this.#now() });
    this.#sessions.set(conversationId, updated);
    return updated;
  }

  delete(conversationId) {
    this.require(conversationId);
    return this.#sessions.delete(conversationId);
  }

  clear() {
    this.#sessions.clear();
  }
}

/**
 * Build the request a session sends. The session's own selection is authoritative:
 * a caller cannot smuggle a different account into an existing conversation.
 */
export function buildSessionChatRequest(session, { model, messages, maxOutputTokens = null } = {}) {
  if (!session || typeof session !== "object" || !isConversationId(session.conversationId)) {
    throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "a session with a conversation id is required");
  }
  const request = normalizeChatRequest({
    model,
    messages,
    mode: session.mode,
    accountRef: session.accountRef,
    maxOutputTokens,
  });
  return Object.freeze({ conversationId: session.conversationId, request });
}

/**
 * Route one chat turn through the gateway. Pinned turns resolve the pin from a
 * fresh roster and fail with zero outbound when the account is not eligible;
 * auto turns never carry a pin and never fall back on their own.
 */
export async function routeChatTurn({ gateway, session, request, url, signal, headers = {} }) {
  if (!gateway || typeof gateway.requestChat !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "routeChatTurn requires a chat gateway");
  }
  if (!session || session.conversationId !== request?.conversationId) {
    throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "request does not belong to this session");
  }
  if (session.mode === "pinned" && !isAccountRef(session.accountRef)) {
    throw new ContractError(ERROR_CODES.ACCOUNT_UNKNOWN, "pinned session has no recognized account reference");
  }
  const { request: normalized } = request;
  const result = await gateway.requestChat({
    url,
    model: normalized.model,
    mode: normalized.mode,
    accountRef: normalized.accountRef,
    body: {
      model: normalized.model,
      messages: normalized.messages,
      stream: normalized.stream,
      ...(normalized.maxOutputTokens ? { max_tokens: normalized.maxOutputTokens } : {}),
    },
    headers,
    signal,
  });
  return Object.freeze({ ...result, conversationId: session.conversationId });
}
