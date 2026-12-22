import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isRecord } from "../magpie/parse-utils.js";
import { FALLBACK_CAPABILITIES, normalizeFallbackCapabilityEntry } from "./contracts.js";
import { getProviderCapabilities, providerCapabilityStatus, isKnownFallbackProvider } from "./provider-capability-mapping.js";

/**
 * Stage 6.1 — Model registry mapping.
 *
 * A registry entry is optional evidence about one concrete model. Without an
 * entry, a model only inherits the source-audit provider mapping; with one,
 * the entry's listed capabilities win (including an explicit `unknown`).
 */
const MAX_MODEL_ID_CHARS = 200;
const MAX_EVIDENCE_CHARS = 240;

function boundedPositiveInt(value, label) {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be a positive integer or null`);
  }
  return value;
}

export function normalizeModelRegistryEntry(input) {
  if (!isRecord(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model registry entry must be an object");
  if (typeof input.id !== "string" || !input.id.trim() || input.id.length > MAX_MODEL_ID_CHARS) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model registry entry requires a bounded non-empty id");
  }
  if (typeof input.providerId !== "string" || !input.providerId.trim()) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model registry entry requires a providerId");
  }
  let capabilities = null;
  if (input.capabilities !== undefined && input.capabilities !== null) {
    if (!isRecord(input.capabilities)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model capabilities must be an object");
    const normalized = {};
    for (const [key, value] of Object.entries(input.capabilities)) {
      if (!FALLBACK_CAPABILITIES.includes(key)) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback capability "${key}"`);
      }
      normalized[key] = normalizeFallbackCapabilityEntry(value);
    }
    capabilities = Object.freeze(normalized);
  }
  let evidence = null;
  if (input.evidence !== undefined && input.evidence !== null) {
    if (typeof input.evidence !== "string" || !input.evidence.trim() || input.evidence.length > MAX_EVIDENCE_CHARS) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model registry evidence must be a bounded non-empty string");
    }
    evidence = input.evidence.trim();
  }
  return Object.freeze({
    id: input.id,
    providerId: input.providerId,
    capabilities: capabilities ?? Object.freeze({}),
    contextWindow: boundedPositiveInt(input.contextWindow, "contextWindow"),
    maxOutputTokens: boundedPositiveInt(input.maxOutputTokens, "maxOutputTokens"),
    evidence,
  });
}

/**
 * @param {{entries?: unknown[]}} [options]
 */
export function createModelRegistry({ entries = [] } = {}) {
  if (!Array.isArray(entries)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model registry entries must be an array");
  const models = new Map();
  for (const raw of entries) {
    const entry = normalizeModelRegistryEntry(raw);
    if (models.has(entry.id)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `duplicate model registry entry "${entry.id}"`);
    }
    models.set(entry.id, entry);
  }
  const frozen = Object.freeze([...models.values()]);

  function describe(ref = {}) {
    if (!isRecord(ref)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model reference must be an object");
    if (typeof ref.modelId !== "string" || !ref.modelId.trim() || ref.modelId.length > MAX_MODEL_ID_CHARS) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model reference requires a bounded non-empty modelId");
    }
    const entry = models.get(ref.modelId) ?? null;
    const providerId = typeof ref.providerId === "string" && ref.providerId.trim()
      ? ref.providerId
      : (entry ? entry.providerId : null);
    const providerKnown = providerId !== null && isKnownFallbackProvider(providerId);
    const capabilities = {};
    for (const key of FALLBACK_CAPABILITIES) {
      if (entry && Object.prototype.hasOwnProperty.call(entry.capabilities, key)) {
        const value = entry.capabilities[key];
        capabilities[key] = Object.freeze({ status: value.status, evidence: value.evidence, evidenceKind: value.evidenceKind, source: "model-registry" });
      } else if (providerKnown) {
        const profile = getProviderCapabilities(providerId).capabilities[key];
        capabilities[key] = Object.freeze({ status: profile.status, evidence: profile.evidence, evidenceKind: profile.evidenceKind, source: "provider-mapping" });
      } else {
        capabilities[key] = Object.freeze({ status: "unknown", evidence: null, evidenceKind: null, source: "unknown" });
      }
    }
    return Object.freeze({
      modelId: ref.modelId,
      providerId,
      known: Boolean(entry) || providerKnown,
      capabilities: Object.freeze(capabilities),
      contextWindow: entry ? entry.contextWindow : null,
      maxOutputTokens: entry ? entry.maxOutputTokens : null,
      evidence: entry ? entry.evidence : null,
    });
  }

  function supports(ref, capability) {
    if (!FALLBACK_CAPABILITIES.includes(capability)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback capability "${String(capability)}"`);
    }
    const { status } = describe(ref).capabilities[capability];
    return status === "supported" || status === "translated";
  }

  return Object.freeze({
    list: () => frozen,
    get: (id) => models.get(id) ?? null,
    describe,
    supports,
    listModels: (providerId = null) => Object.freeze(
      frozen.filter((entry) => providerId === null || entry.providerId === providerId),
    ),
  });
}

/** Convenience: capability status for a model, with provider fallback mapping. */
export function resolveModelCapabilityStatus(modelId, providerId, capability, registry = null) {
  if (!FALLBACK_CAPABILITIES.includes(capability)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback capability "${String(capability)}"`);
  }
  if (registry && typeof registry.describe === "function") {
    return registry.describe({ modelId, providerId }).capabilities[capability].status;
  }
  return providerCapabilityStatus(providerId, capability);
}
