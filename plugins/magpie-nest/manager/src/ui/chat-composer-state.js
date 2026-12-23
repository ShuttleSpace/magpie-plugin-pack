/**
 * Chat composer rules — no DOM, no React, so the page and the tests read one
 * source of truth.
 *
 * The composer never creates a session on its own: a message can only be
 * sent inside a session the user opened or created first.
 */

export const EXECUTION_PATHS = Object.freeze(["auto", "primary", "fallback"]);
export const ROUTE_MODES = Object.freeze(["auto", "pinned"]);

/** Drafts are kept per session; "" is the bucket for "no session yet". */
export function draftKeyFor(conversationId) {
  return typeof conversationId === "string" && conversationId ? conversationId : "";
}

export function canSendMessage({ hasSession = false, model = "", draft = "", busy = false } = {}) {
  if (busy) return false;
  if (!hasSession) return false;
  if (typeof model !== "string" || !model.trim()) return false;
  return typeof draft === "string" && draft.trim() !== "";
}

/** Why the send button is disabled; "" when the message can be sent. */
export function sendBlockedReason({ hasSession = false, model = "", draft = "", busy = false } = {}) {
  if (busy) return "正在生成回复…";
  if (!hasSession) return "先新建会话再发送消息。";
  if (typeof model !== "string" || !model.trim()) return "先选择模型。";
  if (typeof draft !== "string" || !draft.trim()) return "";
  return "";
}
