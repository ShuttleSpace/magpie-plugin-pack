import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { normalizeChatRequest } from "../magpie/chat-contract.js";

/**
 * Stage 6.5 — Chat-facing fallback facade.
 *
 * Keeps the failover manager optional and exposes a safe status DTO for the
 * page. Fallback events are tagged with a `fallback:<engineId>` provider so the
 * UI can show the execution path without inventing a new stream event type.
 */
const DEFAULT_REQUIRED_CAPABILITIES = Object.freeze(["chat", "streaming"]);
const PROVIDER_EVENT_TYPES = new Set(["text.delta", "reasoning.delta", "tool_call.delta", "usage"]);

function emptyStatus(at, reason) {
  return Object.freeze({
    configured: false,
    available: false,
    at,
    reason,
    engines: Object.freeze([]),
  });
}

export function createChatFallback({
  failover = null,
  requiredCapabilities = DEFAULT_REQUIRED_CAPABILITIES,
  now = () => new Date(),
} = {}) {
  if (
    failover !== null &&
    (typeof failover !== "object" || failover === null || typeof failover.chat !== "function" || typeof failover.snapshot !== "function")
  ) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback must expose chat() and snapshot() or be null");
  }
  if (!Array.isArray(requiredCapabilities) || requiredCapabilities.length === 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "requiredCapabilities must be a non-empty array");
  }
  if (typeof now !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "now must be a function");
  const required = Object.freeze([...new Set(requiredCapabilities)]);

  function status() {
    const at = new Date(now()).toISOString();
    if (!failover) return emptyStatus(at, "fallback engine is not configured");
    let rows;
    try {
      rows = failover.snapshot({ requiredCapabilities: required });
    } catch {
      return Object.freeze({
        configured: false,
        available: false,
        at,
        reason: "fallback status is unavailable",
        engines: Object.freeze([]),
      });
    }
    const engines = Object.freeze((Array.isArray(rows) ? rows : []).map((row) => Object.freeze({
      engineId: typeof row?.engineId === "string" ? row.engineId : null,
      configured: row?.configured === true,
      eligible: row?.eligible === true,
      reasons: Object.freeze(Array.isArray(row?.reasons) ? row.reasons.filter((reason) => typeof reason === "string").slice(0, 8) : []),
      health: typeof row?.health?.status === "string" ? row.health.status : null,
      circuit: typeof row?.circuit?.state === "string" ? row.circuit.state : null,
    })));
    const configured = engines.some((engine) => engine.configured);
    const available = engines.some((engine) => engine.eligible);
    let reason = null;
    if (!available) {
      reason = configured ? "no healthy capable fallback engine is available" : "fallback engine is not configured";
    }
    return Object.freeze({ configured, available, at, reason, engines });
  }

  function available() {
    return status().available;
  }

  async function* chat(rawRequest, { signal, onEngine } = {}) {
    if (!failover) {
      throw new ContractError(ERROR_CODES.FALLBACK_NO_ENGINE_AVAILABLE, "fallback engine is not configured");
    }
    const request = normalizeChatRequest(rawRequest);
    let activeEngine = null;
    const sources = failover.chat(request, {
      requiredCapabilities: required,
      signal,
      onEngine: (engineId) => {
        activeEngine = typeof engineId === "string" ? engineId : null;
        if (typeof onEngine === "function") onEngine(activeEngine);
      },
    });
    for await (const event of sources) {
      if (activeEngine && event && PROVIDER_EVENT_TYPES.has(event.type)) {
        yield Object.freeze({ ...event, provider: `fallback:${activeEngine}` });
      } else {
        yield event;
      }
    }
  }

  return Object.freeze({ status, available, chat });
}
