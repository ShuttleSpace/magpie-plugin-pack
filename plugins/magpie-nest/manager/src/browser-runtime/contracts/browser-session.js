import { ContractError, ERROR_CODES } from "./runtime-errors.js";
import { isPlainObject } from "./engine-artifact.js";

export const SESSION_STATUSES = Object.freeze([
  "queued",
  "starting",
  "ready",
  "busy",
  "held",
  "closing",
  "closed",
  "failed",
]);

export const SESSION_METHODS = Object.freeze([
  "start",
  "navigate",
  "evaluate",
  "screenshot",
  "close",
  "terminate",
]);

export const SESSION_DETAIL_POLICY = Object.freeze({
  // Only these values may leave the runtime. Pins, tokens and cookies never appear.
  allowedDetailKeys: Object.freeze(["reason", "code", "engineId", "browserProfileId", "browserSessionId"]),
});

export function normalizeSessionStatus(input) {
  if (!isPlainObject(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session status must be an object");
  if (typeof input.browserSessionId !== "string" || !input.browserSessionId.startsWith("bsess_")) {
    throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "browserSessionId must use the bsess_ domain");
  }
  if (!SESSION_STATUSES.includes(input.status)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "invalid browser session status");
  }
  if (input.browserProfileId !== null && input.browserProfileId !== undefined
    && (typeof input.browserProfileId !== "string" || !input.browserProfileId.startsWith("prof_"))) {
    throw new ContractError(ERROR_CODES.INVALID_SESSION_ID, "browserProfileId must use the prof_ domain");
  }
  return Object.freeze({
    browserSessionId: input.browserSessionId,
    browserProfileId: input.browserProfileId ?? null,
    engineId: typeof input.engineId === "string" ? input.engineId : null,
    status: input.status,
    ready: input.status === "ready",
  });
}

export function assertBrowserSession(session) {
  if (!session || typeof session !== "object" || typeof session.browserSessionId !== "string") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session must expose browserSessionId");
  }
  for (const method of SESSION_METHODS) {
    if (typeof session[method] !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `session is missing ${method}()`);
    }
  }
  return session;
}
