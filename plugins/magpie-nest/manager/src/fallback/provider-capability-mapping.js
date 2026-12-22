import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import {
  FALLBACK_CAPABILITIES,
  normalizeFallbackCapabilities,
  normalizeFallbackCapabilityEntry,
  unknownFallbackCapabilities,
} from "./contracts.js";

/**
 * Stage 6.1 — Provider capability mapping.
 *
 * Every status below is a source-audit observation of the provider plugins in
 * `plugins/magpie-nest/lib/`, not a runtime probe. Capabilities without an
 * observation stay `unknown`; nothing here claims vendor support on its own.
 */
export const FALLBACK_PROVIDER_IDS = Object.freeze([
  "nest-agnes",
  "nest-autoclaw",
  "nest-autoclaw-cn",
  "nest-chatgpt-web",
  "nest-cline",
  "nest-codebuddy",
  "nest-deepseek-web",
  "nest-doubao",
  "nest-gemini-code-assist",
  "nest-glm",
  "nest-inkstone",
  "nest-kimi-web",
  "nest-lobsterai",
  "nest-loomy",
  "nest-minimax",
  "nest-opencode-free",
  "nest-perplexity",
  "nest-qoder",
  "nest-qoder-cn",
  "nest-qwen-ai",
  "nest-qwen-web",
  "nest-raccoon",
  "nest-trae-cn",
  "nest-trae-global",
  "nest-workbuddy",
  "nest-workbuddy-ai",
  "nest-zai-web",
]);

const SOURCE_AUDIT = "source-audit";
const CHAT_EVIDENCE = "source-audit: plugins/magpie-nest exports this provider as a chat provider";
const STREAM_EVIDENCE = "source-audit: provider source handles streamed responses";
const REASONING_EVIDENCE = "source-audit: provider source references reasoning output";

// lib/bridge/toolBridge.mjs translates tool calls for these web-session endpoints;
// this is prompt-protocol translation, not native vendor tool support.
const TRANSLATED_TOOL_PROVIDERS = Object.freeze([
  "nest-chatgpt-web",
  "nest-deepseek-web",
  "nest-doubao",
  "nest-glm",
  "nest-kimi-web",
  "nest-qwen-ai",
  "nest-qwen-web",
]);
const TOOL_EVIDENCE = "source-audit: lib/bridge/toolBridge.mjs prompt-protocol translation";

// Providers whose source references reasoning fields/deltas.
const REASONING_PROVIDERS = Object.freeze([
  "nest-autoclaw",
  "nest-autoclaw-cn",
  "nest-chatgpt-web",
  "nest-cline",
  "nest-codebuddy",
  "nest-deepseek-web",
  "nest-doubao",
  "nest-gemini-code-assist",
  "nest-glm",
  "nest-inkstone",
  "nest-kimi-web",
  "nest-lobsterai",
  "nest-minimax",
  "nest-opencode-free",
  "nest-perplexity",
  "nest-qoder",
  "nest-qoder-cn",
  "nest-qwen-ai",
  "nest-qwen-web",
  "nest-raccoon",
  "nest-trae-cn",
  "nest-trae-global",
  "nest-workbuddy",
  "nest-workbuddy-ai",
  "nest-zai-web",
]);

function ev(status, evidence, evidenceKind = SOURCE_AUDIT) {
  return status === "unknown"
    ? normalizeFallbackCapabilityEntry({ status: "unknown" })
    : normalizeFallbackCapabilityEntry({ status, evidence, evidenceKind });
}

function buildProfile(providerId) {
  const entry = {
    chat: ev("supported", CHAT_EVIDENCE),
    streaming: ev("supported", STREAM_EVIDENCE),
    reasoning: ev(REASONING_PROVIDERS.includes(providerId) ? "supported" : "unknown", REASONING_EVIDENCE),
    "tool-calling": ev(TRANSLATED_TOOL_PROVIDERS.includes(providerId) ? "translated" : "unknown", TOOL_EVIDENCE),
    vision: ev("unknown", null),
    files: ev("unknown", null),
    search: ev("unknown", null),
  };
  return normalizeFallbackCapabilities(entry);
}

const PROFILES = Object.freeze(Object.fromEntries(FALLBACK_PROVIDER_IDS.map((id) => [id, buildProfile(id)])));

function assertCapability(capability) {
  if (!FALLBACK_CAPABILITIES.includes(capability)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback capability "${String(capability)}"`);
  }
  return capability;
}

export function isKnownFallbackProvider(providerId) {
  return typeof providerId === "string" && Object.prototype.hasOwnProperty.call(PROFILES, providerId);
}

/** Provider capability profile; an unknown provider fails closed to all-unknown (never throws). */
export function getProviderCapabilities(providerId) {
  if (!isKnownFallbackProvider(providerId)) {
    return Object.freeze({ providerId: typeof providerId === "string" ? providerId : null, known: false, capabilities: unknownFallbackCapabilities() });
  }
  return Object.freeze({ providerId, known: true, capabilities: PROFILES[providerId] });
}

export function providerCapabilityStatus(providerId, capability) {
  assertCapability(capability);
  if (!isKnownFallbackProvider(providerId)) return "unknown";
  return PROFILES[providerId][capability].status;
}

/** True only for `supported` and `translated`; `unknown`/`unsupported` never authorize use. */
export function providerSupports(providerId, capability) {
  const status = providerCapabilityStatus(providerId, capability);
  return status === "supported" || status === "translated";
}

export function listFallbackProviders() {
  return Object.freeze(FALLBACK_PROVIDER_IDS.map((providerId) => Object.freeze({
    providerId,
    capabilities: PROFILES[providerId],
  })));
}
