import { normalizeChatRequest, normalizeChatStreamEvent } from "../magpie/chat-contract.js";
import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isRecord } from "../magpie/parse-utils.js";

/**
 * Stage 6.1 — Fallback engine contracts.
 *
 * The fallback engines drive web AI pages in a separately managed browser
 * process (Stage 5 runtime); this module only defines the data contract that
 * crosses that boundary. It reuses the Stage 3.1 chat request/stream rules so
 * fallback output can never invent a stream event the primary pipeline would
 * refuse.
 */

export const FALLBACK_ENGINE_IDS = Object.freeze(["web-ai-browser", "web-ai-universal"]);
export const FALLBACK_ISOLATION = "process";

export const FALLBACK_CAPABILITIES = Object.freeze([
  "chat",
  "streaming",
  "reasoning",
  "tool-calling",
  "vision",
  "files",
  "search",
]);

export const FALLBACK_CAPABILITY_STATUSES = Object.freeze([
  "supported",
  "translated",
  "unknown",
  "unsupported",
]);

export const FALLBACK_EVIDENCE_KINDS = Object.freeze(["source-audit", "vendor-doc", "runtime-probe", "manual"]);

export const FALLBACK_ADAPTER_METHODS = Object.freeze([
  "describeCapabilities",
  "listModels",
  "chat",
]);

const MAX_EVIDENCE_CHARS = 240;

function assertEngineId(engineId) {
  if (!FALLBACK_ENGINE_IDS.includes(engineId)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback engine "${String(engineId)}"`);
  }
  return engineId;
}

/**
 * Normalize one capability entry. A claim (`supported`/`translated`/`unsupported`)
 * needs bounded evidence; `unknown` needs none and is the fail-closed default.
 */
export function normalizeFallbackCapabilityEntry(entry) {
  if (!isRecord(entry)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback capability entry must be an object");
  if (!FALLBACK_CAPABILITY_STATUSES.includes(entry.status)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "invalid fallback capability status");
  }
  const status = entry.status;
  const evidence = typeof entry.evidence === "string" && entry.evidence.trim() ? entry.evidence.trim() : null;
  if (status !== "unknown") {
    if (!evidence) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `fallback capability "${status}" requires evidence`);
    if (evidence.length > MAX_EVIDENCE_CHARS) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback capability evidence is too long");
  }
  const evidenceKind = entry.evidenceKind ?? null;
  if (evidenceKind !== null && !FALLBACK_EVIDENCE_KINDS.includes(evidenceKind)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "invalid fallback capability evidenceKind");
  }
  if (status === "unknown" && (evidence !== null || evidenceKind !== null)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "unknown fallback capability must not carry evidence");
  }
  return Object.freeze({ status, evidence, evidenceKind });
}

/** Normalize a partial capability map; missing keys become `unknown`. */
export function normalizeFallbackCapabilities(input = {}) {
  if (!isRecord(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback capabilities must be an object");
  for (const key of Object.keys(input)) {
    if (!FALLBACK_CAPABILITIES.includes(key)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback capability "${key}"`);
    }
  }
  const profile = {};
  for (const key of FALLBACK_CAPABILITIES) {
    profile[key] = key in input
      ? normalizeFallbackCapabilityEntry(input[key])
      : normalizeFallbackCapabilityEntry({ status: "unknown" });
  }
  return Object.freeze(profile);
}

/** All-unknown profile: the only safe default when no capability was evidenced. */
export function unknownFallbackCapabilities() {
  return normalizeFallbackCapabilities({});
}

/**
 * Validate the request the core sends to a fallback engine process. The chat
 * gateway owns credentials and tool execution; tools stay refused here too.
 */
export function normalizeFallbackRequest(input = {}) {
  if (!isRecord(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback request must be an object");
  const engineId = assertEngineId(input.engineId);
  const request = normalizeChatRequest(input);
  return Object.freeze({ engineId, request });
}

/** Adapter-reported stream events are the Stage 3.1 typed events, nothing else. */
export function normalizeFallbackStreamEvent(event) {
  return normalizeChatStreamEvent(event);
}

/**
 * Contract for an engine process client. `isolation` must be `"process"`:
 * fallback engines are never imported into the Nest core runtime.
 */
export function assertFallbackAdapter(adapter) {
  if (!isRecord(adapter)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback adapter must be an object");
  assertEngineId(adapter.engineId);
  if (adapter.isolation !== FALLBACK_ISOLATION) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback adapter must be process-isolated");
  }
  for (const method of FALLBACK_ADAPTER_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `fallback adapter must expose ${method}()`);
    }
  }
  normalizeFallbackCapabilities(adapter.describeCapabilities());
  return adapter;
}
