import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import {
  FALLBACK_CAPABILITIES,
  FALLBACK_ENGINE_IDS,
  assertFallbackAdapter,
  normalizeFallbackCapabilities,
} from "./contracts.js";
import { createCircuitBreaker } from "./circuit-breaker.js";

/**
 * Stage 6.4 — Failover manager over the process-isolated fallback engines.
 *
 * Selection is fail-closed: an engine must cover the required capabilities
 * (supported/translated), have a healthy health probe, and not have an open
 * circuit. Automatic failover happens only when the failure is proven to be
 * pre-acceptance (no event produced and the adapter reported retryable without
 * indeterminate). Anything else — a timeout, an indeterminate error, or a
 * failure after the first stream event — is propagated, never retried.
 */
const DEFAULT_REQUIRED_CAPABILITIES = Object.freeze(["chat", "streaming"]);
const CAPABLE_STATUSES = new Set(["supported", "translated"]);

export function createFailoverManager({
  adapters = {},
  healthManager = null,
  circuits = {},
  engineOrder = FALLBACK_ENGINE_IDS,
  requiredCapabilities = DEFAULT_REQUIRED_CAPABILITIES,
  failureThreshold = 3,
  successThreshold = 1,
  cooldownMs = 30_000,
  halfOpenMaxCalls = 1,
  now = () => new Date(),
} = {}) {
  if (adapters === null || typeof adapters !== "object" || Array.isArray(adapters)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "failover adapters must be an object");
  }
  const profiles = new Map();
  for (const [engineId, adapter] of Object.entries(adapters)) {
    if (!FALLBACK_ENGINE_IDS.includes(engineId)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback engine "${String(engineId)}"`);
    }
    assertFallbackAdapter(adapter);
    if (adapter.engineId !== engineId) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `adapter for "${engineId}" reports engineId "${String(adapter.engineId)}"`);
    }
    profiles.set(engineId, normalizeFallbackCapabilities(adapter.describeCapabilities()));
  }
  if (healthManager !== null && (typeof healthManager !== "object" || typeof healthManager.get !== "function")) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "healthManager must expose get() or be null");
  }
  if (!Array.isArray(engineOrder) || engineOrder.length === 0 || new Set(engineOrder).size !== engineOrder.length) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "engineOrder must be a non-empty array of unique engine ids");
  }
  for (const engineId of engineOrder) {
    if (!FALLBACK_ENGINE_IDS.includes(engineId)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback engine "${String(engineId)}"`);
    }
  }
  if (circuits === null || typeof circuits !== "object" || Array.isArray(circuits)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "failover circuits must be an object");
  }
  for (const engineId of Object.keys(circuits)) {
    const breaker = circuits[engineId];
    if (
      typeof breaker !== "object" ||
      breaker === null ||
      typeof breaker.allow !== "function" ||
      typeof breaker.recordSuccess !== "function" ||
      typeof breaker.recordFailure !== "function" ||
      typeof breaker.snapshot !== "function"
    ) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `circuit breaker for "${engineId}" is invalid`);
    }
  }

  const breakers = new Map();
  for (const engineId of profiles.keys()) {
    const supplied = circuits[engineId];
    breakers.set(
      engineId,
      supplied ??
        createCircuitBreaker({
          engineId,
          failureThreshold,
          successThreshold,
          cooldownMs,
          halfOpenMaxCalls,
          now,
        }),
    );
  }

  function normalizeRequired(input) {
    const list = input ?? requiredCapabilities;
    if (!Array.isArray(list) || list.length === 0) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "requiredCapabilities must be a non-empty array");
    }
    const unique = [...new Set(list)];
    for (const capability of unique) {
      if (!FALLBACK_CAPABILITIES.includes(capability)) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback capability "${String(capability)}"`);
      }
    }
    return unique;
  }

  function normalizeOrder(input) {
    const list = input ?? engineOrder;
    if (!Array.isArray(list) || list.length === 0 || new Set(list).size !== list.length) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "engineOrder must be a non-empty array of unique engine ids");
    }
    for (const engineId of list) {
      if (!FALLBACK_ENGINE_IDS.includes(engineId)) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback engine "${String(engineId)}"`);
      }
    }
    return list;
  }

  function healthOf(engineId) {
    if (!healthManager) return null;
    return healthManager.get(engineId);
  }

  function ineligibility(engineId, required) {
    const profile = profiles.get(engineId);
    if (!profile) return ["engine-not-configured"];
    const reasons = [];
    for (const capability of required) {
      if (!CAPABLE_STATUSES.has(profile[capability]?.status)) {
        reasons.push(`capability:${capability}`);
      }
    }
    const health = healthOf(engineId);
    if (!health || health.status !== "healthy") {
      reasons.push(`health:${health?.status ?? "unknown"}`);
    }
    const breaker = breakers.get(engineId);
    if (breaker && breaker.snapshot().state === "open") reasons.push("circuit:open");
    return reasons;
  }

  function eligible(engineId, required) {
    return ineligibility(engineId, required).length === 0;
  }

  function selectEngine({ requiredCapabilities: requiredInput, engineOrder: orderInput } = {}) {
    const required = normalizeRequired(requiredInput);
    const order = normalizeOrder(orderInput);
    for (const engineId of order) {
      if (eligible(engineId, required)) {
        return Object.freeze({ engineId, adapter: adapters[engineId] });
      }
    }
    throw new ContractError(ERROR_CODES.FALLBACK_NO_ENGINE_AVAILABLE, "no healthy capable fallback engine is available");
  }

  function isProvenNotAccepted(error) {
    if (!error || typeof error !== "object") return false;
    if (error.code === ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE && error.indeterminate !== true) return true;
    return error.retryable === true && error.indeterminate === false;
  }

  async function* chat(request, { requiredCapabilities: requiredInput, engineOrder: orderInput, signal, onEngine } = {}) {
    const required = normalizeRequired(requiredInput);
    const order = normalizeOrder(orderInput);
    if (signal?.aborted) {
      throw new ContractError(ERROR_CODES.REQUEST_CANCELLED, "fallback request was cancelled");
    }
    let lastError = null;
    for (const engineId of order) {
      if (!eligible(engineId, required)) continue;
      const breaker = breakers.get(engineId);
      if (!breaker.allow()) continue;
      if (typeof onEngine === "function") onEngine(engineId);
      let produced = false;
      let settled = false;
      try {
        for await (const event of adapters[engineId].chat(request, { signal })) {
          produced = true;
          yield event;
        }
        breaker.recordSuccess();
        settled = true;
        return;
      } catch (error) {
        settled = true;
        if (signal?.aborted || error?.code === ERROR_CODES.REQUEST_CANCELLED) {
          breaker.release();
          throw error;
        }
        breaker.recordFailure();
        if (!produced && isProvenNotAccepted(error)) {
          lastError = error;
          continue;
        }
        throw error;
      } finally {
        if (!settled) breaker.release();
      }
    }
    if (lastError) throw lastError;
    throw new ContractError(ERROR_CODES.FALLBACK_NO_ENGINE_AVAILABLE, "no healthy capable fallback engine is available");
  }

  function snapshot({ requiredCapabilities: requiredInput } = {}) {
    const required = normalizeRequired(requiredInput);
    return Object.freeze(
      engineOrder.map((engineId) => {
        const reasons = ineligibility(engineId, required);
        const profile = profiles.get(engineId) ?? null;
        const breaker = breakers.get(engineId);
        return Object.freeze({
          engineId,
          configured: Boolean(profile),
          eligible: reasons.length === 0,
          reasons: Object.freeze(reasons),
          capabilities: profile,
          health: healthOf(engineId),
          circuit: breaker ? breaker.snapshot() : null,
        });
      }),
    );
  }

  return Object.freeze({ selectEngine, chat, snapshot });
}
