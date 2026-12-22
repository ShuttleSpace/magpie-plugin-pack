/**
 * Contract errors carry only safe, page-displayable detail. Raw pins, tokens,
 * cookies and upstream credentials must never be attached to these errors.
 */
export const ERROR_CODES = Object.freeze({
  INVALID_CONTRACT: "INVALID_CONTRACT",
  INVALID_REQUEST: "INVALID_REQUEST",
  AUTHORIZATION_FAILED: "AUTHORIZATION_FAILED",
  ACCOUNT_UNAVAILABLE: "ACCOUNT_UNAVAILABLE",
  MODEL_UNAVAILABLE: "MODEL_UNAVAILABLE",
  PROVIDER_ERROR: "PROVIDER_ERROR",
  REQUEST_CANCELLED: "REQUEST_CANCELLED",
  STREAM_BACKPRESSURE: "STREAM_BACKPRESSURE",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  INVALID_SESSION_ID: "INVALID_SESSION_ID",
  SESSION_DOMAIN_MIXED: "SESSION_DOMAIN_MIXED",
  CONFIG_INVALID: "CONFIG_INVALID",
  ROSTER_STALE: "ROSTER_STALE",
  ROSTER_UNAVAILABLE: "ROSTER_UNAVAILABLE",
  ROSTER_MALFORMED: "ROSTER_MALFORMED",
  ACCOUNT_UNKNOWN: "ACCOUNT_UNKNOWN",
  ACCOUNT_DISABLED: "ACCOUNT_DISABLED",
  ACCOUNT_NOT_ENABLED: "ACCOUNT_NOT_ENABLED",
  MODEL_COMPATIBILITY_UNKNOWN: "MODEL_COMPATIBILITY_UNKNOWN",
  MODEL_MISMATCH: "MODEL_MISMATCH",
  PINNED_REQUEST_FAILED: "PINNED_REQUEST_FAILED",
  CHAT_REQUEST_FAILED: "CHAT_REQUEST_FAILED",
  CHAT_CANCELLED: "CHAT_CANCELLED",
  CHAT_STREAM_INVALID: "CHAT_STREAM_INVALID",
  CHAT_PROVIDER_SWITCH: "CHAT_PROVIDER_SWITCH",
  CHAT_STREAM_INTERRUPTED: "CHAT_STREAM_INTERRUPTED",
  TOOLS_DISABLED: "TOOLS_DISABLED",
  TRANSPORT_CLOSED: "TRANSPORT_CLOSED",
  INVALID_TRANSPORT: "INVALID_TRANSPORT",
  TRANSPORT_FORBIDDEN_HEADER: "TRANSPORT_FORBIDDEN_HEADER",
  TRANSPORT_INSECURE_ORIGIN: "TRANSPORT_INSECURE_ORIGIN",
  TRANSPORT_INVALID_PATH: "TRANSPORT_INVALID_PATH",
  TRANSPORT_INVALID_TARGET: "TRANSPORT_INVALID_TARGET",
  TRANSPORT_INVALID_TOKEN: "TRANSPORT_INVALID_TOKEN",
  TRANSPORT_HTTP_ERROR: "TRANSPORT_HTTP_ERROR",
  SSE_PROTOCOL_ERROR: "SSE_PROTOCOL_ERROR",
  OWNERSHIP_VIOLATION: "OWNERSHIP_VIOLATION",
  ENGINE_NOT_INSTALLED: "ENGINE_NOT_INSTALLED",
  ENGINE_DISABLED: "ENGINE_DISABLED",
  ENGINE_ALREADY_INSTALLED: "ENGINE_ALREADY_INSTALLED",
  ENGINE_VERIFICATION_FAILED: "ENGINE_VERIFICATION_FAILED",
  ENGINE_DOWNLOAD_FAILED: "ENGINE_DOWNLOAD_FAILED",
  ENGINE_NO_ROLLBACK: "ENGINE_NO_ROLLBACK",
  ENGINE_UNSUPPORTED: "ENGINE_UNSUPPORTED",
  ENGINE_LICENSE_UNKNOWN: "ENGINE_LICENSE_UNKNOWN",
  ENGINE_ARTIFACT_UNTRUSTED: "ENGINE_ARTIFACT_UNTRUSTED",
  PROCESS_NOT_FOUND: "PROCESS_NOT_FOUND",
  PROCESS_LAUNCH_FAILED: "PROCESS_LAUNCH_FAILED",
  PROCESS_LAUNCH_TIMEOUT: "PROCESS_LAUNCH_TIMEOUT",
  PROCESS_LIMIT_REACHED: "PROCESS_LIMIT_REACHED",
  PROCESS_STOP_FAILED: "PROCESS_STOP_FAILED",
  CDP_ENDPOINT_INVALID: "CDP_ENDPOINT_INVALID",
  CDP_ENDPOINT_NOT_LOOPBACK: "CDP_ENDPOINT_NOT_LOOPBACK",
  CDP_CONNECT_FAILED: "CDP_CONNECT_FAILED",
  CDP_CONNECT_TIMEOUT: "CDP_CONNECT_TIMEOUT",
  CDP_NOT_CONNECTED: "CDP_NOT_CONNECTED",
  CDP_REQUEST_INVALID: "CDP_REQUEST_INVALID",
  CDP_REQUEST_TIMEOUT: "CDP_REQUEST_TIMEOUT",
  CDP_PROTOCOL_ERROR: "CDP_PROTOCOL_ERROR",
  CDP_DISCONNECTED: "CDP_DISCONNECTED",
});

export class ContractError extends Error {
  /**
   * @param {string} code
   * @param {string} message safe display message
   * @param {{status?: number, retryable?: boolean, indeterminate?: boolean, cause?: unknown}} [extra]
   */
  constructor(code, message, extra = {}) {
    super(message);
    this.name = "ContractError";
    this.code = code;
    this.status = extra.status ?? null;
    this.retryable = extra.retryable === true;
    this.indeterminate = extra.indeterminate === true;
    if (extra.cause !== undefined) this.cause = extra.cause;
  }
}

/**
 * Remove a known secret from arbitrary text before it is logged or displayed.
 * This is a last line of defense; callers should never build strings with pins.
 * @param {unknown} value
 * @param {string[]} secrets
 * @param {string} [replacement]
 */
export function redactSecrets(value, secrets = [], replacement = "[redacted]") {
  let text = typeof value === "string" ? value : String(value ?? "");
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length >= 4) {
      text = text.split(secret).join(replacement);
    }
  }
  return text;
}

/** @param {unknown} value */
export function boundedText(value, max = 500) {
  const text = typeof value === "string" ? value : "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
