import { ContractError, ERROR_CODES } from "./runtime-errors.js";

export const RUNTIME_EVENT_NAMES = Object.freeze([
  "provider.diagnosed",
  "provider.install-started",
  "provider.install-progress",
  "provider.install-finished",
  "provider.failed",
  "session.queued",
  "session.started",
  "session.ready",
  "session.held",
  "session.closed",
  "session.failed",
  "engine.selection-changed",
  "engine.artifact-verified",
]);

const SECRET_KEY_RE = /(pin|token|cookie|authorization|password|secret|api[-_]?key)/i;

function sanitizeDetail(key, value) {
  if (SECRET_KEY_RE.test(key)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `event detail key "${key}" is secret-bearing and not allowed`);
  }
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `event detail "${key}" must be a primitive`);
}

/**
 * Create a safe runtime event. Secret-bearing detail keys are rejected rather
 * than redacted, making accidental pin/token flow a contract error.
 */
export function createRuntimeEvent(name, detail = {}) {
  if (!RUNTIME_EVENT_NAMES.includes(name)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown runtime event "${name}"`);
  }
  /** @type {Record<string, unknown>} */
  const safeDetail = {};
  for (const [key, value] of Object.entries(detail ?? {})) {
    safeDetail[key] = sanitizeDetail(key, value);
  }
  return Object.freeze({ name, detail: Object.freeze(safeDetail), at: new Date().toISOString() });
}
